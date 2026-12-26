# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import copy

from fastapi.testclient import TestClient

from cp import messages
from cp.app import build_app
from cp.catalog import ADAPTER1_LIMITS, FIELDS, INTELLIGENCE_FEATURES, LIMITS, PLANS
from cp.store import Store
from tests.conftest import CONSOLE, add_tenant


def tenant(cp, tid="acme", plan="basic"):
    return add_tenant(cp, tid, plan_id=plan)


def test_the_plans_carry_what_customers_compare():
    assert [PLANS[p]["order"] for p in ("free", "basic", "pro")] == [0, 1, 2]
    assert PLANS["pro"]["description"] == "For teams in production." and len(PLANS["pro"]["highlights"]) <= 6
    assert all(p["enabled"] and p["public"] and p["currency"] == "usd" for p in PLANS.values())


def test_a_disabled_plan_keeps_its_organizations_and_pushes_still_name_it(registered, fake):
    tenant(registered)
    basic = registered.get("/api/catalog").json()["plans"]["basic"]
    assert registered.put("/api/plans/basic", json={**basic, "enabled": False, "public": False}).status_code == 200
    plans = registered.get("/api/catalog").json()["plans"]
    assert plans["basic"]["enabled"] is False
    assert registered.get("/api/orgs/eu-1:acme").json()["plan_id"] == "basic"
    assert fake.puts[-1][1]["plan"]["id"] == "basic"


def test_a_used_plan_cannot_be_deleted_and_free_never(registered):
    tenant(registered)
    assert registered.delete("/api/plans/basic").status_code == 409
    assert registered.delete("/api/plans/free").status_code == 409
    assert registered.delete("/api/plans/pro").json() == {"deleted": True}
    assert "pro" not in registered.get("/api/catalog").json()["plans"]


def test_a_new_plan_is_created_and_pushed(registered, fake):
    team = {**PLANS["basic"], "id": "team", "name": "Team", "price": 99, "order": 3, "description": "For teams.",
            "highlights": ["10 spaces"]}
    team["features"] = {**team["features"], "intelligence_features": {"rerank": True}}
    assert registered.post("/api/plans", json=team).status_code == 201
    assert registered.post("/api/plans", json=team).status_code == 409
    tenant(registered, "globex", "team")
    assert fake.orgs["globex"]["plan"]["id"] == "team"
    assert "intelligence_features" not in fake.orgs["globex"]["plan"]["features"]  # adapter 1 gets none
    bad = {**team, "id": "odd", "features": {**team["features"], "intelligence_features": {"telepathy": True}}}
    assert registered.post("/api/plans", json=bad).status_code == 400
    assert registered.post("/api/plans", json={**team, "id": "Not A Handle"}).status_code == 422


def test_a_plan_change_tells_billing(registered):
    seen = []
    registered.app.state.plan_changed = seen.append
    basic = registered.get("/api/catalog").json()["plans"]["basic"]
    registered.put("/api/plans/basic", json=basic)
    assert seen == ["basic"]


def test_an_older_state_gains_the_new_plan_fields_and_keeps_its_edits(tmp_path, settings):
    old = Store(tmp_path / "cp.json")
    old.data["plans"] = {pid: {k: v for k, v in p.items() if k not in ("enabled", "order", "description")}
                         for pid, p in PLANS.items()}
    old.data["plans"]["basic"]["price"] = 59
    old.data["catalog"] = {"plans": ["free", "basic", "pro"], "limits": list(PLANS["pro"]["limits"])}
    old.save()
    with TestClient(build_app(Store(tmp_path / "cp.json"), settings=settings), headers=CONSOLE) as cp:
        plans = cp.get("/api/catalog").json()["plans"]
        assert plans["basic"]["price"] == 59 and plans["basic"]["enabled"] is True and plans["basic"]["order"] == 1
        assert plans["pro"]["description"] == "For teams in production."


def test_the_free_plan_is_shown_as_basic(registered):
    plans = registered.get("/api/catalog").json()["plans"]
    assert [plans[p]["name"] for p in ("free", "basic", "pro")] == ["Basic", "Standard", "Ultimate"]
    assert registered.get("/api/intelligence").json()["plans"]["free"]["name"] == "Basic"


def test_old_default_names_are_renamed_once_and_custom_names_stay(tmp_path, settings):
    old = Store(tmp_path / "cp.json")
    names = {"free": "Free", "basic": "Team", "pro": "Pro"}
    old.data["plans"] = {pid: {**p, "name": names[pid]} for pid, p in PLANS.items()}
    old.data["catalog"] = {"plans": ["free", "basic", "pro"], "limits": list(PLANS["pro"]["limits"])}
    old.save()
    with TestClient(build_app(Store(tmp_path / "cp.json"), settings=settings), headers=CONSOLE) as cp:
        plans = cp.get("/api/catalog").json()["plans"]
        assert [plans[p]["name"] for p in ("free", "basic", "pro")] == ["Basic", "Team", "Ultimate"]
        cp.put("/api/plans/pro", json={**plans["pro"], "name": "Pro"})
    with TestClient(build_app(Store(tmp_path / "cp.json"), settings=settings), headers=CONSOLE) as cp:
        assert cp.get("/api/catalog").json()["plans"]["pro"]["name"] == "Pro"  # chosen after the rename: kept


def test_a_subscribed_plan_follows_its_subscription_unless_forced(registered):
    tenant(registered)
    registered.app.state.subscribed = lambda key: key == "eu-1:acme"
    refused = registered.patch("/api/orgs/eu-1:acme", json={"plan_id": "pro"})
    assert refused.status_code == 409
    assert refused.json()["detail"] == messages.text("org_plan_subscribed")
    assert registered.patch("/api/orgs/eu-1:acme", json={"plan_id": "pro", "force": True}).json()["plan_id"] == "pro"
    assert registered.patch("/api/orgs/eu-1:acme", json={"status": "active"}).status_code == 200


def test_an_older_state_gains_the_skills_feature_and_keeps_its_edits(tmp_path, settings):
    old = Store(tmp_path / "cp.json")
    old.data["plans"] = {pid: {**p, "features": {k: v for k, v in p["features"].items()
                                                 if k not in ("skills", "intelligence_features")},
                               "limits": {k: v for k, v in p["limits"].items() if not k.startswith("skill")}}
                         for pid, p in PLANS.items()}
    old.data["plans"]["basic"]["name"] = "Team"
    old.data["plans"]["basic"]["limits"]["spaces"] = 7
    old.data["plans"]["pro"]["features"]["memory"] = False
    old.data["catalog"] = {"plans": ["free", "basic", "pro"], "limits": list(ADAPTER1_LIMITS), "renamed": True}
    old.data["orgs"]["eu-1:acme"] = {"org_id": "acme", "gateway": "eu-1", "plan_id": "basic", "synced": True,
                                      "status": "active", "limits": {}}
    old.save()
    with TestClient(build_app(Store(tmp_path / "cp.json"), settings=settings), headers=CONSOLE) as cp:
        plans = cp.get("/api/catalog").json()["plans"]
        assert [plans[p]["features"]["skills"] for p in ("free", "basic", "pro")] == [False, True, True]
        assert [plans[p]["limits"]["skills"] for p in ("free", "basic", "pro")] == [0, 50, 500]
        assert plans["pro"]["limits"]["skill_bytes"] == 2_000_000_000
        assert plans["basic"]["name"] == "Team" and plans["basic"]["limits"]["spaces"] == 7
        assert plans["pro"]["features"]["memory"] is False
        assert plans["pro"]["features"]["intelligence_features"] == dict.fromkeys(
            ("skill_review", "skill_recommendation", "skill_quality", "skill_describe", "playground_insights"), True)
        assert plans["basic"]["features"]["intelligence_features"]["skill_review"] is False
    again = Store(tmp_path / "cp.json")
    assert again.data["catalog"]["features_v"] == 3


def test_an_earlier_state_gains_playground_insights_on_every_plan_and_keeps_an_edit(tmp_path, settings):
    old = Store(tmp_path / "cp.json")
    old.data["plans"] = {pid: {**p, "features": {**p["features"], "intelligence_features": {
        k: v for k, v in p["features"]["intelligence_features"].items() if k != "playground_insights"}}}
        for pid, p in PLANS.items()}
    old.data["plans"]["pro"]["features"]["intelligence_features"]["skill_review"] = False
    old.data["plans"]["basic"]["features"]["intelligence_features"]["playground_insights"] = False
    old.data["catalog"] = {"plans": ["free", "basic", "pro"], "limits": list(LIMITS), "fields": list(FIELDS),
                           "renamed": True, "features_v": 2}
    old.data["orgs"]["eu-1:acme"] = {"org_id": "acme", "gateway": "eu-1", "plan_id": "basic", "synced": True,
                                      "status": "active", "limits": {}}
    old.save()
    with TestClient(build_app(Store(tmp_path / "cp.json"), settings=settings), headers=CONSOLE) as cp:
        plans = cp.get("/api/catalog").json()["plans"]
        assert plans["free"]["features"]["intelligence_features"]["playground_insights"] is True
        assert plans["pro"]["features"]["intelligence_features"]["playground_insights"] is True
        assert plans["basic"]["features"]["intelligence_features"]["playground_insights"] is False  # an operator's edit
        assert plans["pro"]["features"]["intelligence_features"]["skill_review"] is False  # so is this one
    again = Store(tmp_path / "cp.json")
    assert again.data["catalog"]["features_v"] == 3


def test_playground_insights_is_on_in_every_catalog_plan_even_without_intelligence():
    assert all(p["features"]["intelligence_features"]["playground_insights"] is True for p in PLANS.values())
    assert PLANS["free"]["features"]["intelligence"] is False
    assert INTELLIGENCE_FEATURES["playground_insights"] == "Playground insights"


def test_a_stored_plan_with_the_larger_models_moves_to_the_smallest_once_and_an_edit_stays(tmp_path, settings):
    old = Store(tmp_path / "cp.json")
    old.data["plans"] = copy.deepcopy(PLANS)
    old.data["plans"]["pro"]["models"] = {"embedder": "Xenova/bge-base-en-v1.5",
                                          "reranker": "Xenova/ms-marco-MiniLM-L-12-v2"}
    old.data["plans"]["basic"]["models"] = {"embedder": "Xenova/bge-large-en-v1.5",
                                            "reranker": "Xenova/ms-marco-MiniLM-L-6-v2"}
    old.data["catalog"] = {"plans": ["free", "basic", "pro"], "limits": list(LIMITS), "fields": list(FIELDS),
                           "renamed": True, "features_v": 3}
    old.data["orgs"]["eu-1:acme"] = {"org_id": "acme", "gateway": "eu-1", "plan_id": "pro", "synced": True,
                                      "status": "active", "limits": {}}
    old.save()
    with TestClient(build_app(Store(tmp_path / "cp.json"), settings=settings), headers=CONSOLE) as cp:
        plans = cp.get("/api/catalog").json()["plans"]
        assert plans["pro"]["models"] == PLANS["pro"]["models"]
        assert plans["basic"]["models"]["embedder"] == "Xenova/bge-large-en-v1.5"  # an operator's choice
    again = Store(tmp_path / "cp.json")
    assert again.data["catalog"]["models_v"] == 1 and again.data["orgs"]["eu-1:acme"]["synced"] is False
