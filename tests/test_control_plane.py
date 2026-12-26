# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import os
import time
from pathlib import Path

import httpx
import jwt
import pytest
from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.testclient import TestClient

from cp import poller
from cp.app import Settings, build_app
from cp.auth import COOKIE, Auth
from cp.gateway import Gateway
from cp.vault import Vault
from tests.conftest import ISSUER, SECRET, add_tenant, reach

GATEWAY = {"gateway_id": "eu-1", "name": "F", "url": "http://gateway.test", "secret": SECRET}


def tenant(cp, tenant_id="acme", plan="pro"):
    return add_tenant(cp, tenant_id, plan_id=plan)


def test_a_gateway_is_connected_and_reported_up(registered, fake):
    assert fake.connected is True
    gateways = registered.get("/api/overview").json()["gateways"]
    assert gateways[0]["up"] is True and gateways[0]["connected"] is True


def test_the_overview_counts_plans_growth_today_and_invoices(registered, store):
    tenant(registered)
    registered.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme EU", "tenant": "acme", "plan_id": "basic"})
    store.data["orgs"]["eu-1:acme"]["billing"] = {"status": "active", "cancel_at": f"{time.strftime('%Y-%m')}-28"}
    store.data["orgs"]["eu-1:acme-eu"]["billing"] = {"status": "unpaid"}
    today, month = time.strftime("%Y-%m-%d"), time.strftime("%Y-%m")
    for org, searches in (("acme", 90000), ("acme-eu", 2000)):
        store.data["usage"][f"eu-1|{org}|{today}"] = {"gateway": "eu-1", "org": org, "day": today,
                                                       "counts": {"searches": searches, "context_tokens": 10}}
    store.data["invoices"][f"acme|{month}"] = {"id": "in_1", "status": "open"}
    store.data["billing_invoices"]["in_2"] = {"org_key": "eu-1:acme", "amount_paid": 39900, "status": "paid",
                                              "created": f"{month}-01T00:00:00+00:00"}
    over = registered.get("/api/overview").json()
    assert "audit" not in over
    mix = {p["plan_id"]: p for p in over["plans_mix"]}
    assert [p["plan_id"] for p in over["plans_mix"]] == ["free", "basic", "pro"]
    assert (mix["pro"]["orgs"], mix["pro"]["share"], mix["pro"]["mrr"], mix["pro"]["price"]) == (1, 50.0, 399, 399)
    assert (mix["basic"]["orgs"], mix["basic"]["mrr"], mix["free"]["orgs"], mix["free"]["share"]) == (1, 0, 0, 0)
    assert over["growth"] == {"new_this_month": 2, "new_last_month": 0, "paid": 1,
                              "cancellations": 1}
    assert {k: over["today"][k] for k in ("searches", "tokens", "near_limit", "at_limit")} == \
        {"searches": 92000, "tokens": 20, "near_limit": 1, "at_limit": 1}
    assert [(o["key"], o["tenant"], o["org_id"], o["plan_name"], o["searches"]) for o in over["today"]["busiest"]] \
        == [("eu-1:acme", "acme", "acme", "Ultimate", 90000), ("eu-1:acme-eu", "acme", "acme-eu", "Standard", 2000)]
    assert over["invoices"] == {"open": 1, "open_amount": 417.4, "paid_month": 399.0, "failed": 1}


def test_the_gateway_secret_is_never_returned(registered):
    listed = registered.get("/api/gateways").json()
    assert SECRET not in str(listed) and listed["gateways"][0]["secret"] == {"set": True, "rotated_at": None,
                                                                            "pending": False}


def test_a_wrongly_signed_call_is_refused_by_the_gateway(registered, fake):
    bad = Gateway("http://gateway.test", "another-secret-of-at-least-32-characters!", ISSUER,
                  TestClient(fake.app))
    with pytest.raises(Exception, match="did not accept the control plane's credentials"):
        bad.call("GET", "/manifest")


def test_a_tenant_is_pushed_to_the_gateway_with_its_whole_plan(registered, fake):
    out = tenant(registered)
    assert out["synced"] is True
    org_id, body = fake.puts[-1]
    assert org_id == "acme" and body["status"] == "active" and body["parent"] is None and body["name"] == "Acme"
    assert body["plan"]["id"] == "pro" and body["plan"]["models"]["embedder"] == "Xenova/bge-small-en-v1.5"
    assert body["plan"]["limits"]["spaces"] == 50


def test_every_push_carries_the_whole_organization(registered, fake):
    tenant(registered)
    registered.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme EU", "tenant": "acme"})
    registered.patch("/api/orgs/eu-1:acme-eu", json={"status": "suspended"})
    _, body = fake.puts[-1]
    assert body["name"] == "Acme EU" and body["parent"] == "acme" and body["status"] == "suspended"
    assert body["plan"]["id"] == "free"


def test_create_org_defaults_free(registered, fake):
    tenant(registered)
    out = registered.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme EU", "tenant": "acme"}).json()
    assert out["plan_id"] == "free" and fake.orgs["acme-eu"]["plan"]["limits"]["spaces"] == 1
    body = {"org_id": "acme-us", "name": "US", "tenant": "acme", "plan_id": "basic"}
    chosen = registered.post("/api/orgs", json=body)
    assert chosen.json()["plan_id"] == "basic"


def test_a_taken_handle_is_refused(registered):
    tenant(registered)
    with pytest.raises(HTTPException) as again:
        add_tenant(registered, "acme", "x")
    assert again.value.status_code == 409


def test_an_edited_plan_reaches_every_organization_on_it(registered, fake):
    tenant(registered)
    tenant(registered, "globex", "basic")
    plan = registered.get("/api/catalog").json()["plans"]["pro"]
    plan["limits"]["spaces"] = 80
    reply = registered.put("/api/plans/pro", json=plan)
    assert reply.json() == {"updated": 1, "failed": 0}
    assert fake.orgs["acme"]["plan"]["limits"]["spaces"] == 80
    assert fake.orgs["globex"]["plan"]["limits"]["spaces"] == 3


def test_a_limit_the_gateway_does_not_enforce_is_refused(registered):
    plan = registered.get("/api/catalog").json()["plans"]["pro"]
    plan["limits"]["seats"] = 3
    assert registered.put("/api/plans/pro", json=plan).status_code == 400


def test_an_organization_limit_override_survives_a_plan_change(registered, fake):
    tenant(registered, "globex", "basic")
    registered.patch("/api/orgs/eu-1:globex", json={"limits": {"spaces": 9}})
    registered.patch("/api/orgs/eu-1:globex", json={"plan_id": "pro"})
    assert fake.orgs["globex"]["plan"]["limits"]["spaces"] == 9


def test_a_model_rollout_reaches_only_its_scope(registered, fake):
    tenant(registered)
    tenant(registered, "globex", "basic")
    reply = registered.post("/api/models/upgrade", json={"kind": "reranker", "to": "BAAI/bge-reranker-base",
                                                         "scope": "tenant", "target": "acme"})
    assert reply.json() == {"updated": 1, "failed": 0}
    assert fake.orgs["acme"]["plan"]["models"]["reranker"] == "BAAI/bge-reranker-base"
    assert fake.orgs["globex"]["plan"]["models"]["reranker"] == "Xenova/ms-marco-MiniLM-L-6-v2"


def test_a_model_outside_the_catalog_is_refused(registered):
    tenant(registered)
    reply = registered.post("/api/models/upgrade", json={"kind": "embedder", "to": "nope", "scope": "all"})
    assert reply.status_code == 400


def test_a_failed_push_is_shown_and_does_not_lose_the_organization(registered, fake):
    put = "/cx/v1/control/orgs/{org_id}"
    fake.app.router.routes = [r for r in fake.app.router.routes if getattr(r, "path", "") != put]
    out = tenant(registered)
    assert out["synced"] is False and out["error"]


def test_plugins_are_the_gateways_own_list_and_changes_use_its_api(registered, fake):
    listed = registered.get("/api/plugins").json()["gateways"]["eu-1"]
    assert listed["extras"][0]["name"] == "presidio" and listed["install_enabled"] is True
    reply = registered.post("/api/gateways/eu-1/plugins", json={"name": "presidio", "version": "1.0.0",
                                                                "action": "install"})
    assert reply.json()["state"] == "applied"
    assert fake.module_calls == [("install", {"extra": "presidio", "version": "1.0.0"})]
    registered.post("/api/gateways/eu-1/plugins", json={"name": "presidio", "action": "uninstall"})
    assert fake.module_calls[-1] == ("uninstall", {"extra": "presidio"})


def test_a_plugin_waits_when_the_gateway_has_no_modules_api(registered, fake):
    fake.modules = False
    reply = registered.post("/api/gateways/eu-1/plugins", json={"name": "presidio", "action": "install"})
    assert reply.json()["state"] == "pending"
    page = registered.get("/api/plugins").json()["gateways"]["eu-1"]
    assert "error" in page and page["wanted"]["presidio"]["action"] == "install"
    fake.modules = True
    assert registered.post("/api/gateways/eu-1/plugins", json={"name": "presidio", "action": "install"}) \
        .json()["state"] == "applied"
    assert registered.get("/api/plugins").json()["gateways"]["eu-1"]["wanted"] == {}


def test_a_gateway_refusal_of_a_module_is_shown_not_hidden(registered, fake):
    fake.refuse = "no module 'nope'"
    reply = registered.post("/api/gateways/eu-1/plugins", json={"name": "nope", "action": "install"})
    assert reply.status_code == 404 and "has no module called nope" in reply.json()["detail"]


def test_a_token_is_minted_inside_an_organization(registered):
    tenant(registered)
    out = registered.post("/api/orgs/eu-1:acme/tokens", json={"subject": "first-admin"}).json()
    assert out["token"] == "token-for-acme"


def test_deleting_a_parent_with_children_is_refused(registered, fake):
    tenant(registered)
    registered.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme EU", "tenant": "acme"})
    assert registered.delete("/api/orgs/eu-1:acme").status_code == 400
    assert registered.delete("/api/orgs/eu-1:acme-eu").status_code == 200
    assert registered.delete("/api/orgs/eu-1:acme").status_code == 200
    assert fake.purges == [("acme-eu", True), ("acme", True)]
    assert registered.get("/api/tenants").json()["tenants"] == []


def month_row(org, day, **counts):
    return {"org": org, "day": day, "counts": counts}


def test_usage_is_polled_into_history_and_survives_the_gateway_going_away(registered, fake, store, settings):
    tenant(registered)
    fake.rows = [month_row("acme", time.strftime("%Y-%m-%d"), requests=10, searches=4)]
    poller.poll_once(store, reach(settings))
    fake.app.router.routes.clear()
    poller.poll_once(store, reach(settings))
    assert registered.get("/api/usage").json()["usage"][0]["counts"]["searches"] == 4
    assert registered.get("/api/overview").json()["gateways"][0]["up"] is False


def test_a_days_count_is_replaced_not_added_when_read_again(registered, fake, store, settings):
    tenant(registered)
    day = time.strftime("%Y-%m-%d")
    make = reach(settings)
    fake.rows = [month_row("acme", day, requests=5)]
    poller.poll_once(store, make)
    fake.rows = [month_row("acme", day, requests=9)]
    poller.poll_once(store, make)
    assert [r["counts"]["requests"] for r in registered.get("/api/usage").json()["usage"]] == [9]


def stripe_transport(calls):
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.url.path, request.content.decode(), request.headers["idempotency-key"]))
        path = request.url.path
        if path.endswith("/finalize"):
            return httpx.Response(200, json={"id": "in_1", "status": "open",
                                             "hosted_invoice_url": "https://pay.test/in_1"})
        if path == "/v1/invoices":
            return httpx.Response(200, json={"id": "in_1"})
        return httpx.Response(200, json={"id": "cus_1"})
    return httpx.MockTransport(handler)


def test_an_invoice_is_created_once_per_tenant_and_month(store, fake, settings):
    calls = []
    settings.stripe_key, settings.stripe_client = "sk_test_x", httpx.Client(transport=stripe_transport(calls))
    with TestClient(build_app(store, settings=settings)) as cp:
        cp.post("/api/gateways", json=GATEWAY)
        tenant(cp)
        month = time.strftime("%Y-%m")
        store.data["usage"]["eu-1|acme|x"] = {"gateway": "eu-1", "org": "acme", "day": f"{month}-01",
                                              "counts": {"searches": 5000}}
        made = cp.post("/api/orgs/eu-1:acme/invoice")
        assert made.status_code == 201 and made.json()["url"] == "https://pay.test/in_1"
        items = [c for c in calls if c[0] == "/v1/invoiceitems"]
        assert "amount=39900" in items[0][1] and "amount=100" in items[1][1]  # $399 plan, 5000 searches at 20 cents
        assert {c[2] for c in calls if c[0] == "/v1/invoiceitems"} == {f"item-acme-{month}-0", f"item-acme-{month}-1"}
        assert cp.post("/api/orgs/eu-1:acme/invoice").status_code == 409
        assert cp.get("/api/billing").json()["invoices"][0]["invoice"]["id"] == "in_1"


def test_an_invoice_needs_stripe(registered):
    tenant(registered)
    assert registered.post("/api/orgs/eu-1:acme/invoice").status_code == 503
    registered.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme EU", "tenant": "acme"})
    assert registered.post("/api/orgs/eu-1:acme-eu/invoice").status_code == 409  # billed with its parent


def test_sign_up_creates_a_free_tenant_and_a_first_token(registered, fake):
    reply = registered.post("/api/public/signup", json={"tenant_id": "initech", "name": "Initech", "email": "a@b.co"})
    assert reply.status_code == 201 and reply.json()["token"] == "token-for-initech"
    assert fake.orgs["initech"]["plan"]["id"] == "free"
    again = registered.post("/api/public/signup", json={"tenant_id": "initech", "name": "x", "email": "a@b.co"})
    assert again.status_code == 409


def test_sign_up_is_rate_limited_per_address(registered):
    codes = [registered.post("/api/public/signup", json={"tenant_id": f"t{n}", "name": "x", "email": "a@b.co"})
             .status_code for n in range(7)]
    assert codes[:5] == [201] * 5 and codes[5:] == [429, 429]


def test_sign_up_is_closed_without_a_gateway(store, settings):
    settings.signup_gateway = None
    with TestClient(build_app(store, settings=settings)) as cp:
        assert cp.post("/api/public/signup", json={"tenant_id": "x", "name": "x", "email": "a@b.co"}).status_code == 404


def signed_in(store, settings, role):
    auth = Auth(secret="s" * 40, issuer="https://idp.test", client_id="cp", client_secret="x", base_url="https://c.test")
    app = TestClient(build_app(store, auth, settings))
    return app, auth.issue("ops@example.com", role)


def test_the_console_and_api_need_a_session(store, settings):
    cp, _ = signed_in(store, settings, "admin")
    assert cp.get("/api/overview").status_code == 401
    assert cp.get("/", follow_redirects=False).headers["location"] == "/auth/login"
    assert cp.get("/healthz").status_code == 200


def test_a_viewer_reads_and_cannot_change(store, settings):
    cp, token = signed_in(store, settings, "viewer")
    cp.cookies.set(COOKIE, token)
    assert cp.get("/api/overview").status_code == 200
    assert cp.post("/api/gateways", json={}).status_code == 403


def test_an_admin_changes_and_the_audit_names_them(store, settings):
    cp, token = signed_in(store, settings, "admin")
    cp.cookies.set(COOKIE, token)
    assert cp.post("/api/gateways", json=GATEWAY, headers={"X-CP-Console": "1"}).status_code == 201
    assert store.data["audit"][0]["actor"] == "ops@example.com"


def test_a_forged_or_expired_session_is_refused(store, settings):
    cp, _ = signed_in(store, settings, "admin")
    forged = jwt.encode({"sub": "x", "role": "admin", "exp": int(time.time()) + 60}, "wrong" * 10, "HS256")
    expired = jwt.encode({"sub": "x", "role": "admin", "exp": int(time.time()) - 1}, "s" * 40, "HS256")
    for token in (forged, expired):
        cp.cookies.set(COOKIE, token)
        assert cp.get("/api/overview").status_code == 401


def test_groups_decide_the_role():
    auth = Auth("s" * 40, "https://idp.test", "cp", "x")
    assert auth.role_of({"groups": ["cp-admin"]}) == "admin"
    assert auth.role_of({"groups": ["cp-viewer"]}) == "viewer"
    assert auth.role_of({"roles": ["cp-admin", "cp-viewer"]}) == "admin"
    assert auth.role_of({"groups": ["staff"]}) is None


def test_a_callback_with_the_wrong_state_or_an_expired_flow_is_refused():
    auth = Auth("s" * 40, "https://idp.test", "cp", "x")
    flow = jwt.encode({"state": "right", "nonce": "n", "verifier": "v", "exp": int(time.time()) + 60}, "s" * 40,
                      "HS256")
    with pytest.raises(Exception, match="does not match the one you started"):
        auth.finish("code", "wrong", flow)
    old = jwt.encode({"state": "right", "nonce": "n", "verifier": "v", "exp": int(time.time()) - 1}, "s" * 40, "HS256")
    with pytest.raises(Exception, match="expired"):
        auth.finish("code", "right", old)


def test_gateway_secrets_are_encrypted_at_rest(store, settings):
    from cryptography.fernet import Fernet
    settings.secret_key = Fernet.generate_key().decode()
    with TestClient(build_app(store, settings=settings)) as cp:
        cp.post("/api/gateways", json=GATEWAY)
        assert store.data["gateways"]["eu-1"]["secret"].startswith("enc:") and SECRET not in str(store.data)
        assert cp.post("/api/gateways/eu-1/connect").status_code == 200


def test_a_vault_opens_only_with_its_key():
    from cryptography.fernet import Fernet
    sealed = Vault(Fernet.generate_key().decode()).seal("hello")
    with pytest.raises(ValueError, match="does not open"):
        Vault(Fernet.generate_key().decode()).unseal(sealed)
    with pytest.raises(ValueError, match="not set"):
        Vault(None).unseal(sealed)
    assert Vault(None).unseal("plain") == "plain"


def test_the_store_is_reloaded_after_a_restart(registered, store):
    tenant(registered)
    from cp.store import Store
    again = Store(store.path)
    assert "acme" in again.data["tenants"] and again.data["audit"]


def test_settings_default_to_the_control_host():
    assert Settings().issuer == "control.cxt2.xyz"


@pytest.mark.skipif(not os.environ.get("CP_TEST_DSN"), reason="set CP_TEST_DSN to a PostgreSQL database")
def test_the_postgres_store_round_trips():
    from cp.store import open_store
    first = open_store(os.environ["CP_TEST_DSN"], Path("unused"))
    first.data["gateways"]["pg-test"] = {"name": "x"}
    first.audit("test", "pg")
    again = open_store(os.environ["CP_TEST_DSN"], Path("unused"))
    assert again.data["gateways"]["pg-test"] == {"name": "x"} and again.data["audit"][0]["action"] == "test"


def person(n, ou, **extra):
    return {"id": f"u{n}", "type": "employee", "ouHandle": ou, "display": f"User {n}",
            "attributes": {"email": f"u{n}@example.com", "username": f"user{n}"}, **extra}


def with_idp(store, settings, idp, auth=None):
    settings.idp_url, settings.idp_client_id, settings.idp_client_secret = "http://idp.test", "cp", "secret"
    settings.idp_client = TestClient(idp.app)
    return TestClient(build_app(store, auth, settings))


def test_accounts_are_tied_to_the_tenant_and_organization_whose_handle_is_their_unit(store, settings, idp):
    locked = {"value": "LOCKED", "details": {"reason": "FAILED_ATTEMPTS"}}
    idp.users = [person(1, "acme"), person(2, "acme-eu", status=locked), person(3, "globex"),
                     person(4, "nobody", lastLoginAt="2026-12-20T10:00:00Z")]
    with with_idp(store, settings, idp) as cp:
        cp.post("/api/gateways", json=GATEWAY)
        tenant(cp)
        cp.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme EU", "tenant": "acme"})
        tenant(cp, "globex", "basic")
        everyone = {u["id"]: u for u in cp.get("/api/users").json()["users"]}
        assert everyone["u1"]["tenant"] == "acme" and everyone["u1"]["org"] == "acme"
        assert everyone["u2"]["tenant"] == "acme" and everyone["u2"]["org"] == "acme-eu"
        assert everyone["u2"]["status"] == "LOCKED" and everyone["u2"]["reason"] == "FAILED_ATTEMPTS"
        assert everyone["u4"]["tenant"] is None and everyone["u4"]["last_login"] == "2026-12-20T10:00:00Z"
        assert everyone["u1"]["name"] == "User 1" and everyone["u1"]["email"] == "u1@example.com"
        mine = cp.get("/api/users", params={"tenant": "acme"}).json()["users"]
        assert {u["id"] for u in mine} == {"u1", "u2"}


def test_accounts_are_read_a_page_at_a_time_with_one_token(store, settings, idp):
    idp.users = [person(n, "acme") for n in range(250)]
    with with_idp(store, settings, idp) as cp:
        assert len(cp.get("/api/users").json()["users"]) == 250
        cp.get("/api/users")
        assert idp.tokens == 1
        offsets = [c[1] for c in idp.calls if c[0] == "users"][:3]
        assert offsets == [0, 100, 200] and idp.calls[0][1].startswith("grant_type=client_credentials")


def test_a_name_comes_from_the_best_attribute_there_is(store, settings, idp):
    idp.users = [{"id": "a", "ouHandle": "x", "attributes": {"firstname": "Ada", "lastname": "Lovelace"}},
                     {"id": "b", "ouHandle": "x", "attributes": {"username": "grace"}}, {"id": "c", "attributes": {}}]
    with with_idp(store, settings, idp) as cp:
        names = {u["id"]: u["name"] for u in cp.get("/api/users").json()["users"]}
        assert names == {"a": "Ada Lovelace", "b": "grace", "c": "c"}


def test_accounts_say_so_when_no_identity_provider_is_connected(cp):
    assert cp.get("/api/users").json() == {"configured": False, "users": []}


def test_an_identity_provider_that_is_down_is_reported(store, settings, idp):
    idp.app.router.routes = [r for r in idp.app.router.routes if getattr(r, "path", "") != "/users"]
    with with_idp(store, settings, idp) as cp:
        reply = cp.get("/api/users")
        assert reply.status_code == 502 and "user directory" in reply.json()["detail"]


def test_the_service_publishes_no_api_docs(cp):
    for path in ("/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"):
        assert cp.get(path).status_code == 404, path
    assert cp.get("/healthz").status_code == 200


class SignsIn(Auth):
    """An Auth whose identity provider has already verified the ID token: `claims` is who signs in, in no group."""

    claims = {"iss": "https://idp.test", "sub": "s-first", "email": "first@example.com", "email_verified": True}

    def verify(self, code, state, flow):
        return dict(self.claims)


def signs_in(**options) -> SignsIn:
    return SignsIn(secret="s" * 40, issuer="https://idp.test", client_id="cp", client_secret="x", **options)


def role(cp) -> str:
    reply = cp.get("/auth/callback?code=c&state=s", follow_redirects=False)
    if reply.status_code != 307:
        return str(reply.status_code)
    return jwt.decode(reply.cookies[COOKIE], "s" * 40, algorithms=["HS256"])["role"]


def test_the_first_person_to_sign_in_owns_the_console_and_keeps_it_without_the_portal(store, settings):
    auth = signs_in(first_admin=True, portal=False)
    with TestClient(build_app(store, auth, settings)) as cp:
        assert role(cp) == "admin"
        assert store.data["owner"]["sub"] == "s-first" and store.data["owner"]["iss"] == "https://idp.test"
        auth.claims = {**SignsIn.claims, "sub": "s-second", "email": "second@example.com"}
        assert role(cp) == "403"
        auth.claims = {**SignsIn.claims, "sub": "s-other"}  # the same email on another subject is someone else
        assert role(cp) == "403"
        auth.claims = SignsIn.claims
        assert role(cp) == "admin"


def test_without_first_admin_nobody_outside_a_group_gets_in(store, settings):
    with TestClient(build_app(store, signs_in(portal=False), settings)) as cp:
        assert role(cp) == "403"
        assert "owner" not in store.data


def test_with_the_portal_open_the_first_admin_must_be_the_one_named(store, settings):
    auth = signs_in(first_admin=True)
    with TestClient(build_app(store, auth, settings)) as cp:
        assert role(cp) == "customer" and "owner" not in store.data  # unnamed: nobody claims the console


def test_the_named_first_admin_needs_a_verified_email_and_no_customer_before_them(store, settings):
    auth = signs_in(first_admin=True, first_admin_id="first@example.com")
    with TestClient(build_app(store, auth, settings)) as cp:
        auth.claims = {**SignsIn.claims, "email_verified": False}
        assert role(cp) == "customer" and "owner" not in store.data
        auth.claims = {**SignsIn.claims, "email_verified": "true"}
        assert role(cp) == "customer" and "owner" not in store.data
        assert store.data.get("customer_seen")  # a customer signed in: the fallback is closed
        auth.claims = SignsIn.claims
        assert role(cp) == "customer" and "owner" not in store.data


def test_the_named_first_admin_claims_an_empty_console(store, settings):
    auth = signs_in(first_admin=True, first_admin_id="First@Example.com")
    with TestClient(build_app(store, auth, settings)) as cp:
        assert role(cp) == "admin"
        assert store.data["owner"] == {"iss": "https://idp.test", "sub": "s-first", "email": "first@example.com",
                                       "since": store.data["owner"]["since"]}
        auth.claims = {**SignsIn.claims, "sub": "s-mallory", "email": "mallory@example.com"}
        assert role(cp) == "customer"


def test_the_first_admin_may_be_named_by_subject(store, settings):
    auth = signs_in(first_admin=True, first_admin_id="s-first")
    auth.claims = {"iss": "https://idp.test", "sub": "s-first"}
    with TestClient(build_app(store, auth, settings)) as cp:
        assert role(cp) == "admin" and store.data["owner"]["sub"] == "s-first"


def test_a_tenant_closes_the_first_admin_fallback(store, settings):
    store.data["tenants"]["t1"] = {"name": "t1", "gateway": "eu-1"}
    auth = signs_in(first_admin=True, first_admin_id="first@example.com")
    with TestClient(build_app(store, auth, settings)) as cp:
        assert role(cp) == "customer" and "owner" not in store.data


def test_a_group_admin_needs_no_fallback(store, settings):
    auth = signs_in()
    auth.claims = {**SignsIn.claims, "groups": ["cp-admin"], "email_verified": False}
    with TestClient(build_app(store, auth, settings)) as cp:
        assert role(cp) == "admin"


def test_an_owner_kept_by_email_is_upgraded_on_a_verified_sign_in(store, settings):
    store.data["owner"] = "admin@example.com"
    auth = signs_in()  # CP_FIRST_ADMIN may already be off: the existing owner is never locked out
    with TestClient(build_app(store, auth, settings)) as cp:
        auth.claims = {"iss": "https://idp.test", "sub": "s-mallory", "email": "admin@example.com"}
        assert role(cp) == "customer" and store.data["owner"] == "admin@example.com"  # unverified: no upgrade
        auth.claims = {"iss": "https://idp.test", "sub": "s-admin", "email": "Admin@example.com",
                       "email_verified": True}
        assert role(cp) == "admin"
        assert store.data["owner"]["sub"] == "s-admin" and store.data["owner"]["iss"] == "https://idp.test"
        auth.claims = {"iss": "https://idp.test", "sub": "s-mallory", "email": "admin@example.com",
                       "email_verified": True}
        assert role(cp) == "customer"  # after the upgrade the email alone no longer counts
        assert any(a["action"] == "owner.upgrade" for a in store.data["audit"])


def test_an_owner_kept_by_email_is_upgraded_when_the_identity_provider_has_that_email(store, settings, idp):
    store.data["owner"] = "admin@example.com"
    idp.users = [{"id": "s-admin", "attributes": {"email": "admin@example.com"}}]
    auth = signs_in()
    auth.claims = {"iss": "https://idp.test", "sub": "s-admin"}  # no email claim at all
    with with_idp(store, settings, idp, auth) as cp:
        assert role(cp) == "admin" and store.data["owner"]["sub"] == "s-admin"
    store.data["owner"] = "admin@example.com"
    auth.claims = {"iss": "https://idp.test", "sub": "s-mallory"}
    with with_idp(store, settings, idp, auth) as cp:
        assert role(cp) == "customer" and store.data["owner"] == "admin@example.com"


def test_auth_off_binds_only_to_loopback():
    from cp.app import check_bind

    off = Auth("s" * 40, enabled=False)
    for host in ("127.0.0.1", "::1", "localhost", "127.0.0.2"):
        check_bind(off, host)
    for host in ("0.0.0.0", "10.0.0.1", "::", "cp.example.com"):
        with pytest.raises(SystemExit):
            check_bind(off, host)
    check_bind(Auth("s" * 40, "https://idp.test", "cp", "x"), "0.0.0.0")
    check_bind(off, "0.0.0.0", allow_open=True)


def test_the_users_token_names_its_resource_server_when_set():
    seen = []

    def answer(request):
        seen.append(request.content.decode())
        return httpx.Response(200, json={"access_token": "t", "expires_in": 300})

    from cp.idp import IdentityProvider

    client = httpx.Client(transport=httpx.MockTransport(answer))
    assert IdentityProvider("https://i.test", "id", "s", client, "https://r.test/mcp").token() == "t"
    assert "resource=https%3A%2F%2Fr.test%2Fmcp" in seen[0]
    IdentityProvider("https://i.test", "id", "s", client).token()
    assert "resource=" not in seen[1]


@pytest.mark.skipif(not os.environ.get("CP_TEST_DSN"), reason="set CP_TEST_DSN to a PostgreSQL database")
def test_the_lower_case_table_of_an_older_release_is_kept_under_upper_case_names():
    import psycopg

    from cp.store import open_store

    dsn = os.environ["CP_TEST_DSN"]
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute('DROP TABLE IF EXISTS "CP_STATE"')
        conn.execute("DROP TABLE IF EXISTS cp_state")
        conn.execute(
            "CREATE TABLE cp_state (id INT PRIMARY KEY, doc JSONB NOT NULL, "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now())"
        )
        conn.execute("""INSERT INTO cp_state (id, doc) VALUES (1, '{"tenants": {"acme": {}}}')""")
    kept = open_store(dsn, Path("unused"))
    assert "acme" in kept.data["tenants"]
    with psycopg.connect(dsn) as conn:
        tables = "SELECT count(*) FROM information_schema.tables WHERE table_name = 'cp_state'"
        assert conn.execute(tables).fetchone()[0] == 0
        found = "SELECT column_name FROM information_schema.columns WHERE table_name = 'CP_STATE'"
        assert {r[0] for r in conn.execute(found)} == {"ID", "DOC", "UPDATED_AT"}


def test_the_pkce_verifier_is_long_enough_and_matches_its_challenge():
    import base64
    import hashlib
    from urllib.parse import parse_qs, urlsplit

    auth = Auth("s" * 40, "https://idp.test", "cp", "x", base_url="https://c.test")
    auth._meta = {"authorization_endpoint": "https://idp.test/authorize"}
    url, flow = auth.start()
    verifier = jwt.decode(flow, "s" * 40, algorithms=["HS256"])["verifier"]
    assert 43 <= len(verifier) <= 128
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    assert parse_qs(urlsplit(url).query)["code_challenge"] == [challenge]


def test_a_seeded_gateway_is_registered_once_and_joins_by_itself(fake, store, settings):
    settings.secret_key = Fernet.generate_key().decode()
    settings.gateway_seed = {"id": "eu-1", "name": "EU", "url": "http://gateway.test", "secret": SECRET, "region": "eu"}
    with TestClient(build_app(store, settings=settings)):
        record = dict(store.data["gateways"]["eu-1"])
    assert record["name"] == "EU" and record["secret"] != SECRET
    assert record["connect"]["console_url"].startswith("https://")
    with TestClient(build_app(store, settings=settings)):
        assert store.data["gateways"]["eu-1"] == record and len(store.data["gateways"]) == 1
    assert fake.connected is False
    poller.poll_once(store, reach(settings))
    assert fake.connected is True and store.data["health"]["eu-1"]["connected"] is True


def test_the_seed_comes_from_the_environment_and_needs_its_id_url_and_secret():
    from cp.app import seed_from_env

    full = {"CP_GATEWAY_ID": "eu-1", "CP_GATEWAY_URL": "http://gw:8080", "CP_GATEWAY_SECRET": "s" * 32}
    want = {"id": "eu-1", "name": "eu-1", "url": "http://gw:8080", "secret": "s" * 32, "region": ""}
    assert seed_from_env(full.get) == want
    assert seed_from_env({k: v for k, v in full.items() if k != "CP_GATEWAY_SECRET"}.get) is None


def test_skills_dropped_for_a_gateway_without_it(registered, fake, store, settings):
    fake.adapter = 3
    poller.poll_once(store, reach(settings))
    tenant(registered, "acme", "pro")
    plan = fake.orgs["acme"]["plan"]
    assert "skills" not in plan["features"] and "skills" not in plan["limits"] and "skill_bytes" not in plan["limits"]
    assert "intelligence_features" not in plan["features"]  # none of its keys are the gateway's


def test_skills_pushed_when_the_gateway_has_it(registered, fake, store, settings):
    fake.adapter, fake.skills = 3, True
    poller.poll_once(store, reach(settings))
    tenant(registered, "acme", "pro")
    tenant(registered, "basic-co", "free")
    plan = fake.orgs["acme"]["plan"]
    assert plan["features"]["skills"] is True and plan["limits"]["skills"] == 500
    assert plan["limits"]["skill_bytes"] == 2_000_000_000
    assert plan["features"]["intelligence_features"] == dict.fromkeys(
        ("skill_review", "skill_recommendation", "skill_quality", "skill_describe"), True)
    free = fake.orgs["basic-co"]["plan"]
    assert free["features"]["skills"] is False and free["limits"]["skills"] == 0
    assert registered.get("/api/orgs/eu-1:acme").json()["plan"]["limits"]["skills"] == 500
