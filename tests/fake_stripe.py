# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Stripe's REST API in memory, behind an httpx transport: the tests never reach the real Stripe."""
import itertools
import json
import re
import time
from urllib.parse import parse_qsl

import httpx

from cp.stripe import sign

KEY = "sk_test_fake_key_for_tests"
SIGNING = "whsec_fake_signing_secret"


class FakeStripe:
    def __init__(self):
        self.calls: list[tuple[str, str, dict, str | None]] = []
        self.products, self.prices, self.endpoints, self.customers = {}, {}, {}, {}
        self.sessions, self.subscriptions, self.portals, self.items, self.configs = {}, {}, [], [], {}
        self.replies: dict[str, httpx.Response] = {}
        self.counter = itertools.count(1)
        self.client = httpx.Client(transport=httpx.MockTransport(self.handle))

    def new(self, prefix: str) -> str:
        return f"{prefix}_{next(self.counter)}"

    def posts(self, path: str | None = None) -> list:
        return [c for c in self.calls if c[0] in ("POST", "DELETE") and (path is None or c[1].startswith(path))]

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert request.headers.get("stripe-version"), "every call names its API version"
        path = request.url.path.removeprefix("/v1")
        params = dict(parse_qsl(request.content.decode())) if request.method == "POST" else \
            dict(request.url.params.multi_items())
        idem = request.headers.get("idempotency-key")
        self.calls.append((request.method, path, params, idem))
        if request.method == "POST":
            assert idem, f"POST {path} without an idempotency key"
            if idem in self.replies:
                return self.replies[idem]
        reply = self.route(request.method, path, params)
        if request.method == "POST":
            self.replies[idem] = reply
        return reply

    @staticmethod
    def meta(params: dict, prefix: str = "metadata") -> dict:
        return {m.group(1): v for k, v in params.items() if (m := re.fullmatch(rf"{re.escape(prefix)}\[(\w+)\]", k))}

    def route(self, method: str, path: str, p: dict) -> httpx.Response:
        ok = lambda body: httpx.Response(200, json=body)  # noqa: E731
        missing = httpx.Response(404, json={"error": {"message": "No such object", "code": "resource_missing"}})
        if path == "/products/search":
            found = re.findall(r"metadata\['(\w+)'\]:'([^']*)'", p["query"])
            return ok({"data": [x for x in self.products.values() if all(x["metadata"].get(k) == v for k, v in found)]})
        if path == "/products" and method == "POST":
            pid = self.new("prod")
            self.products[pid] = {"id": pid, "name": p["name"], "description": p.get("description"),
                                  "metadata": self.meta(p)}
            return ok(self.products[pid])
        if m := re.fullmatch(r"/products/(\w+)", path):
            self.products[m.group(1)].update(name=p["name"], description=p.get("description"))
            return ok(self.products[m.group(1)])
        if path == "/prices" and method == "GET":
            key = p.get("lookup_keys[0]")
            return ok({"data": [x for x in self.prices.values() if x["lookup_key"] == key and x["active"]]})
        if path == "/prices":
            pid = self.new("price")
            self.prices[pid] = {"id": pid, "product": p["product"], "unit_amount": int(p["unit_amount"]),
                                "lookup_key": p["lookup_key"], "active": True, "metadata": self.meta(p)}
            return ok(self.prices[pid])
        if path.startswith("/billing_portal/configurations"):
            cid = path.rsplit("/", 1)[1] if path.count("/") == 3 else self.new("bpc")
            self.configs[cid] = p
            return ok({"id": cid})
        if path == "/webhook_endpoints" and method == "GET":
            return ok({"data": list(self.endpoints.values())})
        if path == "/webhook_endpoints":
            wid = self.new("we")
            self.endpoints[wid] = {"id": wid, "url": p["url"], "metadata": self.meta(p)}
            return ok({**self.endpoints[wid], "secret": SIGNING})
        if (m := re.fullmatch(r"/webhook_endpoints/(\w+)", path)) and method == "DELETE":
            self.endpoints.pop(m.group(1), None)
            return ok({"id": m.group(1), "deleted": True})
        if path == "/customers":
            cid = self.new("cus")
            self.customers[cid] = {"id": cid, "email": p.get("email"), "metadata": self.meta(p)}
            return ok(self.customers[cid])
        if m := re.fullmatch(r"/customers/(\w+)", path):
            return ok(self.customers[m.group(1)]) if m.group(1) in self.customers else missing
        if path == "/checkout/sessions":
            sid = f"cs_test_a1B2c3D4e5{next(self.counter)}"  # Stripe's shape: the portal checks it
            self.sessions[sid] = {"id": sid, "url": f"https://checkout.stripe.test/{sid}", "params": p,
                                  "client_reference_id": p.get("client_reference_id"), "metadata": self.meta(p),
                                  "subscription": None, "status": "open"}
            return ok(self.sessions[sid])
        if m := re.fullmatch(r"/checkout/sessions/(\w+)", path):
            return ok(self.sessions[m.group(1)]) if m.group(1) in self.sessions else missing
        if path == "/billing_portal/sessions":
            self.portals.append(p)
            return ok({"id": self.new("bps"), "url": "https://billing.stripe.test/session"})
        if m := re.fullmatch(r"/subscriptions/(\w+)", path):
            return ok(self.subscriptions[m.group(1)]) if m.group(1) in self.subscriptions else missing
        if path == "/invoiceitems":
            self.items.append(p)
            return ok({"id": self.new("ii")})
        return httpx.Response(404, json={"error": {"message": f"unknown {method} {path}"}})

    # What a test does in Stripe's place

    def pay(self, session_id: str, status: str = "active") -> dict:
        """The person pays at Checkout: Stripe makes the subscription the session asked for."""
        session = self.sessions[session_id]
        p = session["params"]
        price = self.prices[p["line_items[0][price]"]]
        sub_id = self.new("sub")
        self.subscriptions[sub_id] = {
            "id": sub_id, "status": status, "customer": p["customer"], "cancel_at_period_end": False,
            "cancel_at": None, "metadata": self.meta(p, "subscription_data[metadata]"),
            "items": {"data": [{"id": self.new("si"), "current_period_end": int(time.time()) + 30 * 86400,
                                "price": {"id": price["id"], "metadata": price["metadata"]}}]}}
        session.update(subscription=sub_id, status="complete")
        return self.subscriptions[sub_id]

    def event(self, kind: str, obj: dict, livemode: bool = False, event_id: str | None = None) -> dict:
        return {"id": event_id or self.new("evt"), "type": kind, "livemode": livemode, "created": int(time.time()),
                "data": {"object": obj}}


def signed(event: dict, secret: str = SIGNING, stamp: int | None = None) -> tuple[bytes, dict]:
    body = json.dumps(event).encode()
    return body, {"Stripe-Signature": sign(body, secret, stamp), "Content-Type": "application/json"}
