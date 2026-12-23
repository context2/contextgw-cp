# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Stripe's REST API: subscriptions, the billing portal, signed webhooks, and the manual monthly invoice."""
import hashlib
import hmac
import time
from urllib.parse import urlencode

import httpx

API = "https://api.stripe.com/v1"
STRIPE_VERSION = "2025-03-31.basil"  # every call and the webhook endpoint use this one API version
TOLERANCE = 300  # seconds a webhook signature stays valid


class StripeError(Exception):
    def __init__(self, message: str, status: int = 502, code: str | None = None):
        super().__init__(message)
        self.status, self.code = status, code


class SignatureError(Exception):
    pass


def form(data: dict, prefix: str = "") -> list[tuple[str, str]]:
    """Stripe's form encoding: nested objects as a[b], lists as a[0], booleans as true or false."""
    out: list[tuple[str, str]] = []
    for key, value in data.items():
        name = f"{prefix}[{key}]" if prefix else str(key)
        if isinstance(value, dict):
            out += form(value, name)
        elif isinstance(value, list | tuple):
            for n, item in enumerate(value):
                out += form(item, f"{name}[{n}]") if isinstance(item, dict) else [(f"{name}[{n}]", scalar(item))]
        elif value is not None:
            out.append((name, scalar(value)))
    return out


def scalar(value) -> str:
    return ("true" if value else "false") if isinstance(value, bool) else str(value)


def mode_of(key: str) -> str:
    return "live" if key.startswith(("sk_live_", "rk_live_")) else "test"


def verify(payload: bytes, header: str, secrets: list[str], tolerance: int = TOLERANCE,
           now: float | None = None) -> None:
    """Check a Stripe-Signature header: any v1 signature made with any of the secrets, within the tolerance."""
    parts = [p.split("=", 1) for p in (header or "").split(",") if "=" in p]
    stamps = [v for k, v in parts if k.strip() == "t"]
    signatures = [v.strip() for k, v in parts if k.strip() == "v1"]
    if not stamps or not signatures or not stamps[0].strip().isdigit():
        raise SignatureError("the signature header is malformed")
    stamp = int(stamps[0])
    if abs((now if now is not None else time.time()) - stamp) > tolerance:
        raise SignatureError("the signature is too old")
    signed = f"{stamp}.".encode() + payload
    for secret in secrets:
        expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
        if any(hmac.compare_digest(expected, s) for s in signatures):
            return
    raise SignatureError("no signature matches")


def sign(payload: bytes, secret: str, stamp: int | None = None) -> str:
    """A Stripe-Signature header for a payload, as Stripe makes it."""
    stamp = int(time.time()) if stamp is None else stamp
    digest = hmac.new(secret.encode(), f"{stamp}.".encode() + payload, hashlib.sha256).hexdigest()
    return f"t={stamp},v1={digest}"


class Stripe:
    def __init__(self, key: str, client: httpx.Client | None = None):
        self.key, self.client = key, client or httpx.Client(timeout=20)
        self.mode = mode_of(key)

    def _send(self, method: str, path: str, **options) -> dict:
        headers = {"Stripe-Version": STRIPE_VERSION, **options.pop("headers", {})}
        try:
            reply = self.client.request(method, f"{API}{path}", auth=(self.key, ""), headers=headers, **options)
        except httpx.HTTPError as e:
            raise StripeError(f"Stripe is unreachable: {type(e).__name__}") from None
        try:
            body = reply.json()
        except ValueError:
            body = {}
        if reply.status_code >= 400:
            error = body.get("error", {}) if isinstance(body, dict) else {}
            raise StripeError(error.get("message") or f"Stripe answered {reply.status_code}", reply.status_code,
                              error.get("code"))
        return body

    def get(self, path: str, params: dict | None = None) -> dict:
        return self._send("GET", path, params=form(params or {}))

    def post(self, path: str, data: dict, idem: str) -> dict:
        return self._send("POST", path, content=urlencode(form(data)),
                          headers={"Idempotency-Key": idem, "Content-Type": "application/x-www-form-urlencoded"})

    def delete(self, path: str) -> dict:
        return self._send("DELETE", path)

    def invoice(self, tenant_id: str, name: str, email: str | None, month: str, lines: list[tuple[str, int]],
                customer: str | None, subject: str | None = None) -> dict:
        """Create and finalize the month's invoice; the idempotency keys make a retry return the same objects."""
        once = subject or tenant_id  # what the invoice is for: the tenant's own organization keeps its old keys
        if customer is None:
            customer = self.post("/customers", {"name": name, "metadata[tenant]": tenant_id,
                                                **({"email": email} if email else {})}, f"customer-{tenant_id}")["id"]
        invoice = self.post("/invoices", {"customer": customer, "collection_method": "send_invoice",
                                          "days_until_due": 14, "auto_advance": "false",
                                          "metadata[tenant]": tenant_id, "metadata[month]": month},
                            f"invoice-{once}-{month}")
        for n, (description, cents) in enumerate(lines):
            self.post("/invoiceitems", {"customer": customer, "invoice": invoice["id"], "amount": cents,
                                        "currency": "usd", "description": description},
                      f"item-{once}-{month}-{n}")
        done = self.post(f"/invoices/{invoice['id']}/finalize", {}, f"finalize-{once}-{month}")
        return {"id": done["id"], "customer": customer, "url": done.get("hosted_invoice_url"), "status": done["status"]}
