# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import time

import pytest

from cp.stripe import SignatureError, sign, verify
from tests.fake_stripe import SIGNING, signed
from tests.portal_fakes import World

HOOK = "/api/public/stripe/webhook"


@pytest.fixture
def world(store):
    w = World(store, mail=True)
    w.client("admin").post("/api/billing/stripe/sync")
    return w


def subscribed(world, plan="pro"):
    """Ada pays for a-dev; the subscription is in the fake Stripe, not yet applied."""
    world.client().post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": plan})
    session = list(world.stripe.sessions)[-1]
    return world.stripe.sessions[session], world.stripe.pay(session)


def send(world, event, secret=SIGNING, stamp=None):
    body, headers = signed(event, secret, stamp)
    return world.client("admin", header=False).post(HOOK, content=body, headers=headers)


def record(world):
    return world.store.data["orgs"]["main:a-dev"]


def templates(world):
    world.mailer.drain()
    return [m["template"] for m in world.store.data["mail"] if m["state"] == "sent"]


def test_signatures(world):
    event = world.stripe.event("customer.created", {"id": "cus_x"})
    assert send(world, event, secret="whsec_wrong").status_code == 400
    assert send(world, event, stamp=int(time.time()) - 360).status_code == 400
    body, _ = signed(event)
    both = sign(body, "whsec_wrong") + "," + sign(body, SIGNING).split(",")[1]
    reply = world.client("admin", header=False).post(HOOK, content=body, headers={"Stripe-Signature": both})
    assert reply.status_code == 200 and reply.json()["result"] == "ignored"
    with pytest.raises(SignatureError):
        verify(b"x", "garbage", [SIGNING])


def test_checkout_completed_applies_once_per_event(world):
    session, sub = subscribed(world)
    event = world.stripe.event("checkout.session.completed", session)
    assert send(world, event).json()["result"] == "active"
    assert send(world, event).json() == {"duplicate": True}
    assert record(world)["plan_id"] == "pro" and world.gw.orgs["a-dev"]["plan"]["id"] == "pro"
    assert len(world.store.data["stripe_events"]) == 1
    assert "plan-changed" in templates(world)


def test_past_due_keeps_the_plan(world):
    session, sub = subscribed(world)
    send(world, world.stripe.event("checkout.session.completed", session))
    sub["status"] = "past_due"
    send(world, world.stripe.event("customer.subscription.updated", sub))
    assert record(world)["plan_id"] == "pro" and record(world)["billing"]["status"] == "past_due"
    assert record(world)["billing"]["past_due_since"]


def test_deleted_goes_back_to_free_and_mails(world):
    session, sub = subscribed(world)
    send(world, world.stripe.event("checkout.session.completed", session))
    sub["status"] = "canceled"
    assert send(world, world.stripe.event("customer.subscription.deleted", sub)).json()["result"] == "canceled"
    assert record(world)["plan_id"] == "free" and world.gw.orgs["a-dev"]["plan"]["id"] == "free"
    assert templates(world).count("plan-changed") == 2
    assert world.store.data["audit"][0]["action"].startswith("billing.")


def test_invoice_paid_is_kept_and_mailed(world):
    session, sub = subscribed(world)
    send(world, world.stripe.event("checkout.session.completed", session))
    invoice = {"id": "in_1", "number": "CG-1", "subscription": sub["id"], "amount_paid": 39900, "currency": "usd",
               "status": "paid", "hosted_invoice_url": "https://pay.test/in_1", "created": int(time.time()),
               "period_start": int(time.time()), "period_end": int(time.time()) + 86400}
    send(world, world.stripe.event("invoice.paid", invoice))
    assert world.store.data["billing_invoices"]["in_1"]["org_key"] == "main:a-dev"
    assert "payment-received" in templates(world)
    assert [i["id"] for i in world.client().get("/api/account/invoices").json()["invoices"]] == ["in_1"]


def test_the_last_failed_payment_goes_back_to_free(world):
    session, sub = subscribed(world)
    send(world, world.stripe.event("checkout.session.completed", session))
    sub["status"] = "past_due"
    invoice = {"id": "in_2", "subscription": sub["id"], "amount_due": 39900, "currency": "usd",
               "next_payment_attempt": int(time.time()) + 86400}
    send(world, world.stripe.event("invoice.payment_failed", invoice))
    assert record(world)["plan_id"] == "pro" and record(world)["billing"]["status"] == "past_due"
    send(world, world.stripe.event("invoice.payment_failed", {**invoice, "next_payment_attempt": None}))
    assert record(world)["plan_id"] == "free" and record(world)["billing"]["status"] == "unpaid"
    assert "payment-failed" in templates(world)


def test_the_other_mode_is_refused_and_another_issuer_ignored(world):
    session, sub = subscribed(world)
    reply = send(world, world.stripe.event("checkout.session.completed", session, livemode=True))
    assert reply.status_code == 400 and world.store.data["audit"][0]["action"] == "stripe.mode_mismatch"
    sub["metadata"]["cp"] = "control.elsewhere"
    reply = send(world, world.stripe.event("customer.subscription.updated", sub))
    assert reply.status_code == 200 and reply.json()["result"] == "ignored" and record(world)["plan_id"] == "free"


def test_out_of_order_events_end_as_stripe_has_it(world):
    session, sub = subscribed(world)
    stale = {**sub, "status": "active"}
    sub["status"] = "canceled"
    send(world, world.stripe.event("customer.subscription.deleted", sub))
    send(world, world.stripe.event("customer.subscription.updated", stale))
    assert record(world)["plan_id"] == "free" and record(world)["billing"]["status"] == "canceled"


def test_a_push_failure_is_not_a_webhook_failure(world):
    session, sub = subscribed(world)
    world.gw.adapter = 1  # this gateway now refuses the plan
    reply = send(world, world.stripe.event("checkout.session.completed", session))
    assert reply.status_code == 200 and record(world)["plan_id"] == "pro" and record(world)["synced"] is False
