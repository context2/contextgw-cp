# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import re

import pytest
from fastapi.routing import APIRoute

from cp import access, messages
from cp.auth import Auth, person
from tests.portal_fakes import World


@pytest.fixture
def world(store):
    return World(store)


def api_routes(app):
    return [(m, r.path) for r in app.routes if isinstance(r, APIRoute) and r.path.startswith("/api/")
            for m in sorted(r.methods)]


def concrete(path: str) -> str:
    return re.sub(r"\{[a-z_]+(:path)?\}", "x", path)


def test_every_api_route_is_classified(world):
    unclassified = [f"{m} {p}" for m, p in api_routes(world.app) if access.classify(concrete(p)) is None]
    assert unclassified == [], "add these routes to cp/access.py"


def test_a_customer_gets_403_on_every_operator_route(world):
    customer = world.client("customer")
    operator = [(m, p) for m, p in api_routes(world.app) if access.classify(concrete(p)) == "operator"]
    assert len(operator) > 30
    for method, path in operator:
        reply = customer.request(method, concrete(path), json={})
        assert reply.status_code == 403 and reply.json()["detail"] == messages.text("operators_only"), (method, path)


def test_viewers_read_admins_change_and_operators_stay_out_of_the_account_pages(world):
    viewer, admin = world.client("viewer"), world.client("admin")
    assert viewer.get("/api/overview").status_code == 200
    assert viewer.post("/api/gateways", json={}).status_code == 403
    assert admin.post("/api/gateways", json={}).status_code == 422  # through to the route
    for c in (viewer, admin):
        reply = c.get("/api/account")
        assert reply.status_code == 403 and reply.json()["detail"] == messages.text("customers_only")
    assert world.client("customer").get("/api/account").status_code == 200


def test_a_change_without_the_console_header_is_refused(world):
    bare = world.client("admin", header=False)
    reply = bare.post("/api/gateways", json={})
    assert reply.status_code == 403 and reply.json()["code"] == "console_only"
    assert world.client("customer", header=False).post("/api/account/portal", json={}).status_code == 403
    assert bare.get("/api/overview").status_code == 200


def test_an_unlisted_api_path_is_closed_to_everyone(world):
    refused = access.decide({"role": "admin"}, "GET", "/api/secret-thing", {})
    assert refused == "address_closed" and messages.ENTRIES[refused].status == 403
    assert access.decide({"role": "customer"}, "GET", "/api/accounting", {}) == "address_closed"
    assert access.decide({"role": "customer"}, "GET", "/", {}) is None
    assert access.decide({"role": "customer"}, "GET", "/api/me", {}) is None


def test_the_webhook_and_signup_are_public(world):
    anonymous = world.client("admin")
    anonymous.cookies.clear()
    assert anonymous.post("/api/public/stripe/webhook", content=b"{}").status_code == 400
    assert anonymous.get("/api/account").status_code == 401


def test_someone_in_no_group_signs_in_as_a_customer(monkeypatch):
    auth = Auth("s" * 40, "https://idp.test", "cp", "x")
    assert auth.role_of({"groups": ["staff"]}) is None
    claims = {"sub": "ada-sub", "iss": "https://idp.test", "email": "ada@example.com", "given_name": "Ada",
              "family_name": "Lovelace"}
    assert person(claims) == {"uid": "ada-sub", "iss": "https://idp.test", "email": "ada@example.com",
                              "name": "Ada Lovelace"}
    monkeypatch.setenv("CP_PORTAL", "off")
    for name in ("CP_OIDC_ISSUER", "CP_OIDC_CLIENT_ID", "CP_OIDC_CLIENT_SECRET"):
        monkeypatch.setenv(name, "x")
    monkeypatch.setenv("CP_SESSION_SECRET", "s" * 40)
    assert Auth.from_env().portal is False


def test_me_shows_a_customer_who_they_are(world):
    me = world.client("customer").get("/api/me").json()
    assert (me["role"], me["email"], me["name"]) == ("customer", "ada@example.com", "Ada Lovelace")
