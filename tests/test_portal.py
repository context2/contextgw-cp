# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import json

import pytest

from cp import messages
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


def test_the_switcher_lists_organizations_each_with_its_own_plan(world):
    account = world.client().get("/api/account").json()
    assert "plan" not in account["tenant"]  # a tenant owns organizations; it has no plan
    assert not any("main" in o for o in account["orgs"])  # no organization is a main one
    assert all(o["key"].startswith("main:") and o["org_id"] and o["plan"]["id"] for o in account["orgs"])


def test_another_tenants_org_is_404(world):
    ada = world.client()
    assert ada.get(f"/api/account/orgs/main:{BOB_TOP}").status_code == 404
    assert ada.get("/api/account/orgs/main:nope").status_code == 404
    assert ada.post(f"/api/account/orgs/main:{BOB_TOP}/checkout", json={"plan_id": "pro"}).status_code == 404


def test_checkout_rules(world):
    ada = world.client()
    reply = ada.post("/api/account/orgs/main:b-research/checkout", json={"plan_id": "pro"})
    assert reply.status_code == 403
    assert reply.json()["detail"] == messages.text("owner_only")
    world.store.data["plans"]["basic"]["enabled"] = False
    assert ada.post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "basic"}).json()["detail"] \
        == messages.text("plan_not_offered")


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


def test_deleting_an_account_mails_the_person_a_confirmation(store):
    world = World(store, mail=True)
    assert world.client().request("DELETE", "/api/account", json={"confirm": ADA_TOP}).status_code == 200
    world.mailer.drain()
    assert world.recorder.subjects() == ["Your Context Gateway account was deleted"]
    message = world.recorder.messages[0]
    text = message.get_body(("plain",)).get_content()
    assert str(message["To"]) == ADA["email"] and "Hi Ada" in text and "Your organizations were deleted" in text
    assert ADA_TOP not in text and ADA_TOP not in message.get_body(("html",)).get_content()


MALLORY ={"sub": "mallory-sub", "email": "mallory@example.com", "name": "Mallory"}


def test_deleting_an_account_closes_only_a_tenant_the_caller_owns(world):
    uid = gateway_uid(IDP, MALLORY["sub"])
    world.gw.people[uid] = {"uid": uid, "home": BOB_TOP, "invites": [], "memberships": [
        {"org_id": "b-research", "tenant": BOB_TOP, "relation": "member", "role": "developer"}]}
    mallory = world.client(who=MALLORY)
    assert mallory.get("/api/account").json()["tenant"]["tenant_id"] == BOB_TOP
    reply = mallory.request("DELETE", "/api/account", json={"confirm": BOB_TOP})
    assert reply.status_code == 200 and world.gw.deleted == [uid]  # her own data and memberships only
    assert world.store.data["tenants"][BOB_TOP].get("status") != "deleted"
    assert world.store.data["orgs"][f"main:{BOB_TOP}"]["status"] == "active"
    assert world.store.data["orgs"]["main:b-research"]["status"] == "active"


def test_the_scope_is_cached_and_refreshed_at_most_every_few_seconds(world):
    ada = world.client()
    for _ in range(5):
        assert ada.get("/api/account").status_code == 200
    ada.get("/api/account/orgs/main:a-dev")
    assert world.gw.people_calls == 1
    ada.request("DELETE", "/api/account", json={"confirm": "wrong"})  # asks for fresh, within the refresh floor
    assert world.gw.people_calls == 1


def test_concurrent_pages_ask_the_gateways_once(world):
    from concurrent.futures import ThreadPoolExecutor

    ada = world.client()
    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(lambda _: ada.get("/api/account").status_code, range(8)))
    assert codes == [200] * 8 and world.gw.people_calls == 1


def test_member_emails_are_masked_for_anyone_but_the_owner(world):
    world.gw.tenants = [{"org_id": BOB_TOP, "members": [
        {"name": "Bob Baker", "email": "bob@example.com", "relation": "owner", "role": "admin", "org": BOB_TOP},
        {"name": "Ada Lovelace", "email": "ada@example.com", "relation": "member", "role": "developer",
         "org": "b-research"}]}]
    seen = world.client().get("/api/account/orgs/main:b-research").json()["members"]
    assert {m["email"] for m in seen} == {"b•••@example.com", "a•••@example.com"}
    seen = world.client(who=BOB).get("/api/account/orgs/main:b-research").json()["members"]
    assert {m["email"] for m in seen} == {"bob@example.com", "ada@example.com"}


def test_a_checkout_return_checks_the_session_id_and_is_rate_limited(world):
    ada = world.client()
    before = len(world.stripe.calls)
    for bad in ("../customers/cus_1", "cs_test_short", "cs_prod_a1B2c3D4e5f6", "pi_a1B2c3D4e5f6g7"):
        assert ada.get(f"/api/account/checkout/{bad}", params={"org": "main:a-dev"}).status_code == 404
    assert len(world.stripe.calls) == before  # nothing reached Stripe
    codes = [ada.get("/api/account/checkout/cs_test_a1B2c3D4e5xx", params={"org": "main:a-dev"}).status_code
             for _ in range(12)]
    assert codes[:10] == [404] * 10 and codes[10:] == [429, 429]


def test_the_portal_lists_only_visible_organizations(world):
    world.store.data["orgs"][f"main:{ADA_TOP}"] |= {"hidden": True, "kind": "root"}  # the tenant's root
    ada = world.client()
    assert keys(ada.get("/api/account").json()) == ["main:a-dev", "main:b-research"]
    assert ada.get(f"/api/account/orgs/main:{ADA_TOP}").status_code == 404


def test_only_the_owner_of_the_tenant_bills_even_when_a_gateway_says_owner(world):
    uid = gateway_uid(IDP, ADA["sub"])
    for m in world.gw.people[uid]["memberships"]:
        if m["org_id"] == "b-research":
            m["relation"] = "owner"  # Bob's tenant: Ada owns none of it
    ada = world.client()
    research = next(o for o in ada.get("/api/account").json()["orgs"] if o["org_id"] == "b-research")
    assert research["relation"] == "member" and research["billing"]["owner_name"] == BOB["name"]
    for reply in (ada.post("/api/account/orgs/main:b-research/checkout", json={"plan_id": "pro"}),
                  ada.post("/api/account/orgs/main:b-research/change", json={"plan_id": "pro"}),
                  ada.post("/api/account/portal", json={"org": "main:b-research"}),
                  ada.get("/api/account/invoices", params={"org": "main:b-research"})):
        assert reply.status_code == 403 and reply.json()["detail"] == messages.text("owner_only")


def test_the_billing_selector_lists_owned_organizations_only(world):
    world.store.data["orgs"][f"main:{ADA_TOP}"] |= {"hidden": True, "kind": "root"}
    orgs = world.client().get("/api/account").json()["orgs"]
    assert sorted(o["key"] for o in orgs if o["relation"] == "owner") == ["main:a-dev"]
    assert world.client().get("/api/account/invoices", params={"org": "main:a-dev"}).status_code == 200


def test_a_member_who_owns_nothing_gets_no_billing(world):
    uid = gateway_uid(IDP, ADA["sub"])
    world.gw.people[uid]["memberships"] = [m for m in world.gw.people[uid]["memberships"]
                                           if m["org_id"] == "b-research"]
    world.store.data["tenants"][ADA_TOP]["owner"] = {"sub": "someone-else", "iss": IDP}
    world.gw.people[uid]["home"] = None
    ada = world.client()
    assert [o["relation"] for o in ada.get("/api/account").json()["orgs"]] == ["member"]
    assert ada.post("/api/account/portal", json={}).status_code == 403
    assert ada.get("/api/account/invoices").status_code == 403


def test_plan_comparison_lists_skills(world):
    shown = world.client().get("/api/account/plans").json()["plans"]
    by = {p["id"]: {f["key"]: f["on"] for f in p["features"]} for p in shown}
    assert [by[p]["skills"] for p in ("free", "basic", "pro")] == [False, True, True]
    assert [by[p]["skills_smart"] for p in ("free", "basic", "pro")] == [False, False, True]
    pro = next(p for p in shown if p["id"] == "pro")
    assert {"key": "skills", "label": "Skills", "value": 500} in pro["limits"]
    assert {"key": "skill_bytes", "label": "Skill storage", "value": 2_000_000_000} in pro["limits"]


def test_plan_comparison_lists_playground_insights_on_every_plan(world):
    shown = world.client().get("/api/account/plans").json()["plans"]
    by = {p["id"]: {f["key"]: f["label"] for f in p["features"] if f["on"]} for p in shown}
    assert all(by[p].get("playground_insights") == "Playground insights" for p in ("free", "basic", "pro"))
