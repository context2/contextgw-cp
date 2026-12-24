# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Live updates: what changed, told to every open console over Server-Sent Events, so no page needs a reload.

An event names a topic and at most one id, never data: the page reads what it shows again. Operators hear every
topic; a customer hears only the events of the tenants they own and the organizations they belong to. One replica
runs the control plane, so the events live in this process: a short ring keeps the last ones for a reconnect.
"""
import asyncio
import json
import threading
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

KEPT = 512  # events kept for Last-Event-ID replay
QUEUED = 256  # events one slow stream may fall behind before it is told to read everything again
PER_USER = 3
STREAMS = 200
HEARTBEAT = 15.0
RETRY_MS = 3000
COLLAPSE = 8  # more records of one topic and tenant changed in one save than this are told as one event
EVERYTHING = "*"  # the topic of an event that means: read every topic again
PUBLIC = ("plans",)  # topics every signed-in person hears: the plans on offer are no one's secret
OWNERS = ("invoices",)  # topics a customer hears only for the organizations they own
TOPICS = ("gateways", "tenants", "orgs", "agents", "billing", "invoices", "plans", "plugins", "usage", "audit", "mail",
          "intelligence", "users")
WATCHED = {  # a store collection and the topic its changes are told under
    "gateways": "gateways", "health": "gateways", "tenants": "tenants", "orgs": "orgs", "plugins": "plugins",
    "plugin_jobs": "plugins", "usage": "usage", "invoices": "invoices", "billing_invoices": "invoices",
    "subscriptions": "billing", "checkouts": "billing", "stripe": "billing", "agent_ids": "agents",
    "agent_sync": "agents", "plans": "plans", "audit": "audit", "mail": "mail",
}
IGNORED = {"health": ("at",)}  # fields that change on every poll without anything a person would see changing
ROUTES = {  # the first segment of an operator route that changed something, and its topic
    "gateways": "gateways", "tenants": "tenants", "orgs": "orgs", "plans": "plans", "models": "orgs",
    "billing": "billing", "intelligence": "intelligence", "mail": "mail", "users": "users", "agents": "agents",
}


@dataclass(frozen=True)
class Event:
    id: int
    topic: str
    key: str | None
    tenant: str | None
    ts: float

    def frame(self) -> str:
        body = {"topic": self.topic, "ts": round(self.ts, 3)} | ({"key": self.key} if self.key else {})
        return f"id: {self.id}\nevent: change\ndata: {json.dumps(body)}\n\n"


class Busy(Exception):
    """Too many streams: for this person, or for the whole control plane."""


class Stream:
    def __init__(self, user: str, loop: asyncio.AbstractEventLoop):
        self.user, self.loop, self.queue = user, loop, asyncio.Queue(QUEUED)
        self.behind = False

    def offer(self, event: Event | None) -> None:
        """Runs on the stream's loop; None ends the stream."""
        if self.queue.full():
            self.behind = event is not None
            while not self.queue.empty():
                self.queue.get_nowait()
        self.queue.put_nowait(event)


class Hub:
    def __init__(self, kept: int = KEPT, per_user: int = PER_USER, streams: int = STREAMS,
                 heartbeat: float = HEARTBEAT):
        self.lock, self.ring = threading.Lock(), deque(maxlen=kept)
        self.per_user, self.most, self.heartbeat = per_user, streams, heartbeat
        self.seq = int(time.time() * 1000)  # ids keep growing across a restart, so an old id reads as a gap
        self.streams: set[Stream] = set()
        self.closed = False

    def publish(self, topic: str, key: str | None = None, tenant: str | None = None) -> Event:
        """Tell every open stream; safe from any thread, never blocks."""
        with self.lock:
            self.seq += 1
            event = Event(self.seq, topic, key, tenant, time.time())
            self.ring.append(event)
            streams = list(self.streams)
        for s in streams:
            self._send(s, event)
        return event

    def _send(self, s: Stream, event: Event | None) -> None:
        try:
            s.loop.call_soon_threadsafe(s.offer, event)
        except RuntimeError:  # its loop has closed: the stream is gone
            self.leave(s)

    def since(self, last: int) -> list[Event] | None:
        """The events after `last`; None when the ring no longer reaches back that far."""
        with self.lock:
            events, now = list(self.ring), self.seq
        if last >= now:
            return [] if last == now else None
        if not events or events[0].id > last + 1:
            return None
        return [e for e in events if e.id > last]

    def join(self, user: str) -> Stream:
        with self.lock:
            if self.closed:
                raise Busy("the control plane is stopping")
            if len(self.streams) >= self.most:
                raise Busy("too many live connections: try again shortly")
            if sum(s.user == user for s in self.streams) >= self.per_user:
                raise Busy("too many live connections for you: close a tab")
            s = Stream(user, asyncio.get_running_loop())
            self.streams.add(s)
        return s

    def leave(self, s: Stream) -> None:
        with self.lock:
            self.streams.discard(s)

    def close(self) -> None:
        """End every stream, for a shutdown; new ones are refused."""
        with self.lock:
            self.closed, streams = True, list(self.streams)
        for s in streams:
            self._send(s, None)

    async def frames(self, s: Stream, last: int | None, allowed: Callable[[Event], Awaitable[bool]]):
        """What one stream writes: the retry hint, the replay, then each event it may hear, with a heartbeat."""
        try:
            yield f"retry: {RETRY_MS}\n\n"
            sent = last or 0
            if last is not None:
                missed = self.since(last)
                for e in [Event(self.seq, EVERYTHING, None, None, time.time())] if missed is None else missed:
                    sent = max(sent, e.id)
                    if await allowed(e):
                        yield e.frame()
            while True:
                try:
                    e = await asyncio.wait_for(s.queue.get(), self.heartbeat)
                except TimeoutError:
                    yield ": ping\n\n"
                    continue
                if e is None:
                    return
                if s.behind:
                    s.behind = False
                    e = Event(e.id, EVERYTHING, None, None, e.ts)
                if e.id <= sent:  # already sent in the replay
                    continue
                sent = e.id
                if await allowed(e):
                    yield e.frame()
        finally:
            self.leave(s)


hub = Hub()


def use(h: Hub) -> Hub:
    """The hub `publish` tells; each app sets its own."""
    global hub
    hub = h
    return h


def publish(topic: str, key: str | None = None, tenant: str | None = None) -> None:
    hub.publish(topic, key, tenant)


def route_topic(method: str, path: str, status: int) -> str | None:
    """The topic of an operator route that changed something, told after it answered."""
    if method in ("GET", "HEAD", "OPTIONS") or status >= 400 or not path.startswith("/api/"):
        return None
    parts = path.split("/")
    if parts[2] == "gateways" and "plugins" in parts:
        return "plugins"
    return ROUTES.get(parts[2])


class Watch:
    """Compares the store after each save with the last save and tells what changed, by collection and record."""

    def __init__(self, data: dict, tell: Callable[[str, str | None, str | None], object]):
        self.tell, self.seen = tell, self.read(data)

    def read(self, data: dict) -> dict:
        seen: dict = {}
        orgs = data.get("orgs") or {}
        for name in WATCHED:
            held = data.get(name)
            if isinstance(held, list):
                seen[name] = {None: (hash((len(held), json.dumps(held[:1], default=str))), None)}
            elif isinstance(held, dict):
                drop = IGNORED.get(name, ())
                seen[name] = {k: (hash(json.dumps({f: v for f, v in r.items() if f not in drop} if isinstance(r, dict)
                                                  else r, sort_keys=True, default=str)), self.owner(name, k, r, orgs))
                              for k, r in held.items()}
        return seen

    @staticmethod
    def owner(name: str, key: str, record, orgs: dict) -> tuple[str | None, str | None]:
        """The id told with a record's change and the tenant it belongs to; None for operator-only records."""
        record = record if isinstance(record, dict) else {}
        org_key = {"orgs": key, "checkouts": key, "usage": f"{record.get('gateway')}:{record.get('org')}",
                   "subscriptions": record.get("org_key"), "billing_invoices": record.get("org_key")}.get(name)
        if name == "tenants":
            return key, key
        if org_key:
            return org_key, (orgs.get(org_key) or {}).get("tenant")
        return (key if name in ("gateways", "health", "plugins", "plugin_jobs", "plans") else None), None

    def __call__(self, data: dict) -> Callable[[], None]:
        """Read under the store's lock; the returned call tells, after the lock is released."""
        now, before = self.read(data), self.seen
        self.seen = now
        found: dict[tuple[str, str | None], set[str | None]] = {}
        for name, records in now.items():
            old = before.get(name, {})
            for k in records.keys() | old.keys():
                if records.get(k, (None,))[0] != old.get(k, (None,))[0]:
                    key, tenant = (records.get(k) or old.get(k))[1] or (None, None)
                    found.setdefault((WATCHED[name], tenant), set()).add(key)
        changes = [(topic, key, tenant) for (topic, tenant), keys in found.items()
                   for key in (sorted(keys, key=str) if len(keys) <= COLLAPSE else [None])]

        def tell() -> None:
            for topic, key, tenant in changes:
                self.tell(topic, key, tenant)
        return tell


def customer_filter(store, scope: Callable[[dict], dict] | None, user: dict) -> Callable[[Event], Awaitable[bool]]:
    """What a customer may hear: their own tenants and the organizations they reach, and the public topics."""
    uid, iss = user.get("uid"), user.get("iss")

    async def allowed(e: Event) -> bool:
        if e.topic in PUBLIC or e.topic == EVERYTHING:
            return True
        if not e.tenant or not uid:
            return False
        tenant = store.data["tenants"].get(e.tenant) or {}
        owner = tenant.get("owner") or {}
        if owner.get("sub") == uid and owner.get("iss") in (None, iss) and tenant.get("status") != "deleted":
            return True
        if scope is None:
            return False
        try:
            found = await run_in_threadpool(scope, user)
        except Exception:
            return False
        if e.tenant in found.get("homes", ()):
            return True
        how = found.get("orgs", {}).get(e.key or "")
        return how is not None and (e.topic not in OWNERS or how.get("relation") == "owner")
    return allowed


def mount(app: FastAPI, h: Hub, store) -> None:
    """GET /api/events: the stream; signed in like every /api route, and filtered by who is asking."""

    @app.get("/api/events")
    async def events(request: Request, topics: str | None = None, last: int | None = None):
        user = getattr(request.state, "user", None) or {}
        wanted = set(topics.split(",")) if topics else None
        if wanted and (bad := wanted - set(TOPICS)):
            raise HTTPException(400, f"{min(bad)} is not a topic")
        header = request.headers.get("last-event-id", "")
        last = int(header) if header.isdigit() else last
        try:
            s = h.join(user.get("sub") or "?")
        except Busy as e:
            raise HTTPException(429 if not h.closed else 503, str(e), headers={"Retry-After": "30"}) from None
        operator = user.get("role") in ("admin", "viewer")
        scoped = (lambda e: _yes()) if operator else customer_filter(
            store, getattr(app.state, "scope", None), user)

        async def allowed(e: Event) -> bool:
            if wanted and e.topic != EVERYTHING and e.topic not in wanted:
                return False
            return await scoped(e)
        return Live(h, s, h.frames(s, last, allowed))


async def _yes() -> bool:
    return True


class Live(StreamingResponse):
    """The stream's response: its slot is given back however it ends, even before its first byte."""

    def __init__(self, h: Hub, s: Stream, content):
        super().__init__(content, media_type="text/event-stream", headers={
            "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})
        self.hub, self.stream = h, s

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            self.hub.leave(self.stream)


def serve(app: FastAPI, h: Hub, **options) -> None:
    """uvicorn.run, but a stop signal first ends the live streams, which would otherwise hold the shutdown open."""
    import uvicorn

    class Server(uvicorn.Server):
        def handle_exit(self, sig, frame) -> None:
            threading.Thread(target=h.close, daemon=True).start()  # off the signal handler: close takes a lock
            super().handle_exit(sig, frame)

    Server(uvicorn.Config(app, timeout_graceful_shutdown=10, **options)).run()
