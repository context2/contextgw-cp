# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Agents a gateway issued tokens to become ThunderID agents, and leave it once their tokens are gone."""
from cp import poller
from cp.agentsync import MARK, MESSAGES, WRITES
from cp.gateway import Gateway
from tests.conftest import ISSUER, SECRET
from tests.test_adoption import TOP, row
from tests.test_agents import bot, connected, token, with_idp

NAME = f"eu-1:{TOP}:wefwe"


def poll(cp, store, settings):
    make = lambda gid: Gateway("http://gateway.test", SECRET, ISSUER, settings.gateway_client)  # noqa: E731
    poller.poll_once(store, make, adopt=cp.app.state.adopt, agents=cp.app.state.sync_agents)


def writes(thunder, kind):
    return [c[1] for c in thunder.calls if c[0] == kind]


def started(store, settings, thunder, fake, registered):
    fake.adapter, fake.tenants, fake.registered = 3, [row()], registered
    cp = with_idp(store, settings, thunder)
    connected(cp, store, settings, fake)
    return cp


def test_an_agent_with_a_live_token_becomes_one_identity_without_a_credential(store, settings, thunder, fake):
    with started(store, settings, thunder, fake, [token("wefwe")]) as cp:
        poll(cp, store, settings)
        [body] = writes(thunder, "create")
        assert body["type"] == "default" and body["attributes"] == {"name": NAME}
        assert "inboundAuthConfig" not in body and "clientSecret" not in str(thunder.agents)
        assert body["description"] == f"{MARK} gateway=eu-1 org={TOP} tenant={TOP} owner=u_9c"
        made = thunder.agents[0]["id"]
        assert store.data["agent_ids"][NAME]["id"] == made
        out = cp.get("/api/agents").json()
        assert [(a["name"], a["sources"], a["identity_id"], a["tenant"]) for a in out["agents"]] == [
            ("wefwe", ["gateway", "identity"], made, TOP)]
        assert out["sources"]["identity"] == {"configured": True, "allowed": True, "error": None,
                                              "sync": "synced", "write": True, "message": MESSAGES["synced"]}
        assert [e["action"] for e in store.data["audit"]].count("agent.identity.create") == 1
        [entry] = [e for e in store.data["audit"] if e["action"] == "agent.identity.create"]
        assert (entry["subject"], entry["detail"]) == (NAME, f"identity {made}")  # the key, then the ThunderID id


def test_a_second_poll_changes_nothing(store, settings, thunder, fake):
    with started(store, settings, thunder, fake, [token("wefwe"), token("cal", org="ada-research")]) as cp:
        poll(cp, store, settings)
        poll(cp, store, settings)
        assert len(writes(thunder, "create")) == 2 and writes(thunder, "delete") == []
        assert len(thunder.agents) == 2


def test_a_lost_mapping_takes_back_our_own_identity(store, settings, thunder, fake):
    with started(store, settings, thunder, fake, [token("wefwe")]) as cp:
        poll(cp, store, settings)
        made = thunder.agents[0]["id"]
        store.data["agent_ids"].clear()
        poll(cp, store, settings)
        assert store.data["agent_ids"][NAME]["id"] == made and len(thunder.agents) == 1


def test_revoked_tokens_delete_the_identity(store, settings, thunder, fake):
    with started(store, settings, thunder, fake, [token("wefwe"), token("cal")]) as cp:
        poll(cp, store, settings)
        made = {a["attributes"]["name"]: a["id"] for a in thunder.agents}
        fake.registered = [token("wefwe", active=0, revoked=True)]  # cal is no longer reported at all
        poll(cp, store, settings)
        assert sorted(writes(thunder, "delete")) == sorted(made.values())
        assert thunder.agents == [] and store.data["agent_ids"] == {}
        out = cp.get("/api/agents").json()["agents"]
        assert [(a["name"], a["sources"], a["status"]) for a in out] == [("wefwe", ["gateway"], "revoked")]


def test_agents_this_service_did_not_make_are_never_deleted(store, settings, thunder, fake):
    theirs = {**bot(1), "attributes": {"name": NAME}, "description": "made by hand"}
    other = {**bot(2), "attributes": {"name": "Agent 2"}, "description": None}
    thunder.agents = [theirs, other]
    with started(store, settings, thunder, fake, [token("wefwe")]) as cp:
        poll(cp, store, settings)  # the name is taken by a hand made agent: it is not taken over
        assert store.data["agent_ids"][NAME]["id"] is None
        store.data["agent_ids"]["eu-1:x:gone"] = {"id": "a2", "gateway": "eu-1", "org": "x", "subject": "gone"}
        fake.registered = []
        poll(cp, store, settings)
        assert writes(thunder, "delete") == [] and [a["id"] for a in thunder.agents] == ["a1", "a2"]
        assert store.data["agent_ids"] == {}


def test_a_gateway_that_does_not_answer_deletes_nothing(store, settings, thunder, fake):
    with started(store, settings, thunder, fake, [token("wefwe")]) as cp:
        poll(cp, store, settings)
        fake.down_hosts.add("gateway.test")
        poll(cp, store, settings)
        assert writes(thunder, "delete") == [] and len(store.data["agent_ids"]) == 1


def test_thunderid_down_never_stops_the_poll_and_syncs_later(store, settings, thunder, fake):
    fake.rows = [{"org": TOP, "day": "2099-01-01", "searches": 3}]
    with started(store, settings, thunder, fake, [token("wefwe")]) as cp:
        thunder.down = True
        poll(cp, store, settings)
        assert store.data["health"]["eu-1"]["up"] is True and f"eu-1|{TOP}|2099-01-01" in store.data["usage"]
        ident = cp.get("/api/agents").json()["sources"]["identity"]
        assert (ident["sync"], ident["message"]) == ("error", MESSAGES["error"])
        thunder.down = False
        poll(cp, store, settings)
        assert len(thunder.agents) == 1 and cp.get("/api/agents").json()["sources"]["identity"]["sync"] == "synced"


def test_refused_writes_leave_the_page_read_only(store, settings, thunder, fake):
    thunder.deny_writes = True
    with started(store, settings, thunder, fake, [token("wefwe")]) as cp:
        poll(cp, store, settings)
        reply = cp.get("/api/agents")
        assert reply.status_code == 200
        out = reply.json()
        assert out["sources"]["identity"]["write"] is False and out["sources"]["identity"]["sync"] == "read-only"
        assert out["sources"]["identity"]["message"] == MESSAGES["read-only"]
        assert [(a["name"], a["sources"]) for a in out["agents"]] == [("wefwe", ["gateway"])]
        assert store.data["agent_ids"] == {}


def test_one_poll_writes_at_most_a_batch(store, settings, thunder, fake):
    many = [token(f"bot-{n}") for n in range(WRITES + 5)]
    with started(store, settings, thunder, fake, many) as cp:
        poll(cp, store, settings)
        assert len(thunder.agents) == WRITES
        poll(cp, store, settings)
        assert len(thunder.agents) == WRITES + 5


def test_messages_are_short_and_plain():
    assert all(6 <= len(m.split()) <= 8 for m in MESSAGES.values())
    assert not any(word in m.lower() for m in MESSAGES.values() for word in ("thunder", "model", "ai "))
