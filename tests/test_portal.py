# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import json

import pytest

from cp.catalog import MODELS
from cp.portal import gateway_uid
from tests.portal_fakes import ADA, ADA_TOP, BOB, BOB_TOP, IDP, World


@pytest.fixture
def world(store):
    w = World(store)
    w.client("admin").post("/api/billing/stripe/sync")
    return w


def keys(account):
    return sorted(o["key"] for o in account["orgs"])


def test_ada_sees_her_tenant_and_her_membership_only(world):
    account = world.client().get("/api/account").json()
    assert keys(account) == sorted([f"main:{ADA_TOP}", "main:a-dev", "main:b-research"])
    research = next(o for o in account["orgs"] if o["org_id"] == "b-research")
    assert (research["relation"], research["role"], research["plan"]["id"]) == ("member", "developer", "basic")
    assert account["tenant"] == {"tenant_id": ADA_TOP, "status": "ready"}
    assert account["person"] == {"name": "Ada Lovelace", "email": "ada@example.com"}
    assert account["billing"] == {"enabled": True, "test_mode": True}


def test_another_tenants_org_is_404(world):
    ada = world.client()
    assert ada.get(f"/api/account/orgs/main:{BOB_TOP}").status_code == 404
    assert ada.get("/api/account/orgs/main:nope").status_code == 404
    assert ada.post(f"/api/account/orgs/main:{BOB_TOP}/checkout", json={"plan_id": "pro"}).status_code == 404


def test_checkout_rules(world):
    ada = world.client()
    reply = ada.post("/api/account/orgs/main:b-research/checkout", json={"plan_id": "pro"})
    assert reply.status_code == 403
    assert reply.json()["detail"] == "only the owner of this organization manages its billing"
    world.store.data["plans"]["basic"]["enabled"] = False
    assert ada.post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "basic"}).json()["detail"] \
        == "this plan is not offered"


def test_checkout_params_and_return_apply_the_plan_before_the_webhook(world):
    ada = world.client()
    reply = ada.post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "pro", "nonce": "n1"})
    assert reply.status_code == 200 and reply.json()["url"].startswith("https://checkout.stripe.test/")
    method, path, p, idem = world.stripe.posts("/checkout/sessions")[0]
    assert p["mode"] == "subscription" and p["customer"].startswith("cus_")
    assert p["client_reference_id"] == "main:a-dev" and p["subscription_data[metadata][org_key]"] == "main:a-dev"
    assert "{CHECKOUT_SESSION_ID}" in p["success_url"] and idem == "checkout-main:a-dev-pro-n1"
    again = ada.post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "pro"})
    assert again.json()["url"] == reply.json()["url"] and len(world.stripe.posts("/checkout/sessions")) == 1
    session = next(iter(world.stripe.sessions))
    world.stripe.pay(session)
    card = ada.get(f"/api/account/checkout/{session}", params={"org": "main:a-dev"}).json()
    assert card["plan"]["id"] == "pro" and card["billing"]["status"] == "active"
    assert world.gw.orgs["a-dev"]["plan"]["id"] == "pro"
    assert ada.post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "basic"}).status_code == 409
    change = ada.post("/api/account/orgs/main:a-dev/change", json={"plan_id": "free"})
    assert change.status_code == 200 and world.stripe.portals[-1]["flow_data[type]"] == "subscription_cancel"
    ada.post("/api/account/orgs/main:a-dev/change", json={"plan_id": "basic"})
    assert world.stripe.portals[-1]["flow_data[type]"] == "subscription_update_confirm"


def test_invoices_are_the_owners_own(world):
    world.store.data["billing_invoices"] = {
        "in_a": {"org_key": "main:a-dev", "tenant": ADA_TOP, "number": "A-1", "amount_paid": 4900, "currency": "usd",
                 "status": "paid", "hosted_invoice_url": "https://pay.test/a", "period_start": None,
                 "period_end": None, "created": "2026-12-01T00:00:00+00:00"},
        "in_b": {"org_key": "main:b-research", "tenant": BOB_TOP, "number": "B-1", "amount_paid": 4900,
                 "currency": "usd", "status": "paid", "hosted_invoice_url": "https://pay.test/b",
                 "period_start": None, "period_end": None, "created": "2026-12-01T00:00:00+00:00"}}
    assert [i["id"] for i in world.client().get("/api/account/invoices").json()["invoices"]] == ["in_a"]
    assert world.client().get("/api/account/orgs/main:b-research").json()["invoices"] == []
    assert [i["id"] for i in world.client(who=BOB).get("/api/account/invoices").json()["invoices"]] == ["in_b"]


def test_no_portal_reply_names_models_or_providers(world):
    ada = world.client()
    replies = [ada.get(p).json() for p in ("/api/account", "/api/account/plans", f"/api/account/orgs/main:{ADA_TOP}",
                                           "/api/account/orgs/main:b-research", "/api/account/invoices")]
    text = json.dumps(replies).lower()
    for word in [*(m.lower() for ms in MODELS.values() for m in ms), "embedder", "reranker", "typesafe", "provider",
                 "prod_", "price_", "cus_", "sub_"]:
        assert word not in text, word


def test_plans_show_only_enabled_public_plans(world):
    world.store.data["plans"]["basic"]["public"] = False
    shown = world.client().get("/api/account/plans").json()
    assert [p["id"] for p in shown["plans"]] == ["free", "pro"] and shown["test_mode"] is True
    pro = shown["plans"][1]
    assert pro["price"] == 39900 and {"key": "spaces", "label": "Spaces", "value": 50} in pro["limits"]


def test_an_older_gateway_falls_back_to_the_owner_match(store):
    world = World(store, adapter=2)
    account = world.client().get("/api/account").json()
    assert keys(account) == sorted([f"main:{ADA_TOP}", "main:a-dev"])
    assert all(o["relation"] == "owner" for o in account["orgs"])


def test_the_gateway_id_comes_from_issuer_and_subject():
    assert gateway_uid(IDP, ADA["sub"]).startswith("u_") and len(gateway_uid(IDP, ADA["sub"])) == 26
    assert gateway_uid(IDP, ADA["sub"]) != gateway_uid("https://other.test", ADA["sub"])


def test_delete_account_requires_no_live_subscription(world):
    ada = world.client()
    ada.post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "pro"})
    session = next(iter(world.stripe.sessions))
    world.stripe.pay(session)
    ada.get(f"/api/account/checkout/{session}", params={"org": "main:a-dev"})
    assert ada.request("DELETE", "/api/account", json={"confirm": "wrong"}).status_code == 400
    assert ada.request("DELETE", "/api/account", json={"confirm": ADA_TOP}).status_code == 409


def test_delete_account_idempotent(world):
    ada = world.client()
    reply = ada.request("DELETE", "/api/account", json={"confirm": ADA_TOP})
    assert reply.status_code == 200 and reply.json() == {"deleted": True}
    assert world.gw.deleted == [gateway_uid(IDP, ADA["sub"])]
    assert world.store.data["tenants"][ADA_TOP]["status"] == "deleted"
    assert world.store.data["orgs"][f"main:{ADA_TOP}"]["status"] == "deleted"
    assert world.client().get("/api/account").json()["tenant"]["status"] == "setting_up"
