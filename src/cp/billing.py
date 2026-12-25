# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Subscriptions in Stripe: the plan catalog as products and prices, checkout, the billing portal and webhooks.

Each organization has its own subscription; the tenant's owner is the one Stripe customer who pays for all of them.
Stripe ids are kept per mode, so a test key and a live key never mix. A webhook only says that something changed:
the subscription is read again from Stripe and its current state is applied, whatever order events arrive in.
"""
import base64
import copy
import hashlib
import json
import logging
import os
import re
import threading
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import urlparse

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from cp.catalog import DEFAULT_PLAN, limit_changes
from cp.core import Core
from cp.stripe import STRIPE_VERSION, SignatureError, Stripe, StripeError, mode_of, verify

LIVE = ("active", "trialing", "past_due")  # a subscription in one of these still pays for its organization
ENDED = {"unpaid": "unpaid", "canceled": "canceled", "incomplete_expired": "canceled"}
EVENTS = ("checkout.session.completed", "customer.subscription.created", "customer.subscription.updated",
          "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed")
EVENTS_KEPT, EVENT_DAYS = 5000, 30
CHECKOUT_HOURS = 23  # an open checkout this young is offered again instead of a new one
HEAL_HOURS = 24  # the old signing secret still counts this long after the endpoint is made anew
INVOICES_KEPT = 5000
RENEWAL_DAYS = 7  # the renewal reminder goes out this many days before a paid plan renews
WEBHOOK_BYTES = 1 << 20  # a Stripe event is a few kilobytes: anything over 1 MB is refused unread
SESSION_ID = re.compile(r"^cs_(test|live)_[A-Za-z0-9]{10,}$")
ROLLBACK = ("orgs", "subscriptions", "checkouts", "billing_invoices", "tenants")  # what a webhook may change
log = logging.getLogger("cp")


def now() -> datetime:
    return datetime.now(UTC)


def stamp(when: datetime | None = None) -> str:
    return (when or now()).isoformat(timespec="seconds")


def unix(value) -> str | None:
    return stamp(datetime.fromtimestamp(int(value), UTC)) if value else None


def day(iso: str | None) -> str:
    when = datetime.fromisoformat(iso) if iso else now()
    return f"{when.day} {when.strftime('%B %Y')}"


def money(cents: int, currency: str = "usd") -> str:
    return f"${cents / 100:,.2f}" if currency == "usd" else f"{cents / 100:,.2f} {currency.upper()}"


def monthly(plan: dict) -> str:
    return f"{money(int(plan['price']) * 100)} a month" if plan["price"] else "free"


def ref(value) -> str | None:
    """An id Stripe sends either as a string or as the expanded object."""
    return value.get("id") if isinstance(value, dict) else value


class Overage(BaseModel):
    month: str | None = Field(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")


class Billing:
    def __init__(self, core: Core):
        self.core, self.store, self.plans = core, core.store, core.plans
        self.issuer = core.settings.issuer
        session_secret = core.auth.secret if core.auth else os.urandom(32).hex()
        if core.settings.secret_key:
            key = core.settings.secret_key.encode()
        else:  # no CP_SECRET_KEY: a key derived from the session secret, so the signing secret is never in clear
            raw = HKDF(hashes.SHA256(), 32, None, b"cp-stripe-webhook-v1").derive(session_secret.encode())
            key = base64.urlsafe_b64encode(raw)
        self.fernet = Fernet(key)

    # Settings

    @property
    def key(self) -> str | None:
        return self.core.settings.stripe_key

    @property
    def configured(self) -> bool:
        return bool(self.key)

    @property
    def mode(self) -> str:
        return mode_of(self.key or "")

    @property
    def env_secret(self) -> str | None:
        return os.environ.get("CP_STRIPE_WEBHOOK_SECRET")

    @property
    def base_url(self) -> str:
        auth = self.core.auth
        base = auth.base_url if auth and auth.enabled else os.environ.get("CP_BASE_URL", "")
        return (base or "").rstrip("/")

    def webhook_url(self) -> str | None:
        """Where Stripe calls back; none for a base address Stripe cannot reach (dev, e2e)."""
        parsed = urlparse(self.base_url)
        if parsed.scheme != "https" or parsed.hostname in (None, "localhost", "127.0.0.1", "::1"):
            return None
        return f"{self.base_url}/api/public/stripe/webhook"

    def stripe(self) -> Stripe:
        if not self.key:
            raise HTTPException(503, "payments are not available yet")
        return Stripe(self.key, self.core.settings.stripe_client)

    def state(self) -> dict:
        held = self.store.data["stripe"].setdefault(self.mode, {})
        for name, empty in (("plans", {}), ("prices", {}), ("webhook", None), ("previous", None),
                            ("portal_config", None), ("portal_hash", None), ("last_event_at", None)):
            held.setdefault(name, empty)
        return held

    def seal(self, value: str) -> str:
        return self.fernet.encrypt(value.encode()).decode()

    def unseal(self, value: str | None) -> str | None:
        try:
            return self.fernet.decrypt(value.encode()).decode() if value else None
        except (InvalidToken, ValueError):
            return None

    # The catalog in Stripe

    def offered(self, pid: str) -> bool:
        plan = self.plans.get(pid)
        return bool(plan and plan.get("enabled", True) and plan.get("public", True))

    def subscribers(self, pid: str) -> int:
        return sum(r["plan_id"] == pid and self.live(r) for r in self.store.data["orgs"].values())

    def sync(self) -> dict:
        """Products, prices, the portal configuration and the webhook endpoint; doing it again changes nothing."""
        s, st = self.stripe(), self.state()
        for pid, plan in self.plans.items():
            if plan["price"] <= 0 or not (plan.get("enabled", True) or self.subscribers(pid)):
                continue
            held = st["plans"].setdefault(pid, {})
            name, about = f"Context Gateway {plan['name']}", plan.get("description") or plan["name"]
            if not held.get("product"):
                query = f"metadata['cp']:'{self.issuer}' AND metadata['plan']:'{pid}'"
                found = s.get("/products/search", {"query": query}).get("data") or []
                product = found[0] if found else s.post("/products", {
                    "name": name, "description": about, "metadata": {"cp": self.issuer, "plan": pid}},
                    f"product-{self.issuer}-{pid}")
                held.update(product=product["id"], name=product.get("name"), description=product.get("description"))
            if (held.get("name"), held.get("description")) != (name, about):
                change = hashlib.sha256(f"{name}\0{about}".encode()).hexdigest()[:12]
                s.post(f"/products/{held['product']}", {"name": name, "description": about},
                       f"product-{self.issuer}-{pid}-{change}")
                held.update(name=name, description=about)
            amount = int(plan["price"]) * 100
            if held.get("amount") != amount or not held.get("price"):
                lookup = f"cx-{self.issuer}-{pid}-{amount}-usd-month"
                found = s.get("/prices", {"lookup_keys": [lookup], "active": True}).get("data") or []
                price = found[0] if found else s.post("/prices", {
                    "product": held["product"], "unit_amount": amount, "currency": "usd",
                    "recurring": {"interval": "month"}, "lookup_key": lookup, "metadata": {"plan": pid}},
                    f"price-{lookup}")
                held.update(price=price["id"], amount=amount, lookup_key=lookup)
            st["prices"][held["price"]] = pid  # older prices stay mapped: their subscribers keep them
            held["synced_at"] = stamp()
        self.portal_configuration(s, st)
        self.store.save()
        self.ensure_webhook(s, st)
        self.store.save()
        return self.status()

    def portal_configuration(self, s: Stripe, st: dict) -> None:
        products = [{"product": st["plans"][pid]["product"], "prices": [st["plans"][pid]["price"]]}
                    for pid in sorted(self.plans, key=lambda p: self.plans[p].get("order", 0))
                    if self.offered(pid) and self.plans[pid]["price"] > 0 and st["plans"].get(pid, {}).get("price")]
        update = {"enabled": bool(products)}
        if products:
            update |= {"default_allowed_updates": ["price"], "proration_behavior": "always_invoice",
                       "products": products,
                       "schedule_at_period_end": {"conditions": [{"type": "decreasing_item_amount"}]}}
        params = {
            "business_profile": {"headline": "Context Gateway Control"},
            "features": {
                "customer_update": {"enabled": True, "allowed_updates": ["email", "address", "name"]},
                "invoice_history": {"enabled": True},
                "payment_method_update": {"enabled": True},
                "subscription_cancel": {"enabled": True, "mode": "at_period_end",
                                        "cancellation_reason": {"enabled": True,
                                                                "options": ["too_expensive", "unused", "other"]}},
                "subscription_update": update,
            },
            "metadata": {"cp": self.issuer},
        }
        digest = hashlib.sha256(json.dumps(params, sort_keys=True).encode()).hexdigest()[:16]
        if st["portal_config"] and st["portal_hash"] == digest:
            return
        path = f"/billing_portal/configurations/{st['portal_config']}" if st["portal_config"] else \
            "/billing_portal/configurations"
        made = s.post(path, params, f"portal-{self.issuer}-{self.mode}-{digest}")
        st["portal_config"], st["portal_hash"] = made["id"], digest

    def ensure_webhook(self, s: Stripe, st: dict) -> None:
        """Our endpoint in Stripe, made once; one whose signing secret we no longer hold is made anew."""
        url = self.webhook_url()
        if self.env_secret or not url:
            return
        listed = s.get("/webhook_endpoints", {"limit": 100}).get("data") or []
        mine = [e for e in listed if e.get("url") == url and (e.get("metadata") or {}).get("cp") == self.issuer]
        held = st["webhook"] or {}
        if any(e["id"] == held.get("id") for e in mine) and self.unseal(held.get("secret")):
            return
        for stale in mine:
            s.delete(f"/webhook_endpoints/{stale['id']}")
        made = s.post("/webhook_endpoints", {
            "url": url, "enabled_events": list(EVENTS), "api_version": STRIPE_VERSION,
            "metadata": {"cp": self.issuer}, "description": "Context Gateway Control"},
            f"webhook-{self.issuer}-{self.mode}-{uuid.uuid4().hex}")
        if self.unseal(held.get("secret")):
            st["previous"] = {"secret": held["secret"], "until": stamp(now() + timedelta(hours=HEAL_HOURS))}
        st["webhook"] = {"id": made["id"], "url": url, "secret": self.seal(made["secret"]),
                         "api_version": STRIPE_VERSION, "mode": self.mode, "created": stamp()}
        self.core.audit("stripe.webhook", made["id"], url)

    def secrets(self) -> list[str]:
        if self.env_secret:
            return [self.env_secret]
        st = self.state()
        found = [self.unseal((st["webhook"] or {}).get("secret"))]
        previous = st["previous"] or {}
        if previous.get("until", "") > stamp():
            found.append(self.unseal(previous.get("secret")))
        return [s for s in found if s]

    def status(self) -> dict:
        """What the operator console shows: never a key or a secret."""
        if not self.configured:
            return {"configured": False, "mode": None, "webhook": None, "plans": {}, "portal_config": None,
                    "last_event_at": None}
        st = self.state()
        held = st["webhook"] or {}
        if self.env_secret:
            webhook = {"id": None, "url": self.webhook_url(), "ok": True, "source": "env"}
        else:
            webhook = {"id": held.get("id"), "url": held.get("url") or self.webhook_url(),
                       "ok": bool(self.unseal(held.get("secret"))), "source": "registered"}
        plans = {pid: {k: p.get(k) for k in ("product", "price", "amount", "synced_at")} for pid, p in
                 st["plans"].items()}
        return {"configured": True, "mode": self.mode, "webhook": webhook, "plans": plans,
                "portal_config": st["portal_config"], "last_event_at": st["last_event_at"]}

    # Customers and their sessions

    def live(self, record: dict) -> bool:
        billing = record.get("billing") or {}
        return billing.get("status") in LIVE and bool(billing.get("subscription")) and not record.get("hidden")

    def customer_of(self, tid: str) -> str | None:
        return self.store.data["tenants"].get(tid, {}).get("stripe_customers", {}).get(self.mode)

    def customer(self, s: Stripe, tid: str) -> str:
        """The tenant's one customer in this mode: the one a manual invoice made, else a new one."""
        tenant = self.store.data["tenants"][tid]
        ids = tenant.setdefault("stripe_customers", {})
        if ids.get(self.mode):
            return ids[self.mode]
        if legacy := tenant.get("stripe_customer"):
            try:
                if not s.get(f"/customers/{legacy}").get("deleted"):
                    ids[self.mode] = legacy
                    return legacy
            except StripeError as e:
                if e.status != 404:
                    raise
        owner = tenant.get("owner") or {}
        made = s.post("/customers", {
            "email": tenant.get("email"), "name": owner.get("name") or tenant.get("name"),
            "metadata": {"tenant": tid, "gateway": tenant.get("gateway"), "cp": self.issuer}},
            f"customer-{self.issuer}-{tid}-{self.mode}")
        with self.store.lock:
            ids[self.mode] = made["id"]
            tenant.setdefault("stripe_customer", made["id"])  # manual invoices go to the same customer
            self.store.save()
        return made["id"]

    def price_of(self, pid: str) -> str:
        price = self.state()["plans"].get(pid, {}).get("price")
        if not price:
            raise HTTPException(409, "this plan cannot be bought yet: try again later")
        return price

    def checkout(self, key: str, pid: str, nonce: str | None = None) -> dict:
        record = self.store.data["orgs"][key]
        if pid not in self.plans or not self.offered(pid):
            raise HTTPException(400, "this plan is not offered")
        if self.plans[pid]["price"] <= 0:
            raise HTTPException(400, f"the {self.plans[pid]['name']} plan needs no payment")
        if self.live(record):
            raise HTTPException(409, "this organization already pays for a plan: change it instead")
        s = self.stripe()
        price = self.price_of(pid)
        held = self.store.data["checkouts"].get(key)
        if held and held["plan"] == pid and held["mode"] == self.mode and held.get("state") == "open" \
                and held["created"] > stamp(now() - timedelta(hours=CHECKOUT_HOURS)):
            return {"url": held["url"]}
        meta = {"org_key": key, "org_id": record["org_id"], "tenant": record["tenant"], "gateway": record["gateway"],
                "plan": pid, "cp": self.issuer}
        made = s.post("/checkout/sessions", {
            "mode": "subscription", "customer": self.customer(s, record["tenant"]),
            "line_items": [{"price": price, "quantity": 1}], "client_reference_id": key,
            "subscription_data": {"metadata": meta}, "metadata": meta,
            "success_url": f"{self.base_url}/account/orgs/{key}?checkout={{CHECKOUT_SESSION_ID}}",
            "cancel_url": f"{self.base_url}/account/plans?org={key}",
            "automatic_tax": {"enabled": False}, "billing_address_collection": "auto",
            "allow_promotion_codes": False},
            f"checkout-{key}-{pid}-{nonce or uuid.uuid4().hex}")
        with self.store.lock:
            self.store.data["checkouts"][key] = {"id": made["id"], "url": made["url"], "plan": pid,
                                                 "mode": self.mode, "created": stamp(), "state": "open"}
            self.store.save()
        self.core.audit("billing.checkout", key, pid)
        return {"url": made["url"]}

    def change(self, key: str, pid: str) -> dict:
        """A billing portal page that confirms the new plan, or the cancellation when the plan is free."""
        record = self.store.data["orgs"][key]
        if not self.live(record):
            raise HTTPException(409, "this organization has no paid plan yet: pick one first")
        if pid == record["plan_id"]:
            raise HTTPException(409, "this organization is already on that plan")
        s, sub_id = self.stripe(), record["billing"]["subscription"]
        held = self.store.data["subscriptions"].get(sub_id) or {}
        if pid == DEFAULT_PLAN:
            flow = {"type": "subscription_cancel", "subscription_cancel": {"subscription": sub_id}}
        else:
            if pid not in self.plans or not self.offered(pid) or self.plans[pid]["price"] <= 0:
                raise HTTPException(400, "this plan is not offered")
            flow = {"type": "subscription_update_confirm", "subscription_update_confirm": {
                "subscription": sub_id, "items": [{"id": held.get("item"), "price": self.price_of(pid),
                                                    "quantity": 1}]}}
        back = f"{self.base_url}/account/orgs/{key}"
        flow["after_completion"] = {"type": "redirect", "redirect": {"return_url": back}}
        params = {"customer": held.get("customer") or self.customer(s, record["tenant"]), "return_url": back,
                  "flow_data": flow}
        if self.state()["portal_config"]:
            params["configuration"] = self.state()["portal_config"]
        made = s.post("/billing_portal/sessions", params, f"change-{key}-{pid}-{uuid.uuid4().hex}")
        self.core.audit("billing.change", key, pid)
        return {"url": made["url"]}

    def portal(self, tid: str, return_to: str) -> dict:
        customer = self.customer_of(tid) or self.store.data["tenants"].get(tid, {}).get("stripe_customer")
        if not customer:
            raise HTTPException(409, "there is nothing to bill yet: pick a paid plan first")
        params = {"customer": customer, "return_url": f"{self.base_url}{return_to}"}
        if self.state()["portal_config"]:
            params["configuration"] = self.state()["portal_config"]
        return {"url": self.stripe().post("/billing_portal/sessions", params, f"portal-{uuid.uuid4().hex}")["url"]}

    def returned(self, key: str, session_id: str) -> None:
        """The page Checkout returns to applies the subscription itself, before the webhook may have come."""
        if not SESSION_ID.match(session_id):
            raise HTTPException(404, "that checkout was not found")
        try:
            session = self.stripe().get(f"/checkout/sessions/{session_id}")
            if session.get("client_reference_id") != key or (session.get("metadata") or {}).get("cp") != self.issuer:
                raise HTTPException(404, "that checkout was not found")
            sub_id = ref(session.get("subscription"))
            sub = self.fetch(sub_id) if sub_id and key in self.store.data["orgs"] else None
        except StripeError as e:
            raise HTTPException(404 if e.status == 404 else 502, "that checkout was not found") from None
        later: list = []
        with self.store.lock:  # Stripe is asked above and the gateway after: the lock only covers the change
            self.completed(session, sub, later)
            self.store.save()
        self.run(later)

    # What Stripe tells us

    def fetch(self, sub_id: str) -> dict:
        return self.stripe().get(f"/subscriptions/{sub_id}")

    def completed(self, session: dict, sub: dict | None = None, later: list | None = None) -> str:
        key, sub_id = session.get("client_reference_id"), ref(session.get("subscription"))
        if key in self.store.data["checkouts"]:
            self.store.data["checkouts"][key]["state"] = "complete"
        if not sub_id or key not in self.store.data["orgs"]:
            return "ignored"
        self.store.data["subscriptions"].setdefault(sub_id, {})["org_key"] = key
        return self.apply(sub if sub is not None else self.fetch(sub_id), later=later)

    def run(self, later: list) -> None:
        """The gateway pushes an applied change left for after the store's lock is released."""
        for job in later:
            try:
                job()
            except Exception:
                log.exception("a push after a billing change failed; the next poll retries it")

    def apply(self, sub: dict, ended: str | None = None, later: list | None = None) -> str:
        """Set the organization's plan and billing from the subscription as Stripe has it now."""
        meta = sub.get("metadata") or {}
        if meta.get("cp") != self.issuer:
            return "ignored"
        held = self.store.data["subscriptions"].setdefault(sub["id"], {})
        key = meta.get("org_key") or held.get("org_key")
        record = self.store.data["orgs"].get(key or "")
        if record is None or record.get("hidden"):  # a tenant's root is never billed: its subscription is ignored
            return "ignored"
        item = ((sub.get("items") or {}).get("data") or [{}])[0]
        price = item.get("price") or {}
        pid = self.state()["prices"].get(price.get("id")) or (price.get("metadata") or {}).get("plan") \
            or meta.get("plan")
        status = ended or sub.get("status")
        period_end = unix(item.get("current_period_end") or sub.get("current_period_end"))
        held.update(org_key=key, status=status, plan=pid, price=price.get("id"), item=item.get("id"),
                    customer=ref(sub.get("customer")), mode=self.mode, updated=stamp())
        billing = dict(record.get("billing") or {})
        if billing.get("subscription") not in (None, sub["id"]) and billing.get("status") in LIVE \
                and status not in (*LIVE, "incomplete"):
            return "stale"  # an older subscription that ends leaves the one that replaced it alone
        before = (record["plan_id"], dict(billing))
        if status in ("active", "trialing") and pid in self.plans:
            record["plan_id"] = pid
        elif status in ENDED:
            record["plan_id"] = DEFAULT_PLAN
        shown = ENDED.get(status, status)
        ending = unix(sub.get("cancel_at")) or (period_end if sub.get("cancel_at_period_end") else None)
        billing.update(status=shown, subscription=sub["id"], renews_at=period_end if status in LIVE and not ending
                       else None, cancel_at=ending if status in LIVE else None,
                       manager=(self.store.data["tenants"].get(record["tenant"], {}).get("owner") or {}).get(
                           "user_id"), since=billing.get("since") or stamp())
        if status == "past_due":
            billing["past_due_since"] = billing.get("past_due_since") or stamp()
        else:
            billing.pop("past_due_since", None)
        record["billing"] = billing
        if (record["plan_id"], billing) == before:
            return "unchanged"
        if later is None:
            self.push(record)
        else:
            later.append(lambda: self.push(record))
        self.core.audit(f"billing.{shown}", key, f"{record['plan_id']} ({sub['id']})")
        if record["plan_id"] != before[0]:
            self.plan_mail(record, before[0], before[1])
        elif status in LIVE:
            self.renewal_mail(record, before[1])
        return shown

    def push(self, record: dict) -> None:
        """Send the organization to its gateway; a failure is retried after the next poll, not by Stripe."""
        try:
            self.core.push(record)
        except HTTPException as e:
            with self.store.lock:
                record["synced"], record["error"] = False, str(e.detail)
                self.store.save()

    def plan_mail(self, record: dict, old_id: str, was: dict) -> None:
        """A subscription that started, ended, or moved the organization to another plan."""
        old, new = self.plans.get(old_id) or self.plans[DEFAULT_PLAN], self.plans[record["plan_id"]]
        billing, tid = record["billing"], record["tenant"]
        plans_url = f"{self.base_url}/account/plans?org={record['gateway']}:{record['org_id']}"
        if billing["status"] == "unpaid":
            return  # the payment-failed mail already says the plan is back to the free one
        if billing["status"] == "canceled":
            self.core.tell(tid, "subscription-ended", org_name=record["name"], plan=old["name"],
                           next_plan=new["name"], plans_url=plans_url, limits=limit_changes(old, new))
        elif was.get("status") not in LIVE:
            renews = billing.get("renews_at")
            self.core.tell(tid, "subscription-started", org_name=record["name"], plan=new["name"],
                           price=monthly(new), renews=day(renews) if renews else "", plans_url=plans_url,
                           limits=limit_changes(old, new))
        else:
            self.core.tell(tid, "plan-changed", tenant_name=record["name"], plan=new["name"], old_plan=old["name"],
                           price=monthly(new), effective="now", plans_url=plans_url, limits=limit_changes(old, new))

    def renewal_mail(self, record: dict, was: dict) -> None:
        """A paid plan set to end with its period, or set to renew again."""
        billing, plan = record["billing"], self.plans[record["plan_id"]]
        if billing.get("cancel_at") and not was.get("cancel_at"):
            self.core.tell(record["tenant"], "subscription-cancelled", org_name=record["name"], plan=plan["name"],
                           ends=day(billing["cancel_at"]), next_plan=self.plans[DEFAULT_PLAN]["name"],
                           billing_url=f"{self.base_url}/account/billing")
        elif was.get("cancel_at") and not billing.get("cancel_at") and billing.get("renews_at"):
            self.core.tell(record["tenant"], "subscription-resumed", org_name=record["name"], plan=plan["name"],
                           price=monthly(plan), renews=day(billing["renews_at"]),
                           billing_url=f"{self.base_url}/account/billing")

    def reminders(self) -> None:
        """A reminder a few days before a paid plan renews, once for each renewal."""
        if not self.configured:
            return
        start, soon, told = stamp(), stamp(now() + timedelta(days=RENEWAL_DAYS)), False
        with self.store.lock:
            for record in self.store.data["orgs"].values():
                billing, plan = record.get("billing") or {}, self.plans.get(record["plan_id"]) or {}
                when, sub = billing.get("renews_at"), self.store.data["subscriptions"].get(billing.get("subscription"))
                if billing.get("status") != "active" or not self.live(record) or not plan.get("price") or not when \
                        or not start < when <= soon or billing.get("reminded") == when \
                        or (sub or {}).get("mode") != self.mode:
                    continue
                billing["reminded"], told = when, True
                self.core.tell(record["tenant"], "renewal-upcoming", org_name=record["name"], plan=plan["name"],
                               amount=money(int(plan["price"]) * 100), renews=day(when),
                               billing_url=f"{self.base_url}/account/billing")
            if told:
                self.store.save()

    def subscription_of(self, event: dict) -> str | None:
        """The subscription an event is about, if it is one we read back from Stripe."""
        kind, obj = event.get("type", ""), (event.get("data") or {}).get("object") or {}
        if kind == "checkout.session.completed":
            return ref(obj.get("subscription")) if (obj.get("metadata") or {}).get("cp") == self.issuer else None
        if kind.startswith("customer.subscription.") and kind in EVENTS:
            return obj.get("id")
        if kind in ("invoice.paid", "invoice.payment_failed"):
            details = (obj.get("parent") or {}).get("subscription_details") or {}
            return ref(obj.get("subscription")) or ref(details.get("subscription"))
        return None

    def gather(self, event: dict) -> dict | None:
        """What the event needs from Stripe, read before the store is locked."""
        sub_id = self.subscription_of(event)
        return self.fetch(sub_id) if sub_id else None

    def handle(self, event: dict, sub: dict | None = None, later: list | None = None) -> str:
        """Apply an event, with its subscription as `gather` read it; a missing one is read here."""
        kind, obj = event.get("type", ""), (event.get("data") or {}).get("object") or {}
        sub_id = self.subscription_of(event)
        if sub is None and sub_id:
            sub = self.fetch(sub_id)
        if kind == "checkout.session.completed":
            return self.completed(obj, sub, later) if (obj.get("metadata") or {}).get("cp") == self.issuer \
                else "ignored"
        if kind.startswith("customer.subscription.") and kind in EVENTS:
            return self.apply(sub, later=later)
        if kind in ("invoice.paid", "invoice.payment_failed"):
            if not sub_id:
                return "ignored"  # a manual invoice: the operator's own
            if (sub.get("metadata") or {}).get("cp") != self.issuer:
                return "ignored"
            final = kind == "invoice.payment_failed" and obj.get("next_payment_attempt") is None
            result = self.apply(sub, "unpaid" if final else None, later)
            key = self.store.data["subscriptions"].get(sub_id, {}).get("org_key")
            record = self.store.data["orgs"].get(key or "")
            if record is None:
                return result
            if kind == "invoice.paid":
                self.keep_invoice(obj, key, record)
                self.core.tell(record["tenant"], "payment-received",
                               amount=money(obj.get("amount_paid") or 0, obj.get("currency") or "usd"),
                               number=obj.get("number") or obj["id"], paid=day(unix(obj.get("created"))),
                               method="your card", receipt_url=obj.get("hosted_invoice_url") or self.base_url)
            else:
                retry = unix(obj.get("next_payment_attempt"))
                self.core.tell(record["tenant"], "payment-failed",
                               amount=money(obj.get("amount_due") or 0, obj.get("currency") or "usd"),
                               number=obj.get("number") or obj["id"], method="your card",
                               retry=day(retry) if retry else "",
                               update_url=f"{self.base_url}/account/billing")
            return result
        return "ignored"

    def keep_invoice(self, obj: dict, key: str, record: dict) -> None:
        kept = self.store.data["billing_invoices"]
        kept[obj["id"]] = {"org_key": key, "tenant": record["tenant"], "number": obj.get("number"),
                           "amount_paid": obj.get("amount_paid") or 0, "currency": obj.get("currency") or "usd",
                           "status": obj.get("status") or "paid", "hosted_invoice_url": obj.get("hosted_invoice_url"),
                           "period_start": unix(obj.get("period_start")), "period_end": unix(obj.get("period_end")),
                           "created": unix(obj.get("created")) or stamp(), "mode": self.mode}
        if len(kept) > INVOICES_KEPT:
            for old in sorted(kept, key=lambda k: kept[k]["created"])[: len(kept) - INVOICES_KEPT]:
                del kept[old]

    def receive(self, payload: bytes, signature: str) -> JSONResponse:
        if not self.configured:
            return JSONResponse({"detail": "billing is not set up"}, status_code=400)
        try:
            verify(payload, signature, self.secrets())
            event = json.loads(payload)
        except (SignatureError, ValueError):
            return JSONResponse({"detail": "the signature does not match"}, status_code=400)
        if bool(event.get("livemode")) != (self.mode == "live"):
            self.store.audit("stripe.mode_mismatch", str(event.get("id")), f"{event.get('type')} in the other mode")
            return JSONResponse({"detail": "this event is from the other Stripe mode"}, status_code=400)
        events = self.store.data["stripe_events"]
        if event.get("id") in events:
            return JSONResponse({"duplicate": True})
        try:
            sub = self.gather(event)  # Stripe is read before the lock and the gateway pushed after it
        except StripeError as e:
            log.warning("stripe event %s not applied: Stripe answered %s", event.get("id"), e.status)
            return JSONResponse({"detail": "Stripe did not answer: send it again"}, status_code=500)
        later: list = []
        with self.store.lock:
            if event.get("id") in events:
                return JSONResponse({"duplicate": True})
            kept = {name: copy.deepcopy(self.store.data[name]) for name in ROLLBACK}
            kept["stripe"] = copy.deepcopy(self.store.data["stripe"])
            try:
                result = self.handle(event, sub, later)
            except Exception as e:  # nothing half applied: roll back and let Stripe send it again
                self.store.data.update(kept)
                try:
                    self.store.save()  # an audit line may have saved part of the change: save the rollback
                except Exception:
                    log.exception("stripe event %s: the rollback was not saved", event.get("id"))
                status = f"Stripe answered {e.status}" if isinstance(e, StripeError) else type(e).__name__
                log.warning("stripe event %s not applied: %s", event.get("id"), status)
                return JSONResponse({"detail": "not applied: send it again"}, status_code=500)
            at = stamp()
            events[event["id"]] = {"type": event.get("type"), "created": event.get("created"), "at": at,
                                   "result": result}
            cutoff = stamp(now() - timedelta(days=EVENT_DAYS))
            for old in [k for k, v in events.items() if v["at"] < cutoff]:
                del events[old]
            for old in list(events)[: max(0, len(events) - EVENTS_KEPT)]:
                del events[old]
            self.state()["last_event_at"] = at
            try:
                self.store.save()
            except Exception:
                events.pop(event["id"], None)
                log.exception("stripe event %s not saved", event.get("id"))
                return JSONResponse({"detail": "not saved: send it again"}, status_code=500)
        self.run(later)
        return JSONResponse({"received": True, "result": result})

    # Usage on the next invoice

    def overage(self, key: str, month: str) -> dict:
        record = self.core.org_record(key)
        if not self.live(record):
            raise HTTPException(409, "this organization has no subscription")
        plan = self.plans[record["plan_id"]]
        searches = sum(r["counts"].get("searches", 0) for r in self.store.data["usage"].values()
                       if r["gateway"] == record["gateway"] and r["org"] == record["org_id"]
                       and r["day"].startswith(month))
        cents = round(searches * plan.get("searches_per_1k_cents", 0) / 1000)
        if not cents:
            raise HTTPException(400, f"no priced usage in {month}")
        with self.store.lock:
            held = self.store.data["subscriptions"].setdefault(record["billing"]["subscription"], {})
            if month in held.get("overage", {}):
                raise HTTPException(409, f"{month} is already on an invoice")
        s = self.stripe()
        item = s.post("/invoiceitems", {
            "customer": held.get("customer") or self.customer(s, record["tenant"]),
            "subscription": record["billing"]["subscription"], "amount": cents, "currency": "usd",
            "description": f"{searches:,} searches, {month}"}, f"overage-{key}-{month}")
        with self.store.lock:
            held.setdefault("overage", {})[month] = {"item": item["id"], "amount": cents, "searches": searches}
            self.store.save()
        self.core.audit("billing.overage", key, f"{month} {cents} cents")
        return {"item": item["id"], "amount": cents, "searches": searches, "month": month}


def mount(app: FastAPI, core: Core) -> None:
    """Add the billing routes to the app and replace its subscription hooks."""
    billing = Billing(core)
    app.state.billing = billing
    app.state.subscribed = lambda key: billing.live(core.store.data["orgs"].get(key) or {})

    def plan_changed(pid: str) -> None:
        if billing.configured:
            try:
                billing.sync()
            except (StripeError, HTTPException) as e:
                log.warning("billing sync after a plan change failed: %s", e)

    app.state.plan_changed = plan_changed
    started = core.auth is not None and core.auth.enabled and core.settings.stripe_client is None
    if billing.configured and started and os.environ.get("CP_STRIPE_SYNC") != "off":
        threading.Thread(target=plan_changed, args=("",), daemon=True, name="stripe-sync").start()

    @app.post("/api/public/stripe/webhook")
    async def stripe_webhook(request: Request):
        size = request.headers.get("content-length") or "0"
        if not size.isdigit() or int(size) > WEBHOOK_BYTES:
            return JSONResponse({"detail": "the event is too large"}, status_code=413)
        payload = bytearray()
        async for chunk in request.stream():
            payload += chunk
            if len(payload) > WEBHOOK_BYTES:
                return JSONResponse({"detail": "the event is too large"}, status_code=413)
        payload = bytes(payload)
        return await run_in_threadpool(billing.receive, payload, request.headers.get("stripe-signature", ""))

    @app.get("/api/billing/stripe")
    def stripe_status():
        return billing.status()

    @app.post("/api/billing/stripe/sync")
    def stripe_sync():
        try:
            out = billing.sync()
        except StripeError as e:
            raise HTTPException(502, f"Stripe refused the sync: {e}") from None
        core.audit("billing.sync", billing.mode)
        return out

    @app.post("/api/billing/orgs/{key}/overage", status_code=201)
    def overage(key: str, body: Overage | None = None):
        month = (body.month if body else None) or now().strftime("%Y-%m")
        try:
            return billing.overage(key, month)
        except StripeError as e:
            raise HTTPException(502, f"Stripe refused the usage: {e}") from None
