# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import time

import pytest
from fastapi.testclient import TestClient

from cp import poller
from cp.app import build_app
from cp.auth import COOKIE, Auth
from tests.conftest import reach


@pytest.fixture
def three(registered, fake, store, settings):
    """A control plane whose gateway is at adapter 3, with one tenant on Ultimate and a Basic child."""
    fake.adapter = 3
    make = reach(settings)
    poller.poll_once(store, make)
    registered.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1", "plan_id": "pro"})
    registered.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme EU", "tenant": "acme"})
    return registered


def test_usage_rows_aggregate_by_org_and_day(three, store):
    today = time.strftime("%Y-%m-%d")
    store.data["usage"][f"eu-1|acme|{today}"] = {"gateway": "eu-1", "org": "acme", "day": today, "counts": {
        "intelligence_calls": 12, "intelligence_tokens": 500_000, "context_tokens": 9}}
    store.data["usage"]["eu-1|acme|2000-01-01"] = {"gateway": "eu-1", "org": "acme", "day": "2000-01-01",
                                                  "counts": {"intelligence_tokens": 1}}
    out = three.get("/api/intelligence").json()
    assert out["usage"] == [{"org_key": "eu-1:acme", "org_name": "Acme", "tenant": "acme", "plan_id": "pro",
                             "day": today, "intelligence_calls": 12, "intelligence_tokens": 500_000,
                             "context_tokens": 9, "cost_usd": 1.0}]
    assert out["gateways"]["eu-1"]["provider"]["type"] == "typesafe" and out["labels"]["rerank"] == "Rerank"


def test_a_feature_switch_reaches_the_gateway(three, fake, store):
    reply = three.put("/api/intelligence/eu-1/features", json={"features": {"rerank": True}})
    assert reply.status_code == 200 and fake.intelligence_puts == [("features", {"features": {"rerank": True}})]
    assert store.data["audit"][0]["action"] == "intelligence.features"
    assert three.put("/api/intelligence/eu-1/policies", json={"policies": {"route": {"threshold": 0.8}}}).json()[
        "version"] == "v2"


def test_an_override_is_merged_into_the_push(three, fake):
    three.patch("/api/orgs/eu-1:acme-eu", json={"features": {"intelligence": True,
                                                             "intelligence_features": {"rerank": True}}})
    features = fake.orgs["acme-eu"]["plan"]["features"]
    assert features["intelligence"] is True and features["intelligence_features"] == {"rerank": True}
    assert three.get("/api/intelligence").json()["overrides"][0]["key"] == "eu-1:acme-eu"
    three.patch("/api/orgs/eu-1:acme-eu", json={"features": {"reset": True}})
    assert fake.orgs["acme-eu"]["plan"]["features"]["intelligence"] is False
    assert three.patch("/api/orgs/eu-1:acme-eu", json={"features": {"intelligence_features": {"x": True}}}) \
        .status_code == 400


def test_an_older_gateway_says_it_is_not_available(registered):
    out = registered.get("/api/intelligence").json()
    assert out["gateways"]["eu-1"] == {"available": False, "error": None}
    assert registered.put("/api/intelligence/eu-1/features", json={"features": {"rerank": True}}).status_code == 409


def test_a_customer_cannot_read_intelligence(three, store, settings):
    auth = Auth(secret="s" * 40, issuer="https://idp.test", client_id="cp", client_secret="x", base_url="https://c.test")
    with TestClient(build_app(store, auth, settings)) as cp:
        cp.cookies.set(COOKIE, auth.issue("ada@example.com", "customer"))
        assert cp.get("/api/intelligence").status_code == 403


def test_skill_features_only_on_ultimate(three, fake, store, settings):
    fake.skills = True
    poller.poll_once(store, reach(settings))
    plans = three.get("/api/intelligence").json()["plans"]
    skill = ("skill_review", "skill_recommendation", "skill_quality", "skill_describe")
    assert all(plans["pro"]["intelligence_features"][k] is True for k in skill)
    assert all(plans[p]["intelligence_features"][k] is False for p in ("free", "basic") for k in skill)
    assert not plans["basic"]["intelligence"] and plans["pro"]["intelligence"]
    labels = three.get("/api/intelligence").json()["labels"]
    assert labels["skill_review"] == "Skill security review" and labels["skill_describe"] == "Description helper"
    three.patch("/api/orgs/eu-1:acme-eu", json={"features": {"intelligence_features": {"skill_review": False}}})
    assert fake.orgs["acme-eu"]["plan"]["features"]["intelligence_features"]["skill_review"] is False


def test_playground_insights_is_on_for_every_plan_in_the_features_matrix(three, fake, store, settings):
    fake.playground = True
    poller.poll_once(store, reach(settings))
    out = three.get("/api/intelligence").json()
    assert out["labels"]["playground_insights"] == "Playground insights"
    on = [out["plans"][p]["intelligence_features"]["playground_insights"] for p in ("free", "basic", "pro")]
    assert on == [True] * 3
    assert not out["plans"]["free"]["intelligence"]  # on without the plan having intelligence


def test_the_insights_switch_reaches_a_gateway_that_knows_it_and_spares_one_that_does_not(registered, fake, store,
                                                                                       settings):
    fake.adapter, fake.playground = 3, True
    poller.poll_once(store, reach(settings))
    registered.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1", "plan_id": "free"})
    assert fake.orgs["acme"]["plan"]["features"]["intelligence_features"] == {"playground_insights": True}
    fake.playground = False
    poller.poll_once(store, reach(settings))
    registered.post("/api/tenants", json={"tenant_id": "globex", "name": "Globex", "gateway": "eu-1",
                                          "plan_id": "free"})
    assert "intelligence_features" not in fake.orgs["globex"]["plan"]["features"]  # an older gateway refuses it
