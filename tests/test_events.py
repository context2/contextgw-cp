# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import asyncio
import json
import threading
import time

import pytest

from cp import access, events
from cp.events import Busy, Hub, Stream, Watch, customer_filter, route_topic
from tests.portal_fakes import ADA, ADA_TOP, BOB, BOB_TOP, IDP, World


async def everyone(_):
    return True


def body(frame: str) -> dict:
    return json.loads(next(line[6:] for line in frame.splitlines() if line.startswith("data: ")))


def run(coro):
    return asyncio.run(coro)


def test_replay_after_an_id_and_a_gap_reads_everything():
    h = Hub(kept=3)
    a, b = h.publish("orgs", "main:x", "t1"), h.publish("billing")
    assert [e.id for e in h.since(a.id)] == [b.id]
    assert h.since(b.id) == []
    for _ in range(3):
        h.publish("usage")
    assert h.since(a.id) is None  # the ring no longer reaches back
    assert h.since(h.seq + 5) is None  # an id from before a restart


def test_a_stream_replays_what_it_missed_then_hears_new_events():
    async def go():
        h = Hub()
        a = h.publish("orgs", "main:a")
        h.publish("billing", "main:b")
        s = h.join("u")
        gen = h.frames(s, a.id, everyone)
        frames = [await gen.__anext__(), await gen.__anext__()]
        threading.Thread(target=h.publish, args=("plans", "pro")).start()  # from another thread, as the poller does
        frames.append(await asyncio.wait_for(gen.__anext__(), 5))
        await gen.aclose()
        return frames, h

    frames, h = run(go())
    assert frames[0] == "retry: 3000\n\n"
    assert body(frames[1])["topic"] == "billing" and body(frames[1])["key"] == "main:b"
    assert frames[1].startswith("id: ") and "event: change\n" in frames[1]
    assert body(frames[2])["topic"] == "plans" and "ts" in body(frames[2])
    assert not h.streams  # closing the stream gives its slot back


def test_a_stream_too_far_behind_is_told_to_read_everything():
    async def go():
        h = Hub(kept=2)
        first = [h.publish("orgs") for _ in range(4)][0]
        s = h.join("u")
        gen = h.frames(s, first.id, everyone)
        await gen.__anext__()
        out = await gen.__anext__()
        await gen.aclose()
        return out

    assert body(run(go()))["topic"] == "*"


def test_a_quiet_stream_sends_a_heartbeat():
    async def go():
        h = Hub(heartbeat=0.05)
        gen = h.frames(h.join("u"), None, everyone)
        out = [await gen.__anext__(), await gen.__anext__()]
        await gen.aclose()
        return out

    assert run(go()) == ["retry: 3000\n\n", ": ping\n\n"]


def test_close_ends_every_stream_and_refuses_new_ones():
    async def go():
        h = Hub()
        gen = h.frames(h.join("u"), None, everyone)
        await gen.__anext__()
        h.close()
        with pytest.raises(StopAsyncIteration):
            await asyncio.wait_for(gen.__anext__(), 5)
        with pytest.raises(Busy):
            h.join("u")
        return h

    assert not run(go()).streams


def test_caps_per_person_and_overall():
    async def go():
        h = Hub(per_user=3, streams=4)
        for _ in range(3):
            h.join("ada")
        with pytest.raises(Busy, match="too many tabs"):
            h.join("ada")
        h.join("bob")
        with pytest.raises(Busy, match="Too many live connections"):
            h.join("carol")

    run(go())


def test_the_store_tells_what_changed_by_record_and_tenant():
    data = {"orgs": {"main:a": {"tenant": "t1", "name": "A"}, "main:b": {"tenant": "t2", "name": "B"}},
            "health": {"main": {"up": True, "at": "1"}}, "usage": {}, "audit": [], "tenants": {"t1": {}}}
    heard = []
    watch = Watch(data, lambda *e: heard.append(e))
    data["health"]["main"]["at"] = "2"  # a poll that found nothing new
    watch(data)()
    assert heard == []
    data["orgs"]["main:a"]["name"] = "A2"
    data["health"]["main"]["up"] = False
    data["usage"]["main|b|2026-12-24"] = {"gateway": "main", "org": "b", "day": "2026-12-24", "counts": {}}
    data["audit"].insert(0, {"action": "x"})
    watch(data)()
    assert sorted(heard, key=str) == sorted([("orgs", "main:a", "t1"), ("gateways", "main", None),
                                             ("usage", "main:b", "t2"), ("audit", None, None)], key=str)


def test_a_save_publishes_after_the_change(store):
    world = World(store)
    hub = world.app.state.events
    world.store.data["orgs"][f"main:{ADA_TOP}"]["name"] = "Renamed"
    world.store.save()
    assert ("orgs", f"main:{ADA_TOP}", ADA_TOP) in [(e.topic, e.key, e.tenant) for e in hub.ring]


def test_operator_changes_publish_their_topic():
    assert route_topic("PUT", "/api/intelligence/main/features", 200) == "intelligence"
    assert route_topic("POST", "/api/gateways/main/plugins", 202) == "plugins"
    assert route_topic("PATCH", "/api/orgs/main:a", 200) == "orgs"
    assert route_topic("PATCH", "/api/orgs/main:a", 400) is None
    assert route_topic("GET", "/api/orgs", 200) is None
    assert route_topic("POST", "/api/account/orgs/main:a/checkout", 200) is None  # the store tells, by tenant


def ada():
    return {"sub": ADA["email"], "role": "customer", "uid": ADA["sub"], "iss": IDP}


def test_a_customer_hears_only_their_own_tenants_and_organizations(store):
    world = World(store)
    allowed = customer_filter(world.store, world.app.state.scope, ada())
    hub = Hub()

    def hears(topic, key=None, tenant=None):
        return run(allowed(hub.publish(topic, key, tenant)))

    assert hears("orgs", f"main:{ADA_TOP}", ADA_TOP)
    assert hears("billing", "main:a-dev", ADA_TOP)
    assert hears("orgs", "main:b-research", BOB_TOP)  # a member of Bob's research
    assert not hears("invoices", "main:b-research", BOB_TOP)  # but its invoices are for the owner
    assert not hears("orgs", f"main:{BOB_TOP}", BOB_TOP)
    assert not hears("billing", None, BOB_TOP)
    assert not hears("tenants", BOB_TOP, BOB_TOP)
    assert not hears("audit")
    assert not hears("gateways", "main")
    assert hears("plans", "pro")


def stream(world, client, path="/api/events", publish=()):
    """The whole stream as one body: events are published once it is open, then the hub closes it."""
    hub = world.app.state.events

    def later():
        deadline = time.monotonic() + 10
        while not hub.streams and time.monotonic() < deadline:
            time.sleep(0.02)
        for e in publish:
            hub.publish(*e)
        time.sleep(0.3)
        hub.close()

    threading.Thread(target=later, daemon=True).start()
    return client.get(path)


def test_the_stream_is_an_event_stream_that_never_buffers(store):
    world = World(store)
    reply = stream(world, world.client("admin"), publish=[("orgs", "main:a-dev", ADA_TOP)])
    assert reply.status_code == 200
    assert reply.headers["content-type"].startswith("text/event-stream")
    assert reply.headers["cache-control"] == "no-cache, no-transform"
    assert reply.headers["x-accel-buffering"] == "no"
    assert reply.text.startswith("retry: 3000\n\n") and '"key": "main:a-dev"' in reply.text


def test_over_http_a_customer_never_receives_another_tenants_events(store):
    world = World(store)
    reply = stream(world, world.client("customer", ADA), publish=[
        ("orgs", f"main:{BOB_TOP}", BOB_TOP), ("billing", f"main:{BOB_TOP}", BOB_TOP), ("tenants", BOB_TOP, BOB_TOP),
        ("audit", None, None), ("orgs", "main:a-dev", ADA_TOP)])
    assert reply.status_code == 200
    assert BOB_TOP not in reply.text and '"topic": "audit"' not in reply.text
    assert '"key": "main:a-dev"' in reply.text


def test_bob_does_not_hear_ada(store):
    world = World(store)
    reply = stream(world, world.client("customer", BOB), publish=[("orgs", "main:a-dev", ADA_TOP),
                                                                    ("orgs", f"main:{BOB_TOP}", BOB_TOP)])
    assert "a-dev" not in reply.text and f'"key": "main:{BOB_TOP}"' in reply.text


def test_an_operator_hears_everything_and_topics_narrow_it(store):
    world = World(store)
    admin = world.client("admin")
    reply = stream(world, admin, publish=[("orgs", f"main:{BOB_TOP}", BOB_TOP), ("audit", None, None)])
    assert BOB_TOP in reply.text and '"topic": "audit"' in reply.text
    world.app.state.events.closed = False
    reply = stream(world, admin, "/api/events?topics=audit", publish=[("orgs", "main:x", BOB_TOP), ("audit",)])
    assert '"topic": "audit"' in reply.text and '"topic": "orgs"' not in reply.text
    assert admin.get("/api/events?topics=nope").status_code == 400


def test_last_event_id_replays_over_http(store):
    world = World(store)
    hub = world.app.state.events
    first = hub.publish("orgs", "main:a-dev", ADA_TOP)
    hub.publish("billing", "main:a-dev", ADA_TOP)
    client = world.client("customer", ADA)
    client.headers["Last-Event-ID"] = str(first.id)
    reply = stream(world, client)
    assert '"topic": "billing"' in reply.text and '"topic": "orgs"' not in reply.text


def test_a_fourth_stream_for_one_person_is_refused(store):
    world = World(store)
    hub = world.app.state.events
    loop = asyncio.new_event_loop()
    try:
        hub.streams.update(Stream(ADA["email"], loop) for _ in range(events.PER_USER))
        reply = world.client("customer", ADA).get("/api/events")
        assert reply.status_code == 429 and reply.headers["retry-after"] == "30"
    finally:
        loop.close()


def test_the_stream_needs_a_session_and_is_open_to_every_signed_in_person(store):
    world = World(store)
    assert access.classify("/api/events") == "session"
    assert world.client("customer", ADA).get("/api/events?topics=nope").status_code == 400  # through to the route
    assert world.client("viewer").get("/api/events?topics=nope").status_code == 400
    anonymous = world.client("customer", ADA)
    anonymous.cookies.clear()
    assert anonymous.get("/api/events").status_code == 401
