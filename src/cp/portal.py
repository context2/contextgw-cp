# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The customer portal: the account pages a person who is not an operator sees.

A person reaches the organizations they own or belong to, as their gateways list them, and nothing else: any other
organization answers 404, so the portal never tells whether it exists. Every reply is built field by field from a
short list, so model, provider and Stripe details never reach a customer.
"""
import hashlib
import threading
import time
from datetime import UTC, datetime

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from cp.auth import COOKIE
from cp.billing import SESSION_ID, day
from cp.catalog import LIMIT_NAMES
from cp.core import Core
from cp.gateway import GatewayError
from cp.idp import IdpError

SCOPE_SECONDS = 30
REFRESH_SECONDS = 5  # a person's gateways are asked again at most this often, even when a page asks for fresh
RETURNS_PER_MINUTE = 10  # checkout returns a person may check with Stripe in a minute
FEATURES = {"intelligence": "Intelligence", "memory": "Memory", "skills": "Skills"}
SKILL_SMART = ("skill_review", "skill_recommendation", "skill_quality", "skill_describe")
USAGE = ("requests", "searches", "reads", "writes", "context_tokens", "intelligence_calls")
NOT_FOUND = "organization not found"
OWNER_ONLY = "Only the owner manages billing."


class PlanPick(BaseModel):
    plan_id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")
    nonce: str | None = Field(None, pattern=r"^[A-Za-z0-9-]{1,64}$")


class PortalBody(BaseModel):
    return_to: str = Field("/account/billing", pattern=r"^/account(/[A-Za-z0-9/:?=&._-]*)?$")
    org: str | None = Field(None, max_length=120)  # the organization picked on the billing page


class DeleteBody(BaseModel):
    confirm: str


def gateway_uid(iss: str, sub: str) -> str:
    """The id a gateway gives the same person: the issuer and subject of their ID token."""
    return "u_" + hashlib.sha256(f"{iss}\0{sub}".encode()).hexdigest()[:24]


def masked(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    name, domain = email.split("@", 1)
    return f"{name[:1]}•••@{domain}"


def limit_rows(limits: dict) -> list[dict]:
    """A plan's limits as a customer reads them, in the catalog's order."""
    return [{"key": k, "label": label, "value": limits[k]} for k, label in LIMIT_NAMES.items() if k in limits]


def mount(app: FastAPI, core: Core) -> None:
    """Add the portal's routes to the app."""
    store, plans = core.store, core.plans
    cache: dict[str, tuple[float, dict]] = {}
    locks: dict[str, threading.Lock] = {}
    guard = threading.Lock()
    returns: dict[str, list[float]] = {}

    def person(request: Request) -> dict:
        user = getattr(request.state, "user", None) or {}
        if user.get("role") != "customer" or not user.get("uid"):
            raise HTTPException(403, "the account pages are for customers")
        return user

    def people_on(gid: str) -> bool:
        known = core.abilities(gid)
        return bool(known.get("people")) or known.get("adapter", 1) >= 3

    def scope(user: dict, fresh: bool = False) -> dict:
        """The organizations this person may see, with how they belong to each; kept for 30 seconds.

        Calls for one person wait for each other, so concurrent pages ask the gateways once.
        """
        with guard:
            lock = locks.setdefault(user["uid"], threading.Lock())
        with lock:
            held = cache.get(user["uid"])
            age = time.monotonic() - held[0] if held else None
            if age is not None and (age < REFRESH_SECONDS or (not fresh and age < SCOPE_SECONDS)):
                return held[1]
            return look(user)

    app.state.scope = scope  # the live stream filters a customer's events with the same scope

    def look(user: dict) -> dict:
        orgs: dict[str, dict] = {}
        homes: list[str] = []
        invitations = 0
        uid = gateway_uid(user.get("iss") or "", user["uid"])
        for tid, tenant in store.data["tenants"].items():  # what the control plane itself knows: the owner match
            owner = tenant.get("owner") or {}
            if owner.get("sub") == user["uid"] and owner.get("iss") in (None, user.get("iss")) \
                    and tenant.get("status") != "deleted":
                homes.append(tid)
                for r in core.orgs_where(tenant=tid):
                    orgs[core.key_of(r["gateway"], r["org_id"])] = {"relation": "owner", "role": "admin"}
        for gid in list(store.data["gateways"]):
            if not people_on(gid):
                continue
            try:
                found = core.gateway(gid).call("GET", f"/people/{uid}")
            except (GatewayError, HTTPException, ValueError):
                continue
            for m in found.get("memberships") or []:
                key = core.key_of(gid, str(m.get("org_id")))
                record = store.data["orgs"].get(key)
                if record and record["status"] != "deleted" and not record.get("hidden"):  # never a tenant's root
                    relation = "owner" if m.get("relation") == "owner" else "member"
                    if orgs.get(key, {}).get("relation") != "owner":
                        orgs[key] = {"relation": relation, "role": m.get("role") or "member"}
            invitations += len(found.get("invites") or [])
            if (home := found.get("home")) and home in store.data["tenants"] and home not in homes:
                homes.append(home)
        for key, how in orgs.items():  # only the owner of the tenant bills: anyone else is a member there
            if how["relation"] == "owner" and store.data["orgs"][key]["tenant"] not in homes:
                how["relation"] = "member"
        out = {"orgs": orgs, "homes": homes, "uid": uid, "invitations": invitations}
        cache[user["uid"]] = (time.monotonic(), out)
        return out

    def allowed(request: Request, key: str, owner: bool = False) -> tuple[dict, dict, dict]:
        user = person(request)
        found = scope(user)
        how = found["orgs"].get(key)
        if how is None or key not in store.data["orgs"] or store.data["orgs"][key].get("hidden"):
            raise HTTPException(404, NOT_FOUND)
        if owner and how["relation"] != "owner":
            raise HTTPException(403, OWNER_ONLY)
        return user, found, how

    def billing():
        return app.state.billing

    def today_used(record: dict) -> dict:
        today = datetime.now(UTC).strftime("%Y-%m-%d")
        row = store.data["usage"].get(f"{record['gateway']}|{record['org_id']}|{today}") or {}
        return {k: int(row.get("counts", {}).get(k, 0)) for k in USAGE}

    def month_used(record: dict) -> dict:
        month, total = datetime.now(UTC).strftime("%Y-%m"), dict.fromkeys(USAGE, 0)
        for row in store.data["usage"].values():
            if row["gateway"] == record["gateway"] and row["org"] == record["org_id"] and row["day"].startswith(month):
                for k in USAGE:
                    total[k] += int(row["counts"].get(k, 0))
        return total

    def live(record: dict) -> dict:
        try:
            out = core.gateway(record["gateway"]).call("GET", f"/orgs/{record['org_id']}/usage")
        except (GatewayError, HTTPException):
            return {}
        return {"gauges": {k: int(v) for k, v in (out.get("gauges") or {}).items() if k in LIMIT_NAMES},
                "today": {k: int(v) for k, v in (out.get("today") or {}).items() if k in USAGE}}

    def plan_card(pid: str) -> dict:
        plan = plans.get(pid) or {"name": pid, "price": 0}
        return {"id": pid, "name": plan["name"], "price": int(plan["price"]) * 100,
                "currency": plan.get("currency", "usd")}

    def card(key: str, how: dict, gauges: dict | None = None) -> dict:
        """An organization as a customer sees it."""
        record = store.data["orgs"][key]
        limits = core.plan_of(record)["limits"]
        state = record.get("billing") or {}
        tenant = store.data["tenants"].get(record["tenant"], {})
        gauges = gauges or {}
        return {
            "key": key, "org_id": record["org_id"], "name": record["name"],
            "tenant": record["tenant"], "relation": how["relation"], "role": how["role"],
            "status": record["status"], "plan": plan_card(record["plan_id"]),
            "offered": billing().offered(record["plan_id"]),
            "billing": {"status": state.get("status") or "none", "renews_at": state.get("renews_at"),
                        "cancel_at": state.get("cancel_at"), "manager_email": masked(tenant.get("email")),
                        "owner_name": (tenant.get("owner") or {}).get("name")},
            "usage_hint": {"spaces": [gauges.get("spaces"), limits.get("spaces")],
                           "documents": [gauges.get("documents"), limits.get("documents")],
                           "skills": [gauges.get("skills"), limits.get("skills")],
                           "searches_today": [today_used(record)["searches"], limits.get("searches_per_day")]},
        }

    def customer_plan(pid: str) -> dict:
        plan = plans[pid]
        limits, features = plan["limits"], plan.get("features") or {}
        highlights = plan.get("highlights") or [
            f"{limits.get('spaces', 0):,} {'space' if limits.get('spaces') == 1 else 'spaces'}",
            f"{limits.get('searches_per_day', 0):,} searches a day",
            *(["Intelligence"] if features.get("intelligence") else [])]
        return {
            **plan_card(pid), "interval": "month", "order": plan.get("order", 0),
            "description": plan.get("description") or "", "highlights": list(highlights)[:6],
            "limits": limit_rows(limits),
            "features": [{"key": k, "label": label, "on": bool(features.get(k))} for k, label in FEATURES.items()] + [
                {"key": "playground_insights", "label": "Playground insights", "on": (
                    features.get("intelligence_features") or {}).get("playground_insights") is not False},
                {"key": "skills_smart", "label": "Skill insights", "on": bool(
                    features.get("skills") and features.get("intelligence") and any(
                        (features.get("intelligence_features") or {}).get(k) is not False for k in SKILL_SMART))}],
        }

    def members_of(record: dict, how: dict) -> list[dict]:
        """The organization's people as its gateway lists them, read only; emails masked except for the owner."""
        if not people_on(record["gateway"]):
            return []
        try:
            rows = core.gateway(record["gateway"]).call("GET", "/tenants").get("tenants") or []
        except (GatewayError, HTTPException, ValueError):
            return []
        row = next((r for r in rows if r.get("org_id") == record["tenant"]), None) or {}
        shown = (lambda e: e) if how["relation"] == "owner" else masked
        return [{**{k: m.get(k) for k in ("name", "role", "relation", "joined_at")}, "email": shown(m.get("email"))}
                for m in row.get("members") or [] if m.get("org") == record["org_id"] or m.get("relation") == "owner"]

    def invoices_for(keys: set[str]) -> list[dict]:
        rows = []
        for iid, inv in store.data["billing_invoices"].items():
            if inv["org_key"] in keys and not (store.data["orgs"].get(inv["org_key"]) or {}).get("hidden"):
                record = store.data["orgs"].get(inv["org_key"]) or {}
                rows.append({"id": iid, "number": inv.get("number"), "org_key": inv["org_key"],
                             "org_name": record.get("name") or inv["org_key"], "amount": inv["amount_paid"],
                             "currency": inv["currency"], "status": inv["status"], "url": inv["hosted_invoice_url"],
                             "period_start": inv["period_start"], "period_end": inv["period_end"],
                             "created": inv["created"]})
        return sorted(rows, key=lambda r: r["created"] or "", reverse=True)

    def owned(found: dict) -> set[str]:
        return {k for k, how in found["orgs"].items() if how["relation"] == "owner"}

    @app.get("/api/account")
    def account(request: Request):
        user = person(request)
        found = scope(user)
        home = next(iter(found["homes"]), None)
        cards = sorted((card(k, how) for k, how in found["orgs"].items()),
                       key=lambda c: (c["relation"] != "owner", c["name"].lower()))
        return {"person": {"name": user.get("name"), "email": user.get("email")},
                "tenant": {"tenant_id": home, "status": "ready" if home else "setting_up"},
                "orgs": cards, "invitations": found["invitations"], "console_url": core.mailer.settings.console_url,
                "billing": {"enabled": billing().configured, "test_mode": billing().mode == "test"}}

    @app.get("/api/account/plans")
    def account_plans(request: Request):
        person(request)
        shown = [customer_plan(pid) for pid in plans if billing().offered(pid)]
        return {"plans": sorted(shown, key=lambda p: (p["order"], p["price"])),
                "test_mode": billing().configured and billing().mode == "test"}

    @app.get("/api/account/orgs/{key}")
    def account_org(request: Request, key: str):
        _, found, how = allowed(request, key)
        record = store.data["orgs"][key]
        now = live(record)
        out = card(key, how, now.get("gauges"))
        limits = core.plan_of(record)["limits"]
        today = {**today_used(record), **now.get("today", {})}
        out |= {"usage": {"today": today, "month": month_used(record), "gauges": now.get("gauges", {})},
                "limits": limit_rows(limits),
                "members": members_of(record, how),
                "invoices": invoices_for({key}) if how["relation"] == "owner" else []}
        return out

    @app.post("/api/account/orgs/{key}/checkout")
    def account_checkout(request: Request, key: str, body: PlanPick):
        allowed(request, key, owner=True)
        return billing().checkout(key, body.plan_id, body.nonce)

    @app.post("/api/account/orgs/{key}/change")
    def account_change(request: Request, key: str, body: PlanPick):
        allowed(request, key, owner=True)
        return billing().change(key, body.plan_id)

    @app.get("/api/account/checkout/{session_id}")
    def account_returned(request: Request, session_id: str, org: str):
        if not SESSION_ID.match(session_id):
            raise HTTPException(404, "that checkout was not found")
        user, _, how = allowed(request, org, owner=True)
        now = time.monotonic()
        with guard:
            recent = [t for t in returns.get(user["uid"], []) if now - t < 60]
            if len(recent) >= RETURNS_PER_MINUTE:
                raise HTTPException(429, "too many tries: wait a minute and try again")
            returns[user["uid"]] = [*recent, now]
        billing().returned(org, session_id)
        return card(org, how)

    @app.post("/api/account/portal")
    def account_portal(request: Request, body: PortalBody | None = None):
        user = person(request)
        found = scope(user)
        picked = (body or PortalBody()).org
        if picked is not None and picked not in owned(found):
            raise HTTPException(403, OWNER_ONLY)
        tenants = {store.data["orgs"][k]["tenant"] for k in ([picked] if picked else owned(found))}
        if not tenants:
            raise HTTPException(403, OWNER_ONLY)
        tid = next((t for t in found["homes"] if t in tenants), None) or min(tenants)
        return billing().portal(tid, (body or PortalBody()).return_to)

    @app.get("/api/account/invoices")
    def account_invoices(request: Request, org: str | None = None):
        mine = owned(scope(person(request)))
        if not mine or (org is not None and org not in mine):
            raise HTTPException(403, OWNER_ONLY)
        return {"invoices": invoices_for({org} if org else mine)}

    @app.delete("/api/account")
    def delete_account(request: Request, body: DeleteBody):
        user = person(request)
        found = scope(user, fresh=True)
        home = next(iter(found["homes"]), None)
        if not home or body.confirm != home:
            raise HTTPException(400, "type your account ID to confirm")
        tenant = store.data["tenants"][home]
        owner = tenant.get("owner") or {}
        owns = bool(user.get("iss")) and owner.get("sub") == user["uid"] and owner.get("iss") == user.get("iss")
        mine = [k for k in owned(found) if store.data["orgs"][k]["tenant"] == home] if owns else []
        if any(billing().live(store.data["orgs"][k]) for k in mine):
            raise HTTPException(409, "cancel your paid plans first")
        gid = tenant["gateway"]
        if gid in store.data["gateways"]:
            if not people_on(gid):
                raise HTTPException(409, "this account cannot be deleted here yet: email support")
            try:
                core.gateway(gid).call("DELETE", f"/people/{found['uid']}", query={"purge": "true"})
            except GatewayError as e:
                if e.status != 404:
                    raise
        if core.idp is not None:
            try:
                core.idp._send("DELETE", f"/users/{user['uid']}",
                               headers={"Authorization": f"Bearer {core.idp.token()}"})
            except IdpError as e:
                if e.upstream != 404:
                    raise HTTPException(502, "your sign-in could not be deleted: try again") from None
        if owns:  # only the tenant's own owner closes it; anyone else leaves with their own data only
            with store.lock:
                tenant["status"] = "deleted"
                roots = [k for k, r in store.data["orgs"].items() if r["tenant"] == home and r.get("hidden")]
                for k in [*mine, *roots]:
                    store.data["orgs"][k]["status"], store.data["orgs"][k]["synced"] = "deleted", True
                store.save()
        core.audit("account.delete", home, user.get("email") or user["uid"])
        if (email := user.get("email")) and core.mailer.configured:
            first = (user.get("name") or email.split("@")[0].replace(".", " ").title()).split()
            core.mailer.queue("account-deleted", email, {"first_name": first[0] if first else "there", "email": email,
                                                         "deleted": day(None), "owner": owns})
        cache.pop(user["uid"], None)
        out = JSONResponse({"deleted": True})
        out.delete_cookie(COOKIE)
        return out
