# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import time

import pytest
from fastapi.testclient import TestClient

from cp import poller
from cp.app import build_app
from cp.gateway import Gateway
from cp.mailer import Mailer, MailSettings
from cp.store import Store
from tests.conftest import CONSOLE, ISSUER, SECRET
from tests.test_mail import Recorder

GATEWAY = {"gateway_id": "eu-1", "name": "F", "url": "http://gateway.test", "secret": SECRET}
TOP = "u-3f9a1c2b7d4e"


def row(children=("ada-research",), email="ada@example.com"):
    orgs = [{"org_id": TOP, "parent": None, "name": "Ada's workspace", "status": "active"}]
    orgs += [{"org_id": c, "parent": TOP, "name": c.title(), "status": "active"} for c in children]
    owner = {"user_id": "u_9c", "iss": "https://thunder.test", "sub": "e1b6", "email": email, "name": "Ada Lovelace"}
    return {"org_id": TOP, "name": "Ada's workspace", "status": "active", "managed": False,
            "created_at": "2026-12-23T10:00:00+00:00", "owner": owner, "orgs": orgs, "members": [], "invites": []}


@pytest.fixture
def recorder():
    return Recorder()


@pytest.fixture
def app(store, settings, fake, recorder):
    fake.adapter = 2
    mailer = Mailer(MailSettings(), transport=recorder, store=store)
    built = build_app(store, settings=settings, mailer=mailer)
    built.state.mailer = mailer
    with TestClient(built, headers=CONSOLE) as c:
        assert c.post("/api/gateways", json=GATEWAY).status_code == 201
        assert c.post("/api/gateways/eu-1/connect").status_code == 200
        c.app = built
        yield c


def poll(store, settings, app):
    make = lambda gid: Gateway("http://gateway.test", SECRET, ISSUER, settings.gateway_client)  # noqa: E731
    poller.poll_once(store, make, adopt=app.app.state.adopt)


def test_a_tenant_made_at_sign_in_is_adopted_with_its_children_and_only_plan_and_status_go(
        app, fake, store, settings, recorder):
    fake.tenants = [row()]
    poll(store, settings, app)
    tenants = app.get("/api/tenants").json()["tenants"]
    assert [(t["tenant_id"], t["origin"], t["plans"], t["email"], t["orgs"], t["orgs_cap"]) for t in tenants] \
        == [(TOP, "gateway", "Basic 2", "ada@example.com", 2, 3)]
    assert not {"plan", "plan_id", "plan_name"} & set(tenants[0])  # only organizations have plans
    assert {o for o, _ in fake.puts} == {TOP, "ada-research"}
    assert all(set(body) == {"status", "plan"} for _, body in fake.puts)
    assert fake.orgs[TOP]["plan"]["id"] == "free" and fake.orgs[TOP]["plan"]["limits"]["orgs"] == 3
    assert fake.orgs[TOP]["plan"]["name"] == "Basic"
    child = app.get("/api/orgs/eu-1:ada-research").json()
    assert child["plan_id"] == "free" and child["parent"] == TOP and child["origin"] == "gateway"
    app.app.state.mailer.drain()
    assert [str(m["Subject"]) for m in recorder.messages] == ["Your Context Gateway account is ready"]
    assert "Ada" in recorder.html()
    assert [a["action"] for a in store.data["audit"]].count("tenant.adopt") == 1


def test_adopting_again_changes_nothing_and_mails_once(app, fake, store, settings, recorder):
    fake.tenants = [row()]
    poll(store, settings, app)
    puts, state = len(fake.puts), store.data["tenants"][TOP].copy()
    poll(store, settings, app)
    poll(store, settings, app)
    app.app.state.mailer.drain()
    assert len(fake.puts) == puts and store.data["tenants"][TOP] == state
    assert len(recorder.messages) == 1 and len([k for k in store.data["orgs"] if k.startswith("eu-1:")]) == 2


def test_a_name_change_on_the_gateway_comes_through_and_a_removed_child_is_marked_deleted(app, fake, store, settings):
    fake.tenants = [row(children=("ada-research", "ada-ops"))]
    poll(store, settings, app)
    renamed = row(children=("ada-research",))
    renamed["name"] = renamed["orgs"][0]["name"] = "Ada Labs"
    fake.tenants = [renamed]
    poll(store, settings, app)
    assert app.get(f"/api/orgs/eu-1:{TOP}").json()["name"] == "Ada Labs"
    assert store.data["tenants"][TOP]["name"] == "Ada Labs"
    assert store.data["orgs"]["eu-1:ada-ops"]["status"] == "deleted"
    assert {o["org_id"] for o in app.get("/api/orgs").json()["orgs"]} == {TOP, "ada-research"}
    assert app.get("/api/tenants").json()["tenants"][0]["orgs"] == 2


def test_a_tenant_without_a_known_email_is_welcomed_when_it_is_known(app, fake, store, settings, recorder):
    fake.tenants = [row(email=None)]
    poll(store, settings, app)
    fake.tenants = [row()]
    poll(store, settings, app)
    poll(store, settings, app)
    app.app.state.mailer.drain()
    assert len(recorder.messages) == 1


def test_a_conflict_with_a_tenant_made_here_is_skipped_and_audited(app, fake, store, settings):
    store.data["tenants"][TOP] = {"name": "Mine", "gateway": "us-1"}
    fake.tenants = [row()]
    poll(store, settings, app)
    poll(store, settings, app)
    assert store.data["tenants"][TOP]["name"] == "Mine" and fake.puts == []
    assert [a["action"] for a in store.data["audit"]].count("tenant.conflict") == 1


def test_a_failing_tenant_list_keeps_the_gateway_up_and_the_usage(app, fake, store, settings):
    fake.tenants_fail = True
    fake.rows = [{"org": TOP, "day": time.strftime("%Y-%m-%d"), "counts": {"searches": 4}}]
    poll(store, settings, app)
    health = store.data["health"]["eu-1"]
    assert health["up"] is True and "tenants are broken" in health["adopt_error"]
    assert app.get("/api/usage").json()["usage"][0]["counts"]["searches"] == 4


def test_an_adopted_tenant_is_billed_with_its_children_and_a_free_one_is_zero(app, fake, store, settings):
    fake.tenants = [row()]
    poll(store, settings, app)
    month = time.strftime("%Y-%m")
    for org in (TOP, "ada-research"):
        store.data["usage"][f"eu-1|{org}|{month}-01"] = {"gateway": "eu-1", "org": org, "day": f"{month}-01",
                                                         "counts": {"searches": 1000}}
    billed = app.get("/api/billing").json()["invoices"]
    assert [(r["tenant_id"], r["org_key"], r["total"], r["usage"]["searches"], r["origin"], r["orgs"])
            for r in billed] \
        == [(TOP, f"eu-1:{TOP}", 0, 2000, "gateway", 2)]
    assert not {"plan", "plan_id", "base"} & set(billed[0])
    app.patch(f"/api/orgs/eu-1:{TOP}", json={"plan_id": "pro"})
    pro = app.get("/api/billing").json()["invoices"][0]
    assert pro["total"] == 399 + 0.4 and pro["email"] == "ada@example.com"
    over = app.get("/api/overview").json()
    assert over["mrr"] == 0 and over["tenants_unbilled"] == 1 and over["adopted"] == 1


def test_a_free_tenant_is_not_invoiced(store, fake, settings):
    settings.stripe_key = "sk_test_x"
    with TestClient(build_app(store, settings=settings)) as cp:
        cp.post("/api/gateways", json=GATEWAY)
        cp.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1", "plan_id": "free"})
        reply = cp.post("/api/orgs/eu-1:acme/invoice")
        assert reply.status_code == 400 and "free" in reply.json()["detail"]
        assert cp.post("/api/billing/acme/invoice").status_code == 404  # a tenant is not invoiced, its organization is


def test_an_organization_past_the_plan_limit_is_refused(app):
    app.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1", "plan_id": "free"})
    for n in (1, 2):
        assert app.post("/api/orgs", json={"org_id": f"acme-{n}", "name": "x", "tenant": "acme"}).status_code == 201
    third = app.post("/api/orgs", json={"org_id": "acme-3", "name": "x", "tenant": "acme"})
    assert third.status_code == 409 and third.json()["detail"] == "the Basic plan allows 3 organizations"
    listed = app.get("/api/tenants").json()["tenants"][0]
    assert (listed["orgs"], listed["orgs_cap"]) == (3, 3)


def test_a_plan_changes_on_an_organization_never_on_a_tenant(app):
    app.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1", "plan_id": "free"})
    refused = app.patch("/api/tenants/acme", json={"plan_id": "pro"})
    assert refused.status_code == 409 and "no plan" in refused.json()["detail"]
    assert app.get("/api/orgs/eu-1:acme").json()["plan_id"] == "free"
    assert app.patch("/api/orgs/eu-1:acme", json={"plan_id": "pro"}).json()["plan_id"] == "pro"
    assert app.get("/api/tenants").json()["tenants"][0]["plans"] == "Ultimate 1"


def test_a_signed_up_handle_cannot_be_taken_here(app):
    reply = app.post("/api/tenants", json={"tenant_id": TOP, "name": "x", "gateway": "eu-1"})
    assert reply.status_code == 400


def test_the_free_plan_and_the_org_limit_are_in_the_catalog_and_editable(cp):
    catalog = cp.get("/api/catalog").json()
    assert "orgs" in catalog["limits"] and list(catalog["plans"])[0] == "free"
    free = catalog["plans"]["free"]
    assert free["price"] == 0 and free["limits"]["orgs"] == 3 and free["limits"]["spaces"] == 1
    assert all(p["limits"]["orgs"] == 3 for p in catalog["plans"].values())
    basic = catalog["plans"]["basic"]
    basic["limits"]["orgs"] = 5
    assert cp.put("/api/plans/basic", json=basic).status_code == 200


def test_a_limit_an_older_gateway_does_not_know_is_not_pushed(registered, fake):
    reply = registered.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1"})
    assert reply.json()["synced"] is True
    _, body = fake.puts[-1]
    assert "orgs" not in body["plan"]["limits"] and "name" not in body["plan"]
    assert body["plan"]["limits"]["spaces"] == 3 and reply.json()["plan"]["limits"]["orgs"] == 3


def test_an_upgraded_gateway_gets_the_org_limit_on_the_next_poll(registered, fake, store, settings):
    registered.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1"})
    fake.adapter = 2
    make = lambda gid: Gateway("http://gateway.test", SECRET, ISSUER, settings.gateway_client)  # noqa: E731
    poller.poll_once(store, make, after=registered.app.state.after_poll)
    assert fake.orgs["acme"]["plan"]["limits"]["orgs"] == 3


def test_an_older_state_gains_the_free_plan_and_the_org_limit(tmp_path, settings):
    old = Store(tmp_path / "cp.json")
    old.data["plans"] = {"basic": {"name": "Basic", "price": 49, "searches_per_1k_cents": 0, "limits": {"spaces": 3},
                                   "features": {}, "models": {}}}
    old.save()
    again = Store(tmp_path / "cp.json")
    assert again.data["plugin_jobs"] == {}
    with TestClient(build_app(again, settings=settings)) as cp:
        plans = cp.get("/api/catalog").json()["plans"]
        assert plans["basic"]["limits"] == {"spaces": 3, "orgs": 3} and plans["free"]["price"] == 0
    with TestClient(build_app(Store(tmp_path / "cp.json"), settings=settings)) as cp:
        assert cp.get("/api/catalog").json()["plans"]["basic"]["limits"] == {"spaces": 3, "orgs": 3}


def test_new_child_is_free(app, fake, store, settings):
    fake.tenants = [row(children=())]
    poll(store, settings, app)
    app.patch(f"/api/orgs/eu-1:{TOP}", json={"plan_id": "pro"})
    fake.tenants = [row(children=("ada-research",))]
    poll(store, settings, app)
    child = app.get("/api/orgs/eu-1:ada-research").json()
    assert child["plan_id"] == "free" and child["plan"]["limits"]["spaces"] == 1
    assert fake.orgs["ada-research"]["plan"]["id"] == "free"
    assert app.get("/api/tenants").json()["tenants"][0]["plans"] == "Basic 1, Ultimate 1"


def test_invite_mail_once(app, fake, store, settings, recorder):
    invited = row()
    invited["invites"] = [{"email": "linus@example.com", "org_id": "ada-research", "role": "developer",
                           "invited_by": "Ada Lovelace", "expires_at": "2026-12-30T10:00:00+00:00"},
                          {"email": "linus@example.com", "org_id": TOP, "role": "member"}]
    fake.tenants = [invited]
    poll(store, settings, app)
    poll(store, settings, app)
    app.app.state.mailer.drain()
    invites = [m for m in recorder.messages if "invited you" in str(m["Subject"])]
    assert [str(m["To"]) for m in invites] == ["linus@example.com", "linus@example.com"]
    assert "http://gateway.test/account#invitations" in recorder.html()


def test_billing_rows_per_org(app, fake, store, settings):
    fake.tenants = [row()]
    poll(store, settings, app)
    store.data["orgs"]["eu-1:ada-research"]["billing"] = {"status": "active", "renews_at": "2027-01-23T00:00:00Z"}
    store.data["orgs"]["eu-1:ada-research"]["plan_id"] = "basic"
    rows = {r["key"]: r for r in app.get("/api/billing").json()["orgs"]}
    assert set(rows) == {f"eu-1:{TOP}", "eu-1:ada-research"}
    research = rows["eu-1:ada-research"]
    assert research["billing"]["status"] == "active" and research["plan"] == "Standard"
    assert rows[f"eu-1:{TOP}"]["billing"]["status"] == "none" and rows[f"eu-1:{TOP}"]["main"] is True


def test_mrr_counts_subscriptions(app, fake, store, settings):
    fake.tenants = [row()]
    poll(store, settings, app)
    for key, plan, status in ((f"eu-1:{TOP}", "pro", "past_due"), ("eu-1:ada-research", "basic", "canceled")):
        store.data["orgs"][key] |= {"plan_id": plan, "billing": {"status": status}}
    over = app.get("/api/overview").json()
    assert over["mrr"] == 399 and over["subscriptions"] == 1


def test_billing_goes_only_to_a_gateway_that_takes_it(app, fake, store, settings):
    fake.tenants = [row(children=())]
    poll(store, settings, app)
    app.patch(f"/api/orgs/eu-1:{TOP}", json={"status": "active"})
    assert "billing" not in fake.puts[-1][1]
    fake.adapter = 3
    poll(store, settings, app)
    app.patch(f"/api/orgs/eu-1:{TOP}", json={"status": "active"})
    assert fake.puts[-1][1]["billing"] == {"status": "none"}


def test_a_failed_push_is_retried_after_the_next_poll(app, fake, store, settings):
    fake.tenants = [row(children=())]
    poll(store, settings, app)
    store.data["orgs"][f"eu-1:{TOP}"]["synced"] = False
    puts = len(fake.puts)
    poll(store, settings, app)
    app.app.state.after_poll()
    assert len(fake.puts) > puts and store.data["orgs"][f"eu-1:{TOP}"]["synced"] is True
