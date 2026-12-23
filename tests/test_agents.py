# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from fastapi.testclient import TestClient

from cp import poller
from cp.agentsync import MESSAGES
from cp.app import build_app
from cp.gateway import Gateway
from cp.idp import agent
from tests.conftest import CONSOLE, ISSUER, SECRET
from tests.test_adoption import GATEWAY, TOP, row


def bot(n, owner=None, ou=None, **extra):
    return {"id": f"a{n}", "display": f"Agent {n}", "type": "default", "kind": "personal-assistant",
            "clientId": f"client-{n}", "ouHandle": ou, "status": {"value": "ACTIVE"},
            **({"owner": {"id": owner, "idType": "uuid", "isLocal": True}} if owner else {}), **extra}


def with_idp(store, settings, thunder):
    settings.idp_url, settings.idp_client_id, settings.idp_client_secret = "http://idp.test", "cp", "secret"
    settings.idp_client = TestClient(thunder.app)
    return TestClient(build_app(store, settings=settings), headers=CONSOLE)


def test_an_agent_is_mapped_to_what_the_console_shows():
    out = agent(bot(1, owner="e1b6", ou="acme", lastLoginAt="2026-12-20T10:00:00Z"))
    assert out == {"id": "a1", "name": "Agent 1", "type": "default", "kind": "personal-assistant",
                   "client_id": "client-1", "status": "ACTIVE", "owner_id": "e1b6", "ou": "acme",
                   "last_login": "2026-12-20T10:00:00Z"}
    assert agent({"id": "x"})["name"] == "x" and agent({"id": "x"})["status"] == "ACTIVE"


def connected(cp, store, settings, fake):
    cp.post("/api/gateways", json=GATEWAY)
    cp.post("/api/gateways/eu-1/connect")
    make = lambda gid: Gateway("http://gateway.test", SECRET, ISSUER, settings.gateway_client)  # noqa: E731
    poller.poll_once(store, make, adopt=cp.app.state.adopt)


def token(subject, org=TOP, active=1, total=1, **extra):
    return {"subject": subject, "org": org, "owner": "u_9c", "tokens_active": active, "tokens_total": total,
            "issued_at": "2026-12-20T10:00:00+00:00", "expires_at": "2027-12-20T10:00:00+00:00",
            "last_used_at": None, "revoked": False, **extra}


def test_agents_are_tied_by_owner_then_by_unit_and_read_with_include_all(store, settings, thunder, fake):
    fake.adapter = 2
    fake.tenants = [row()]
    fake.seen_agents = [{"agent": "client-1", "orgs": [TOP], "last_seen": "2026-12-23T09:58:12+00:00"}]
    thunder.agents = [bot(1, owner="e1b6"), bot(2, ou="acme"), bot(3, ou="nobody")] + \
        [bot(n) for n in range(10, 160)]
    with with_idp(store, settings, thunder) as cp:
        connected(cp, store, settings, fake)
        cp.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1"})
        out = cp.get("/api/agents").json()
        assert out["sources"]["identity"] == {"configured": True, "allowed": True, "error": None, "sync": "pending",
                                              "write": None, "message": MESSAGES["pending"]}
        assert out["types"][0]["handle"] == "default"
        found = {a["identity_id"]: a for a in out["agents"]}
        assert len(found) == 153
        assert (found["a1"]["tenant"], found["a1"]["org"], found["a1"]["gateway"]) == (TOP, TOP, "eu-1")
        assert found["a1"]["sources"] == ["identity", "gateway"]
        assert found["a1"]["last_active"] == "2026-12-23T09:58:12+00:00"
        assert (found["a2"]["tenant"], found["a2"]["org"], found["a2"]["sources"]) == ("acme", "acme", ["identity"])
        assert found["a3"]["tenant"] is None and found["a3"]["gateway"] is None
        pages = [c for c in thunder.calls if c[0] == "agents"]
        assert [(c[1], c[2], c[4]) for c in pages] == [(0, 100, "true"), (100, 100, "true")]
        assert [a["identity_id"] for a in cp.get("/api/agents", params={"tenant": "acme"}).json()["agents"]] == ["a2"]


def test_an_empty_identity_provider_still_lists_the_gateway_agents(store, settings, thunder, fake):
    fake.adapter, fake.tenants = 3, [row()]
    fake.registered = [token("cal", active=1, total=2)]
    with with_idp(store, settings, thunder) as cp:
        connected(cp, store, settings, fake)
        out = cp.get("/api/agents").json()
        assert [(a["key"], a["sources"], a["tenant"], a["org"], a["status"], a["tokens_active"], a["owner"])
                for a in out["agents"]] == [("eu-1:cal", ["gateway"], TOP, TOP, "idle", 1, "ada@example.com")]
        assert out["sources"]["gateways"] == {"eu-1": {"ok": True, "error": None}}


def test_the_same_client_id_is_one_row(store, settings, thunder, fake):
    fake.adapter, fake.tenants = 3, [row()]
    fake.registered = [token("client-1", last_used_at="2026-12-23T10:00:00+00:00")]
    thunder.agents = [bot(1, owner="e1b6")]
    with with_idp(store, settings, thunder) as cp:
        connected(cp, store, settings, fake)
        rows = cp.get("/api/agents").json()["agents"]
        assert len(rows) == 1 and rows[0]["sources"] == ["identity", "gateway"] and rows[0]["name"] == "Agent 1"
        assert rows[0]["status"] == "active" and rows[0]["type"] == "default"


def test_a_denied_identity_provider_keeps_the_gateway_rows(store, settings, thunder, fake):
    fake.adapter, fake.tenants = 3, [row()]
    fake.registered = [token("cal")]
    thunder.deny_agents = True
    with with_idp(store, settings, thunder) as cp:
        connected(cp, store, settings, fake)
        reply = cp.get("/api/agents")
        assert reply.status_code == 200
        out = reply.json()
        assert out["sources"]["identity"]["allowed"] is False
        assert [a["name"] for a in out["agents"]] == ["cal"]


def test_tenant_and_source_filter_both_sources(store, settings, thunder, fake):
    fake.adapter, fake.tenants = 3, [row()]
    fake.registered = [token("cal"), token("ops", org="ada-research", active=0, total=1, revoked=True)]
    thunder.agents = [bot(2, ou="acme")]
    with with_idp(store, settings, thunder) as cp:
        connected(cp, store, settings, fake)
        cp.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1"})
        mine = cp.get("/api/agents", params={"tenant": TOP}).json()["agents"]
        assert sorted((a["name"], a["status"]) for a in mine) == [("cal", "idle"), ("ops", "revoked")]
        assert [a["name"] for a in cp.get("/api/agents", params={"tenant": "acme"}).json()["agents"]] == ["Agent 2"]
        assert {a["name"] for a in cp.get("/api/agents", params={"source": "identity"}).json()["agents"]} == \
            {"Agent 2"}


def test_an_identity_provider_that_is_down_is_a_source_error(store, settings, thunder, fake):
    thunder.app.router.routes = [r for r in thunder.app.router.routes if getattr(r, "path", "") != "/agents"]
    with with_idp(store, settings, thunder) as cp:
        reply = cp.get("/api/agents")
        assert reply.status_code == 200 and reply.json()["sources"]["identity"]["error"]


def test_a_failing_gateway_is_a_source_error(store, settings, thunder, fake):
    fake.adapter, fake.tenants = 3, [row()]
    thunder.agents = [bot(1, owner="e1b6")]
    with with_idp(store, settings, thunder) as cp:
        connected(cp, store, settings, fake)
        fake.app.router.routes = [r for r in fake.app.router.routes
                                  if getattr(r, "path", "") != "/cx/v1/control/agents"]
        out = cp.get("/api/agents").json()
        assert out["sources"]["gateways"]["eu-1"]["ok"] is False and [a["name"] for a in out["agents"]] == ["Agent 1"]


def test_agents_say_so_when_no_identity_provider_is_connected(cp):
    out = cp.get("/api/agents").json()
    assert out["sources"]["identity"]["configured"] is False and out["agents"] == []


def test_a_person_seen_calling_is_never_an_agent(store, settings, thunder, fake):
    fake.adapter = 3
    fake.tenants = [{**row(), "members": [{"user_id": "u_7f", "sub": "77aa", "email": "linus@example.com",
                                           "org": TOP, "role": "member", "relation": "member"}]}]
    fake.registered = [token("wefwe")]
    seen = "2026-12-23T09:58:12+00:00"
    fake.seen_agents = [{"agent": who, "orgs": [TOP], "last_seen": seen}
                        for who in ("ada@example.com", "Linus@example.com", "e1b6", "wefwe", "svc-bot")]
    with with_idp(store, settings, thunder) as cp:
        connected(cp, store, settings, fake)
        out = cp.get("/api/agents").json()["agents"]
        assert sorted(a["name"] for a in out) == ["svc-bot", "wefwe"]  # the registered token and a service caller
        assert all("seen_only" not in a for a in out)
        assert sorted(a["name"] for a in cp.get("/api/agents", params={"tenant": TOP}).json()["agents"]) == [
            "svc-bot", "wefwe"]
        assert "people" not in cp.get("/api/tenants").json()["tenants"][0]
