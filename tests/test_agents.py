# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from fastapi.testclient import TestClient

from cp import poller
from cp.app import build_app
from cp.gateway import Gateway
from cp.idp import agent
from tests.conftest import ISSUER, SECRET
from tests.test_adoption import GATEWAY, TOP, row


def bot(n, owner=None, ou=None, **extra):
    return {"id": f"a{n}", "display": f"Agent {n}", "type": "default", "kind": "personal-assistant",
            "clientId": f"client-{n}", "ouHandle": ou, "status": {"value": "ACTIVE"},
            **({"owner": {"id": owner, "idType": "uuid", "isLocal": True}} if owner else {}), **extra}


def with_idp(store, settings, thunder):
    settings.idp_url, settings.idp_client_id, settings.idp_client_secret = "http://idp.test", "cp", "secret"
    settings.idp_client = TestClient(thunder.app)
    return TestClient(build_app(store, settings=settings))


def test_an_agent_is_mapped_to_what_the_console_shows():
    out = agent(bot(1, owner="e1b6", ou="acme", lastLoginAt="2026-12-20T10:00:00Z"))
    assert out == {"id": "a1", "name": "Agent 1", "type": "default", "kind": "personal-assistant",
                   "client_id": "client-1", "status": "ACTIVE", "owner_id": "e1b6", "ou": "acme",
                   "last_login": "2026-12-20T10:00:00Z"}
    assert agent({"id": "x"})["name"] == "x" and agent({"id": "x"})["status"] == "ACTIVE"


def test_agents_are_tied_by_owner_then_by_unit_and_read_with_include_all(store, settings, thunder, fake):
    fake.adapter = 2
    fake.tenants = [row()]
    fake.seen_agents = [{"agent": "client-1", "orgs": [TOP], "last_seen": "2026-12-23T09:58:12+00:00"}]
    thunder.agents = [bot(1, owner="e1b6"), bot(2, ou="acme"), bot(3, ou="nobody")] + \
        [bot(n) for n in range(10, 160)]
    with with_idp(store, settings, thunder) as cp:
        cp.post("/api/gateways", json=GATEWAY)
        cp.post("/api/gateways/eu-1/connect")
        cp.post("/api/tenants", json={"tenant_id": "acme", "name": "Acme", "gateway": "eu-1"})
        make = lambda gid: Gateway("http://gateway.test", SECRET, ISSUER, settings.gateway_client)  # noqa: E731
        poller.poll_once(store, make, adopt=cp.app.state.adopt)
        out = cp.get("/api/agents").json()
        assert out["configured"] is True and out["allowed"] is True and out["types"][0]["handle"] == "default"
        found = {a["id"]: a for a in out["agents"]}
        assert len(found) == 153
        assert (found["a1"]["tenant"], found["a1"]["org"], found["a1"]["gateway"]) == (TOP, TOP, "eu-1")
        assert found["a1"]["seen"]["orgs"] == [TOP] and found["a1"]["seen"]["gateways"] == ["eu-1"]
        assert (found["a2"]["tenant"], found["a2"]["org"], found["a2"]["seen"]) == ("acme", "acme", None)
        assert found["a3"]["tenant"] is None and found["a3"]["gateway"] is None
        pages = [c for c in thunder.calls if c[0] == "agents"]
        assert [(c[1], c[2], c[4]) for c in pages] == [(0, 100, "true"), (100, 100, "true")]
        assert [a["id"] for a in cp.get("/api/agents", params={"tenant": "acme"}).json()["agents"]] == ["a2"]


def test_an_account_that_owns_a_tenant_is_tied_to_it(store, settings, thunder, fake):
    fake.adapter = 2
    fake.tenants = [row()]
    thunder.users = [{"id": "e1b6", "ouHandle": "default", "attributes": {"email": "ada@example.com"}}]
    with with_idp(store, settings, thunder) as cp:
        cp.post("/api/gateways", json=GATEWAY)
        cp.post("/api/gateways/eu-1/connect")
        make = lambda gid: Gateway("http://gateway.test", SECRET, ISSUER, settings.gateway_client)  # noqa: E731
        poller.poll_once(store, make, adopt=cp.app.state.adopt)
        user = cp.get("/api/users").json()["users"][0]
        assert user["tenant"] == TOP and user["owner"] is True


def test_a_denied_agent_list_is_a_state_not_an_error(store, settings, thunder):
    thunder.deny_agents = True
    with with_idp(store, settings, thunder) as cp:
        reply = cp.get("/api/agents")
        assert reply.status_code == 200
        assert reply.json() == {"configured": True, "allowed": False, "agents": [], "types": [],
                                "detail": "ThunderID did not allow listing agents"}


def test_an_identity_provider_that_is_down_gives_502_for_agents(store, settings, thunder):
    thunder.app.router.routes = [r for r in thunder.app.router.routes if getattr(r, "path", "") != "/agents"]
    with with_idp(store, settings, thunder) as cp:
        assert cp.get("/api/agents").status_code == 502


def test_agents_say_so_when_no_identity_provider_is_connected(cp):
    assert cp.get("/api/agents").json()["configured"] is False
