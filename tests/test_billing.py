# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import pytest

from cp import messages
from cp.stripe import form, mode_of
from tests.fake_stripe import SIGNING
from tests.portal_fakes import World


@pytest.fixture
def world(store):
    return World(store)


def test_sync_makes_one_product_and_price_per_paid_plan(world):
    admin = world.client("admin")
    out = admin.post("/api/billing/stripe/sync").json()
    assert sorted(out["plans"]) == ["basic", "pro"] and out["mode"] == "test"
    assert len(world.stripe.products) == 2 and len(world.stripe.prices) == 2
    pro = next(p for p in world.stripe.prices.values() if p["metadata"]["plan"] == "pro")
    assert pro["unit_amount"] == 39900 and pro["lookup_key"] == "cx-control.test-pro-39900-usd-month"
    product = world.stripe.products[pro["product"]]
    assert product["metadata"] == {"cp": "control.test", "plan": "pro"}
    assert product["name"] == "Context Gateway Ultimate"
    assert out["portal_config"].startswith("bpc_")
    assert "sk_test" not in str(out) and "whsec" not in str(out)


def test_a_second_sync_posts_nothing(world):
    admin = world.client("admin")
    admin.post("/api/billing/stripe/sync")
    before = len(world.stripe.posts())
    admin.post("/api/billing/stripe/sync")
    assert len(world.stripe.posts()) == before


def test_a_price_change_makes_a_new_price_and_keeps_the_old(world):
    admin = world.client("admin")
    admin.post("/api/billing/stripe/sync")
    old = world.store.data["stripe"]["test"]["plans"]["pro"]["price"]
    world.store.data["plans"]["pro"]["price"] = 499
    admin.post("/api/billing/stripe/sync")
    new = world.store.data["stripe"]["test"]["plans"]["pro"]["price"]
    assert new != old and world.stripe.prices[old]["active"] and world.stripe.prices[new]["unit_amount"] == 49900
    assert world.store.data["stripe"]["test"]["prices"][old] == "pro"  # its subscribers still map to Ultimate


def test_a_renamed_plan_renames_its_product(world):
    admin = world.client("admin")
    admin.post("/api/billing/stripe/sync")
    product = world.store.data["stripe"]["test"]["plans"]["pro"]["product"]
    world.store.data["plans"]["pro"]["name"] = "Enterprise"
    admin.post("/api/billing/stripe/sync")
    assert world.stripe.products[product]["name"] == "Context Gateway Enterprise" and len(world.stripe.products) == 2


def test_a_disabled_plan_stays_in_stripe_but_leaves_the_portal(world):
    admin = world.client("admin")
    admin.post("/api/billing/stripe/sync")
    world.store.data["plans"]["basic"]["enabled"] = False
    admin.post("/api/billing/stripe/sync")
    config = list(world.stripe.configs.values())[-1]
    offered = {v for k, v in config.items() if k.startswith("features[subscription_update][products]")
               and k.endswith("[product]")}
    basic = world.store.data["stripe"]["test"]["plans"]["basic"]["product"]
    assert basic in world.stripe.products and basic not in offered and len(offered) == 1


def test_the_webhook_registers_itself_once_with_a_sealed_secret(world):
    world.client("admin").post("/api/billing/stripe/sync")
    held = world.store.data["stripe"]["test"]["webhook"]
    assert held["url"] == "https://control.test/api/public/stripe/webhook" and SIGNING not in str(world.store.data)
    assert world.client("viewer").get("/api/billing/stripe").json()["webhook"]["ok"] is True
    world.client("admin").post("/api/billing/stripe/sync")
    assert len(world.stripe.endpoints) == 1 and len(world.stripe.posts("/webhook_endpoints")) == 1


def test_a_lost_signing_secret_heals_by_making_the_endpoint_anew(world):
    world.client("admin").post("/api/billing/stripe/sync")
    world.store.data["stripe"]["test"]["webhook"]["secret"] = "not-a-token"
    world.client("admin").post("/api/billing/stripe/sync")
    assert len(world.stripe.endpoints) == 1 and [c[0] for c in world.stripe.posts("/webhook_endpoints")] \
        == ["POST", "DELETE", "POST"]


def test_an_env_secret_registers_nothing(world, monkeypatch):
    monkeypatch.setenv("CP_STRIPE_WEBHOOK_SECRET", "whsec_env")
    out = world.client("admin").post("/api/billing/stripe/sync").json()
    assert world.stripe.endpoints == {} and out["webhook"]["source"] == "env"


def test_checkout_needs_a_synced_price(world):
    reply = world.client().post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "pro"})
    assert reply.status_code == 409 and reply.json()["detail"] == messages.text("plan_not_ready")


def test_usage_lands_on_the_next_invoice_once(world):
    admin, ada = world.client("admin"), world.client()
    admin.post("/api/billing/stripe/sync")
    ada.post("/api/account/orgs/main:a-dev/checkout", json={"plan_id": "pro"})
    session = next(iter(world.stripe.sessions))
    world.stripe.pay(session)
    ada.get(f"/api/account/checkout/{session}", params={"org": "main:a-dev"})
    world.store.data["usage"]["main|a-dev|2026-11-02"] = {"gateway": "main", "org": "a-dev", "day": "2026-11-02",
                                                          "counts": {"searches": 5000}}
    made = admin.post("/api/billing/orgs/main:a-dev/overage", json={"month": "2026-11"})
    assert made.status_code == 201 and made.json()["amount"] == 100
    assert world.stripe.items[0]["subscription"].startswith("sub_")
    assert admin.post("/api/billing/orgs/main:a-dev/overage", json={"month": "2026-11"}).status_code == 409
    assert world.app.state.subscribed("main:a-dev") is True and world.app.state.subscribed("main:a-x") is False


def test_billing_status_without_a_key(store):
    world = World(store, stripe=False)
    assert world.client("viewer").get("/api/billing/stripe").json()["configured"] is False
    assert world.client().get("/api/account").json()["billing"]["enabled"] is False


def test_the_form_encoding_and_the_mode():
    assert form({"a": {"b": [{"c": 1}], "d": True}, "e": ["x"]}) == [("a[b][0][c]", "1"), ("a[d]", "true"),
                                                                    ("e[0]", "x")]
    assert (mode_of("sk_live_1"), mode_of("rk_live_1"), mode_of("sk_test_1")) == ("live", "live", "test")
