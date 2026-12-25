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
    assert templates(world) == ["subscription-started"]


def test_a_cancellation_and_its_undoing_are_mailed_once_each(world):
    session, sub = subscribed(world)
    send(world, world.stripe.event("checkout.session.completed", session))
    sub["cancel_at_period_end"] = True
    send(world, world.stripe.event("customer.subscription.updated", sub))
    send(world, world.stripe.event("customer.subscription.updated", sub))  # another event, nothing new
    assert record(world)["billing"]["cancel_at"] and record(world)["plan_id"] == "pro"
    sub["cancel_at_period_end"] = False
    send(world, world.stripe.event("customer.subscription.updated", sub))
    assert sorted(templates(world)) == ["subscription-cancelled", "subscription-resumed", "subscription-started"]
    cancelled = next(m for m in world.recorder.messages if "ends on" in str(m["Subject"]))
    assert "the Basic plan" in cancelled.get_body(("plain",)).get_content()


def test_a_renewal_is_announced_once_a_few_days_before(world):
    from datetime import UTC, datetime, timedelta

    session, sub = subscribed(world)
    send(world, world.stripe.event("checkout.session.completed", session))
    billing = world.app.state.billing
    billing.reminders()
    assert "renewal-upcoming" not in templates(world)  # a month away
    soon = (datetime.now(UTC) + timedelta(days=3)).isoformat(timespec="seconds")
    record(world)["billing"]["renews_at"] = soon
    billing.reminders()
    billing.reminders()
    assert templates(world).count("renewal-upcoming") == 1
    assert record(world)["billing"]["reminded"] == soon
    assert "$399.00" in world.recorder.messages[-1].get_body(("plain",)).get_content()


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
    assert sorted(templates(world)) == ["subscription-ended", "subscription-started"]
    ended = next(m for m in world.recorder.messages if "has ended" in str(m["Subject"]))
    assert "the Basic plan now" in ended.get_body(("plain",)).get_content()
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
    sent = templates(world)
    assert "payment-failed" in sent and "subscription-ended" not in sent  # the failed payment says it once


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


def free_of_the_lock(world) -> bool:
    """Whether another thread can take the store's lock right now."""
    import threading

    got = []

    def attempt():
        got.append(world.store.lock.acquire(timeout=1))  # a mail log write holds it for a moment only
        if got[0]:
            world.store.lock.release()

    t = threading.Thread(target=attempt)
    t.start()
    t.join()
    return got[0]


def test_stripe_and_the_gateway_are_called_outside_the_lock(world, monkeypatch):
    billing, seen = world.app.state.billing, []
    fetch, push = billing.fetch, billing.core.push
    monkeypatch.setattr(billing, "fetch", lambda sub_id: (seen.append(("fetch", free_of_the_lock(world))),
                                                          fetch(sub_id))[1])
    monkeypatch.setattr(billing.core, "push", lambda r: (seen.append(("push", free_of_the_lock(world))), push(r))[1])
    session, sub = subscribed(world)
    assert send(world, world.stripe.event("checkout.session.completed", session)).json()["result"] == "active"
    world.client().get(f"/api/account/checkout/{session['id']}", params={"org": "main:a-dev"})
    assert seen and all(free for _, free in seen), seen
    assert {k for k, _ in seen} == {"fetch", "push"}


def test_a_failure_inside_the_handler_rolls_back_and_asks_for_a_retry(world, monkeypatch, caplog):
    session, sub = subscribed(world)
    billing = world.app.state.billing
    monkeypatch.setattr(billing, "plan_mail", lambda *a: (_ for _ in ()).throw(RuntimeError("mail template")))
    event = world.stripe.event("checkout.session.completed", session)
    reply = send(world, event)
    assert reply.status_code == 500
    assert record(world)["plan_id"] == "free" and not record(world).get("billing")
    assert event["id"] not in world.store.data["stripe_events"]
    assert event["id"] in caplog.text and SIGNING not in caplog.text
    monkeypatch.undo()
    assert send(world, event).json()["result"] == "active"  # Stripe's retry applies it whole


def test_an_oversized_webhook_is_refused_unread(world):
    hook = world.client("admin", header=False)
    reply = hook.post(HOOK, content=b"{}", headers={"Content-Length": str(2 << 20), "Stripe-Signature": "x"})
    assert reply.status_code == 413

    def chunks():
        for _ in range(20):
            yield b"x" * 65536

    assert hook.post(HOOK, content=chunks(), headers={"Stripe-Signature": "x"}).status_code == 413
    assert hook.post(HOOK, content=b"{}", headers={"Content-Length": "abc"}).status_code in (400, 413)


def test_a_malformed_session_id_never_reaches_stripe(world):
    from fastapi import HTTPException

    billing, before = world.app.state.billing, len(world.stripe.calls)
    for bad in ("cs_test_1", "../../v1/customers", "cs_test_abc/../x", "cs_live_" + "a" * 5):
        with pytest.raises(HTTPException) as e:
            billing.returned("main:a-dev", bad)
        assert e.value.status_code == 404
    assert len(world.stripe.calls) == before


def test_billing_writes_happen_under_the_lock(world, monkeypatch):
    import inspect

    store, unlocked = world.store, []
    save = store.save

    def watched():
        caller = inspect.stack()[1].function
        if caller in ("customer", "checkout", "overage") and not store.lock._is_owned():
            unlocked.append(caller)
        save()

    monkeypatch.setattr(store, "save", watched)
    session, sub = subscribed(world)
    send(world, world.stripe.event("checkout.session.completed", session))
    from datetime import UTC, datetime

    month, day = datetime.now(UTC).strftime("%Y-%m"), datetime.now(UTC).strftime("%Y-%m-%d")
    store.data["usage"][f"main|a-dev|{day}"] = {"gateway": "main", "org": "a-dev", "day": day,
                                                "counts": {"searches": 100000}}
    store.data["plans"]["pro"]["searches_per_1k_cents"] = 10
    world.app.state.billing.plans["pro"]["searches_per_1k_cents"] = 10
    assert world.client("admin").post("/api/billing/orgs/main:a-dev/overage", json={"month": month}).status_code == 201
    assert unlocked == []
