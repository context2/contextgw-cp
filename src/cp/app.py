# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The control plane's API and its admin console: one place to run every gateway, tenant, organization and plugin."""

import copy
import ipaddress
import logging
import os
import re
import secrets
import time
import uuid
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from cp import access, agentsync, events, messages, poller
from cp.auth import COOKIE, FLOW, Auth, verified_email
from cp.billing import mount as mount_billing
from cp.catalog import (
    ADAPTER1_LIMITS,
    DEFAULT_PLAN,
    FIELDS,
    INTELLIGENCE_FEATURES,
    LARGER_MODELS,
    LIMITS,
    MAX_ORGS,
    MODELS,
    OLD_NAMES,
    PLANS,
    limit_changes,
)
from cp.core import Core
from cp.directory import mount as mount_directory
from cp.gateway import Gateway, GatewayError
from cp.idp import IdentityProvider, IdpError
from cp.intelligence import mount as mount_intelligence
from cp.mail_routes import mount as mount_mail
from cp.mailer import EMAIL, Mailer, MailSettings
from cp.messages import Refusal
from cp.portal import mount as mount_portal
from cp.store import Store, open_store
from cp.stripe import Stripe, StripeError
from cp.vault import Locked, Vault

HANDLE = r"^[a-z0-9][a-z0-9-]{0,39}$"
STATIC = Path(__file__).parent / "static"
HOST = "control.cxt2.xyz"
PUBLIC = ("/api/public/", "/assets/", "/auth/", "/healthz", "/signup", "/favicon.svg", "/img/")
SIGNUPS_PER_HOUR = 5
SIGNED_UP = r"^u-[0-9a-f]{12}$"  # the handle a gateway gives the tenant of a person who signs in
JOB_DONE = ("succeeded", "failed")
JOB_DAYS = 7  # finished plugin jobs are kept this long
PlanId = Annotated[str, Field(pattern=HANDLE)]
BILLED = ("active", "past_due")  # what counts in MRR
OVERVIEW_SECONDS = 30  # how long the overview's plan, growth, today and invoice figures stand before a recount
DAY_LIMITS = {"searches": "searches_per_day", "context_tokens": "context_tokens_per_day",
              "intelligence_calls": "intelligence_calls_per_day"}  # each day's counter and the plan limit on it
who: ContextVar[str] = ContextVar("who", default="system")
log = logging.getLogger("cp")


@dataclass
class Settings:
    issuer: str = HOST  # the `iss` of the tokens this service signs for gateways
    poll_seconds: int = 60
    signup_gateway: str | None = None  # the gateway new self-serve tenants land on; unset turns sign-up off
    stripe_key: str | None = None
    secret_key: str | None = None  # a Fernet key that encrypts gateway secrets at rest
    gateway_client: httpx.Client | None = None  # tests pass a client that talks to a fake gateway
    stripe_client: httpx.Client | None = None
    idp_url: str | None = None  # the identity provider, where the accounts live
    idp_client_id: str | None = None
    idp_client_secret: str | None = None
    idp_resource: str | None = None  # the resource server the management token is for (the provider asks for one)
    idp_client: httpx.Client | None = None
    idp_agent_sync: bool = True  # make an identity provider agent for each agent a gateway issued tokens to
    idp_agent_type: str = "default"  # the agent type those agents get
    idp_agent_ou: str | None = None  # their organization unit; unset is the identity provider's system unit
    idp_agent_project: str | None = None  # their project, where the identity provider requires one
    gateway_seed: dict | None = None  # a gateway to register at start: id, name, url, secret, region
    adopt_plan: str = DEFAULT_PLAN  # the plan a tenant that signed up on a gateway gets when it is adopted
    signup_plan: str = DEFAULT_PLAN  # the plan a tenant made on /signup gets

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ.get
        return cls(
            issuer=env("CP_ISSUER", HOST),
            poll_seconds=int(env("CP_POLL_SECONDS", "60")),
            signup_gateway=env("CP_SIGNUP_GATEWAY"),
            stripe_key=env("CP_STRIPE_KEY"),
            secret_key=env("CP_SECRET_KEY"),
            idp_url=env("CP_IDP_URL"),
            idp_client_id=env("CP_IDP_CLIENT_ID"),
            idp_client_secret=env("CP_IDP_CLIENT_SECRET"),
            idp_resource=env("CP_IDP_RESOURCE"),
            idp_agent_sync=env("CP_IDP_AGENT_SYNC", "on").lower() not in ("0", "off", "false", "no"),
            idp_agent_type=env("CP_IDP_AGENT_TYPE", "default"),
            idp_agent_ou=env("CP_IDP_AGENT_OU"),
            idp_agent_project=env("CP_IDP_AGENT_PROJECT"),
            gateway_seed=seed_from_env(env),
            adopt_plan=env("CP_ADOPT_PLAN", DEFAULT_PLAN),
            signup_plan=env("CP_SIGNUP_PLAN", DEFAULT_PLAN),
        )


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def this_month() -> str:
    return datetime.now(UTC).strftime("%Y-%m")


def add_counts(total: dict, counts: dict) -> None:
    for name, n in counts.items():
        total[name] = total.get(name, 0) + n


def seed_from_env(env) -> dict | None:
    """The gateway this deployment runs beside, when CP_GATEWAY_ID, _URL and _SECRET are all set."""
    seed = {k: env(f"CP_GATEWAY_{k.upper()}") for k in ("id", "name", "url", "secret", "region")}
    return {**seed, "name": seed["name"] or seed["id"], "region": seed["region"] or ""} if all(
        seed[k] for k in ("id", "url", "secret")) else None


class GatewayBody(BaseModel):
    gateway_id: str = Field(pattern=HANDLE)
    name: str
    url: str
    secret: str = Field(min_length=32)
    region: str = ""


class GatewayChange(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    url: str | None = Field(None, pattern=r"^https?://")
    region: str | None = Field(None, max_length=40)
    force: bool = False  # save a new address even when the gateway does not answer there


class SecretBody(BaseModel):
    secret: str | None = Field(None, min_length=32)


class Features(BaseModel):
    intelligence: bool | None = None
    intelligence_features: dict[str, bool] | None = None
    reset: bool = False  # drop this organization's own switches first


class OrgBody(BaseModel):
    org_id: str = Field(pattern=HANDLE)
    name: str
    tenant: str
    parent: str | None = None
    plan_id: PlanId | None = None


class OrgChange(BaseModel):
    reason: str | None = Field(None, max_length=120)  # said in the mail to the tenant when it is suspended
    status: Literal["active", "suspended"] | None = None
    plan_id: PlanId | None = None
    limits: dict[str, int] | None = None
    features: Features | None = None  # this organization's own switches, over its plan's
    force: bool = False  # change the plan of an organization whose plan follows a subscription


class Signup(BaseModel):
    tenant_id: str = Field(pattern=HANDLE)
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(pattern=EMAIL)


class PlanBody(BaseModel):
    name: str
    price: int = Field(ge=0)
    searches_per_1k_cents: int = Field(0, ge=0)  # what 1000 searches add to the month's invoice
    limits: dict[str, int]
    features: dict
    models: dict[str, str]
    enabled: bool = True  # a disabled plan takes no new subscribers; organizations on it keep it
    public: bool = True  # shown to customers
    description: str = Field("", max_length=140)
    highlights: list[Annotated[str, Field(max_length=60)]] = Field(default_factory=list, max_length=6)
    order: int = 0
    currency: Literal["usd"] = "usd"


class NewPlan(PlanBody):
    id: PlanId


class TokenBody(BaseModel):
    subject: str = Field(pattern=r"^[A-Za-z0-9._@-]{1,128}$")
    role: Literal["admin", "developer", "member"] = "admin"


class Upgrade(BaseModel):
    kind: Literal["embedder", "reranker"]
    to: str
    scope: Literal["org", "tenant", "plan", "gateway", "all"]
    target: str | None = None  # the organization, tenant, plan or gateway the scope names


class PluginChange(BaseModel):
    name: str
    version: str | None = Field(None, pattern=r"^\d+\.\d+\.\d+$")  # none means the newest that fits
    action: Literal["install", "update", "uninstall"]


def build_app(
    store: Store,
    auth: Auth | None = None,
    settings: Settings | None = None,
    poll: bool = False,
    mailer: Mailer | None = None,
) -> FastAPI:
    settings = settings or Settings()
    auth = auth or Auth(os.urandom(32).hex(), enabled=False)
    vault, signups = Vault(settings.secret_key), {}
    mailer = mailer or Mailer(MailSettings(), store=store)
    plans = store.data.setdefault("plans", copy.deepcopy(PLANS))
    held = store.data.setdefault("catalog", {"plans": ["basic", "pro"], "limits": list(ADAPTER1_LIMITS)})
    for plan in plans.values():  # a plan carries no organization count: the cap is the tenant's
        plan.get("limits", {}).pop("orgs", None)
    for pid in [p for p in PLANS if p not in held["plans"]]:  # a plan added since this state was saved
        plans.setdefault(pid, copy.deepcopy(PLANS[pid]))
    for name in [n for n in LIMITS if n not in held["limits"]]:  # a limit added since: each plan gets its default
        for pid, plan in plans.items():
            if name in PLANS.get(pid, {}).get("limits", {}):
                plan["limits"].setdefault(name, PLANS[pid]["limits"][name])
    for name in [f for f in FIELDS if f not in held.get("fields", ())]:  # a plan field added since: kept edits stay
        for pid, plan in plans.items():
            plan.setdefault(name, copy.deepcopy(PLANS.get(pid, PLANS[DEFAULT_PLAN]).get(name)) if pid in PLANS
                            else {"enabled": True, "public": True, "order": 9, "currency": "usd", "description": "",
                                  "highlights": []}[name])
    if not held.get("renamed"):  # the 0.6 plan names; a name an operator chose stays
        for pid, old in OLD_NAMES.items():
            if pid in plans and plans[pid].get("name") == old:
                plans[pid]["name"] = PLANS[pid]["name"]
    if held.get("features_v", 0) < 3:  # feature keys added since: each plan gains the missing ones, edits stay
        for pid, plan in plans.items():
            base = PLANS.get(pid, {}).get("features", {})
            for name, value in base.items():
                if name != "connectors":
                    plan["features"].setdefault(name, copy.deepcopy(value))
            if isinstance(base.get("intelligence_features"), dict):
                plan["features"]["intelligence_features"] = {**base["intelligence_features"],
                                                             **(plan["features"].get("intelligence_features") or {})}
        for record in store.data["orgs"].values():  # every organization is pushed once, by the next poll
            record["synced"] = False
    if held.get("models_v", 0) < 1:  # 0.9.1: every plan uses the smallest models; a model an operator chose stays
        for pid, plan in plans.items():
            if plan.get("models") == LARGER_MODELS and pid in PLANS:
                plan["models"] = copy.deepcopy(PLANS[pid]["models"])
                for record in store.data["orgs"].values():  # its organizations are pushed once, by the next poll
                    record["synced"] = bool(record.get("synced")) and record.get("plan_id") != pid
    store.data["catalog"] = {"plans": sorted({*held["plans"], *PLANS}), "limits": list(LIMITS), "fields": list(FIELDS),
                             "renamed": True, "features_v": 3, "models_v": 1}
    store.save()
    adopt_plan = settings.adopt_plan if settings.adopt_plan in plans else DEFAULT_PLAN
    signup_plan = settings.signup_plan if settings.signup_plan in plans else DEFAULT_PLAN
    manifests: dict[str, dict] = {}  # what a gateway can do, read once when no poll has said so yet
    hub = events.Hub()

    seed = settings.gateway_seed
    if seed and seed["id"] not in store.data["gateways"]:  # registered once; the poller connects it
        store.data["gateways"][seed["id"]] = {
            "name": seed["name"],
            "url": seed["url"],
            "region": seed["region"],
            "secret": vault.seal(seed["secret"]),
            "connect": {"name": settings.issuer, "console_url": f"https://{settings.issuer}"},
        }
        store.audit("gateway.register", seed["id"], seed["url"], "system")
        store.save()

    @asynccontextmanager
    async def lifespan(_):
        stop = poller.start(store, gateway, settings.poll_seconds, after=after_poll, adopt=adopt,
                            agents=sync_agents) if poll else None
        yield
        hub.close()
        if stop:
            stop.set()

    app = FastAPI(
        title="contextgw-cp", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None
    )  # no map of the service

    @app.middleware("http")
    async def guard(request: Request, call_next):
        path = request.url.path
        if not any(path.startswith(p) for p in PUBLIC):
            user = auth.user(request)
            if user is None:
                if path.startswith("/api/"):
                    return messages.problem("session_expired", path)
                return RedirectResponse("/auth/login")
            if refused := access.decide(user, request.method, path, request.headers):  # a message's code or None
                return messages.problem(refused, path)
            request.state.user = user
            who.set(user["sub"])
        reply = await call_next(request)
        if topic := events.route_topic(request.method, path, reply.status_code):
            hub.publish(topic)  # an operator change the store may not hold, as a gateway's own settings
        return reply

    def audit(action: str, subject: str, detail: str = "") -> None:
        store.audit(action, subject, detail, who.get())

    def money(cents: float) -> str:
        return f"${cents:,.2f}"

    def day(when: datetime) -> str:
        return f"{when.day} {when.strftime('%B %Y')}"

    def tell(tenant_id: str, template: str, **data) -> None:
        """Mail the tenant's contact, if it has one and mail is set up; a mail never stops what caused it."""
        to = store.data["tenants"].get(tenant_id, {}).get("email")
        if to and mailer.configured:
            mailer.queue(template, to, {"tenant_name": account_name(tenant_id), "email": to, **data})

    def account_name(tid: str) -> str:
        """The name a customer reads for their account: their own name when the tenant is only a hidden root."""
        tenant = store.data["tenants"].get(tid) or {}
        if not hidden(tenant.get("gateway") or "", tid):
            return tenant.get("name") or tid
        return (tenant.get("owner") or {}).get("name") or (tenant.get("email") or "").split("@")[0] or "your account"

    def usage_alerts() -> None:
        """One mail when an organization passes 80% of today's searches, and one when it reaches the limit."""
        today = datetime.now(UTC).strftime("%Y-%m-%d")
        sent = store.data.setdefault("mail_sent", {})
        for stale in [k for k in sent if k.rsplit("|", 1)[-1] in ("80", "100") and f"|{today}|" not in k]:
            del sent[stale]  # earlier days' usage alerts only: the invite keys stay
        for row in list(store.data["usage"].values()):
            record = store.data["orgs"].get(key_of(row["gateway"], row["org"]))
            cap = plan_of(record)["limits"].get("searches_per_day") if record and not record.get("hidden") else None
            if row["day"] != today or not cap or record["status"] != "active":
                continue
            used = row["counts"].get("searches", 0)
            percent = min(100, used * 100 // cap)
            for level, template in ((100, "usage-reached"), (80, "usage-warning")):
                key = f"{record['gateway']}|{record['org_id']}|{today}|{level}"
                if percent >= level:
                    if key not in sent:
                        sent.update(
                            {
                                f"{record['gateway']}|{record['org_id']}|{today}|{lower}": True
                                for lower in (80, 100)
                                if lower <= level
                            }
                        )
                        tell(
                            record["tenant"],
                            template,
                            org_name=record["name"],
                            percent=str(percent),
                            used=f"{used:,}",
                            limit=f"{cap:,}",
                            plan=plans[record["plan_id"]]["name"],
                            resets="00:00 UTC",
                            plans_url=f"{mailer.settings.console_url}/billing",
                        )
                    break
        store.save()

    @app.exception_handler(GatewayError)
    def gateway_failed(request: Request, e: GatewayError):
        return messages.problem(e.code, request.url.path, e.status, **e.values)

    @app.exception_handler(StarletteHTTPException)
    def refused(request: Request, e: StarletteHTTPException):
        if isinstance(e, Refusal):
            return messages.problem(e.code, request.url.path, e.status_code, e.headers, **e.values)
        code = {404: "not_found", 405: "method_not_allowed", 401: "session_expired"}.get(
            e.status_code, "unexpected" if e.status_code >= 500 else "request_refused")
        return messages.problem(code, request.url.path, e.status_code, e.headers)

    @app.exception_handler(RequestValidationError)
    def not_valid(request: Request, e: RequestValidationError):
        code, values = messages.invalid(list(e.errors()))
        return messages.problem(code, request.url.path, **values)

    @app.exception_handler(StripeError)
    def payment_failed(request: Request, e: StripeError):
        rid = messages.request_id()
        log.warning("payment provider refused a call (%s, request %s): %s", e.code or e.status, rid, e)
        return messages.problem("card_declined" if e.code == "card_declined" else "payment_failed", request.url.path,
                                rid=rid)

    @app.exception_handler(Exception)
    def unexpected(request: Request, e: Exception):
        rid = messages.request_id()
        log.exception("unexpected error on %s %s, request %s", request.method, request.url.path, rid)
        return messages.problem("unexpected", request.url.path, rid=rid)

    def gateway_record(gateway_id: str) -> dict:
        """The gateway's record, or a 404 for one that is not registered."""
        record = store.data["gateways"].get(gateway_id)
        if record is None:
            raise Refusal("gateway_unknown", gateway=gateway_id)
        return record

    def gateway(gateway_id: str) -> Gateway:
        record = gateway_record(gateway_id)
        try:
            keys = [vault.unseal(record["secret"])] + ([vault.unseal(record["secret_next"])]
                                                       if record.get("secret_next") else [])
        except Locked as e:
            raise Refusal(e.code, who=messages.who(record.get("name") or gateway_id)) from None
        return Gateway(record["url"], keys, settings.issuer, settings.gateway_client,
                       switched=lambda _: promote(gateway_id), name=record.get("name") or gateway_id)

    def promote(gid: str) -> None:
        """The gateway answered to the pending secret: it becomes the secret, the old one is dropped."""
        record = store.data["gateways"].get(gid) or {}
        if record.get("secret_next"):
            record["secret"], record["rotated_at"] = record.pop("secret_next"), now_iso()
            store.save()
            store.audit("gateway.secret_rotated", gid, "the gateway answered to the new secret", "system")

    def org_record(key: str, root: bool = False) -> dict:
        """An organization; a tenant's hidden root answers only to `root`, as if it did not exist."""
        record = store.data["orgs"].get(key)
        if record is None or (record.get("hidden") and not root):
            raise Refusal("org_unknown", org=key)
        return record

    def key_of(gateway_id: str, org_id: str) -> str:
        return f"{gateway_id}:{org_id}"

    def plan_of(record: dict) -> dict:
        """The plan as the gateway keeps it: the catalog's plan, with this organization's own limits and models."""
        plan = plans[record["plan_id"]]
        own = record.get("features") or {}
        features = {**plan["features"], **{k: v for k, v in own.items() if k != "intelligence_features"}}
        switches = {**(plan["features"].get("intelligence_features") or {}), **(own.get("intelligence_features") or {})}
        if switches:
            features["intelligence_features"] = switches
        return {
            "id": record["plan_id"],
            "limits": {k: v for k, v in {**plan["limits"], **record["limits"]}.items() if k != "orgs"},
            "features": features,
            "models": {**plan["models"], **record["models"]},
        }

    def abilities(gid: str) -> dict:
        """What a gateway can do, from its last poll, else from one read of its manifest."""
        health = store.data["health"].get(gid) or {}
        if "adapter" in health:
            return health
        if gid not in manifests:
            try:
                manifests[gid] = poller.abilities(gateway(gid).call("GET", "/manifest"))
            except (GatewayError, HTTPException, ValueError):
                return poller.abilities({})
        return manifests[gid]

    def pushed_plan(record: dict) -> dict:
        """The plan without what this gateway does not know, so an older gateway still takes it."""
        known = abilities(record["gateway"])
        plan = {**plan_of(record), "name": plans[record["plan_id"]]["name"]}
        plan["limits"] = {k: v for k, v in plan["limits"].items() if k in known["limits"]}
        features = dict(plan["features"])
        if "skills" not in known.get("features", ()):  # a gateway before skills refuses the switch
            features.pop("skills", None)
        switches = {k: v for k, v in (features.pop("intelligence_features", None) or {}).items()
                    if k in known.get("intelligence_features", ())}
        if known.get("intelligence") and switches:  # a gateway before adapter 3 refuses per-feature switches
            features["intelligence_features"] = switches
        plan["features"] = features
        keys = known.get("plan_keys")
        return {k: v for k, v in plan.items() if k in keys} if keys else {k: v for k, v in plan.items() if k != "name"}

    def push(record: dict) -> dict:
        """Send the whole organization: the gateway resets any field a PUT leaves out.

        An organization the gateway made keeps its own name, description and parent: only status and plan go.
        """
        body = {"status": record["status"], "plan": pushed_plan(record)}
        if abilities(record["gateway"]).get("org_billing"):
            billing = record.get("billing") or {"status": "none"}
            body["billing"] = dict(list({k: v for k, v in billing.items()
                                         if isinstance(v, str | bool) or v is None}.items())[:10])
        if record.get("origin") != "gateway":
            body |= {"name": record["name"], "parent": record["parent"], "description": record["tenant"]}
        record["limits_seen"] = sorted(body["plan"]["limits"])
        try:
            gateway(record["gateway"]).call("PUT", f"/orgs/{record['org_id']}", body)
            record["synced"], record["error"] = True, None
        except GatewayError as e:
            record["synced"], record["error"] = False, e.detail
        store.save()
        return record

    def hidden(gid: str, org_id: str | None) -> bool:
        return bool(org_id and (store.data["orgs"].get(key_of(gid, org_id)) or {}).get("hidden"))

    def view(record: dict) -> dict:
        plan = plan_of(record)
        parent = None if hidden(record["gateway"], record["parent"]) else record["parent"]  # the root is not shown
        return {**{k: v for k, v in record.items() if k not in ("hidden", "kind", "was")}, "parent": parent,
                "plan": plan, "plan_name": plans[record["plan_id"]]["name"],
                "tenant_name": store.data["tenants"].get(record["tenant"], {}).get("name") or record["tenant"]}

    def orgs_where(**match) -> list[dict]:
        """The organizations that match; one the gateway no longer has and a tenant's hidden root are left out."""
        return [r for r in store.data["orgs"].values() if r["status"] != "deleted" and not r.get("hidden")
                and all(r.get(k) == v for k, v in match.items())]

    def top(record: dict) -> bool:
        """An organization at the top of its tenant: no parent, or only the tenant's hidden root above it."""
        return not record.get("hidden") and (record["parent"] is None or hidden(record["gateway"], record["parent"]))

    def org_cap(tid: str) -> int:
        """How many organizations the tenant may have: its gateway's word, else the default."""
        tenant = store.data["tenants"].get(tid) or {}
        said = tenant.get("max_orgs")
        if not said and tenant.get("gateway") in store.data["gateways"]:
            said = abilities(tenant["gateway"]).get("max_orgs")
        return int(said) if isinstance(said, int) and said > 0 else MAX_ORGS

    def welcome(tid: str, name: str | None) -> None:
        """The welcome mail, once per tenant, as soon as its contact is known."""
        sent = store.data.setdefault("welcomed", {})
        if tid in sent or not store.data["tenants"].get(tid, {}).get("email") or not mailer.configured:
            return
        sent[tid] = now_iso()
        email = store.data["tenants"][tid]["email"]
        first = (name or email.split("@")[0].replace(".", " ")).title().split()
        tell(tid, "welcome", first_name=first[0] if first else "there")

    def adopt(gid: str, rows: list[dict]) -> None:
        """Take in the tenants a gateway made at sign-in, and their organizations; doing it again changes nothing."""
        listed: set[str] = set()
        conflicts = store.data.setdefault("conflicts", {})
        for row in rows:
            tid, owner = row["org_id"], row.get("owner") or {}
            held = store.data["tenants"].get(tid)
            if held and (held["gateway"] != gid or held.get("origin") != "gateway"):
                if f"{gid}:{tid}" not in conflicts:
                    conflicts[f"{gid}:{tid}"] = True
                    store.audit("tenant.conflict", tid, f"{gid} has it, the control plane has it on {held['gateway']}")
                continue
            store.data["tenants"][tid] = {
                **(held or {}),
                "name": row.get("name") or tid,
                "gateway": gid,
                "origin": "gateway",
                "created_at": row.get("created_at"),
                "owner": {k: owner.get(k) for k in ("sub", "iss", "user_id", "name")},
                **({"email": owner["email"]} if owner.get("email") else {}),
                "people": sorted({v for m in row.get("members") or [] for v in (m.get("email"), m.get("sub"),
                                                                                 m.get("user_id")) if v}),
            }
            if isinstance(cap := row.get("max_orgs") or (row.get("limit") or {}).get("orgs"), int) and cap > 0:
                store.data["tenants"][tid]["max_orgs"] = cap  # the tenant's own cap, as its gateway keeps it
            orgs = row.get("orgs") or [{**row, "parent": None}]
            if not any(o["org_id"] == tid for o in orgs):
                orgs = [{**row, "parent": None}, *orgs]
            for o in sorted(orgs, key=lambda o: o["org_id"] != tid):
                key = key_of(gid, o["org_id"])
                record = store.data["orgs"].get(key)
                if record and (record["tenant"] != tid or record.get("origin") != "gateway"):
                    continue
                listed.add(key)
                root = o["org_id"] == tid and is_root(row, o, record)
                if record is None or record["status"] == "deleted":
                    record = store.data["orgs"][key] = {
                        "gateway": gid, "org_id": o["org_id"], "tenant": tid, "name": o.get("name") or o["org_id"],
                        "parent": o.get("parent"), "status": o.get("status") or "active",
                        # every organization has its own plan
                        "plan_id": DEFAULT_PLAN if root else adopt_plan, "limits": {}, "models": {},
                        "synced": root, "error": None, "origin": "gateway", "created_at": o.get("created_at"),
                        **({"hidden": True, "kind": "root"} if root else {}),
                    }
                    store.audit("org.adopt" if o.get("parent") else "tenant.adopt", o["org_id"],
                                f"on {gid}" if root else f"{record['plan_id']} on {gid}")
                if root and not record.get("hidden"):
                    hide_root(record)
                elif o["org_id"] == tid and not root and record.get("hidden") is not False:
                    if record.pop("hidden", None):
                        record.pop("kind", None)
                        record["synced"] = False  # its plan goes to the gateway again
                        store.audit("org.root_shown", o["org_id"], "it holds content: shown as an organization")
                    record["hidden"] = False  # an older gateway's root that holds content stays an organization
                record["name"], record["parent"] = o.get("name") or record["name"], o.get("parent")
                if not record["synced"] and not record.get("hidden"):
                    push(record)
            welcome(tid, owner.get("name"))
            invite_mail(gid, tid, row.get("invites") or [])
        for key, record in store.data["orgs"].items():  # what the gateway no longer has is kept for billing only
            mine = record["gateway"] == gid and record.get("origin") == "gateway"
            if mine and record["status"] != "deleted" and key not in listed:
                record["status"], record["synced"] = "deleted", True
                store.audit("org.gone", record["org_id"], f"no longer on {gid}")
        store.save()

    def is_root(row: dict, o: dict, record: dict | None) -> bool:
        """Whether the tenant's own record is its inert root: the gateway says so, else guessed for an older one."""
        said = o.get("hidden", row.get("hidden"))
        kind = o.get("kind", row.get("kind"))
        if said is not None or kind is not None:
            return bool(said) or kind == "root"
        if record and record.get("hidden") is False:  # once shown for its content, it stays shown
            return False
        return not (o.get("spaces") or o.get("documents"))  # an older gateway: a root with no content is hidden

    def hide_root(record: dict) -> None:
        """A tenant's root is no organization: no plan, no billing, nothing pushed; what it had is kept aside."""
        was = {k: record[k] for k in ("plan_id", "billing", "limits", "models", "features") if record.get(k)}
        if was.get("plan_id") != DEFAULT_PLAN or len(was) > 1:
            record["was"] = {**(record.get("was") or {}), **was}
        record.update(hidden=True, kind="root", plan_id=DEFAULT_PLAN, limits={}, models={}, synced=True, error=None)
        for k in ("billing", "features"):
            record.pop(k, None)
        store.audit("org.root_hidden", record["org_id"],
                    f"the tenant's root: not an organization, never billed (was on {was.get('plan_id')})")

    def invite_mail(gid: str, tid: str, invites: list[dict]) -> None:
        """One invite mail per person and organization, sent by the control plane when the gateway lists it."""
        if not mailer.configured:
            return
        sent = store.data.setdefault("mail_sent", {})
        console_url = store.data["gateways"].get(gid, {}).get("url", "").rstrip("/")
        for invite in invites:
            email, org = invite.get("email"), invite.get("org_id") or invite.get("org")
            if not email or not org or f"invite|{email}|{org}" in sent or hidden(gid, org):
                continue
            sent[f"invite|{email}|{org}"] = True
            record = store.data["orgs"].get(key_of(gid, org)) or {}
            expires = invite.get("expires_at")
            mailer.queue("invite", email, {
                "inviter_name": invite.get("invited_by") or store.data["tenants"].get(tid, {}).get("name") or tid,
                "org_name": record.get("name") or org, "role": str(invite.get("role") or "member").capitalize(),
                "email": email, "expires": day(datetime.fromisoformat(expires)) if expires else "in 7 days",
                "accept_url": f"{console_url}/t/{quote(str(org), safe='')}/invite",
            })
        store.save()

    def after_poll() -> None:
        """After a poll: push again where a push failed or a gateway now knows other limits, then the usage mail."""
        for record in list(store.data["orgs"].values()):
            health = store.data["health"].get(record["gateway"]) or {}
            if record["status"] != "deleted" and not record.get("hidden") and health.get("up") and health.get(
                    "connected") and (
                    not record["synced"] or record.get("limits_seen") != sorted(
                        k for k in plan_of(record)["limits"] if k in health.get("limits", ()))):
                push(record)
        usage_alerts()
        app.state.billing.reminders()

    app.state.adopt, app.state.after_poll, app.state.usage_alerts = adopt, after_poll, usage_alerts

    @app.get("/api/catalog")
    def catalog():
        return {"plans": plans, "models": MODELS, "limits": LIMITS}

    def checked_plan(body: PlanBody) -> dict:
        body.limits.pop("orgs", None)  # an older console still sends it: the cap is the tenant's
        if unknown := sorted(set(body.limits) - set(LIMITS)):
            raise Refusal("plan_limit_unknown", limit=unknown[0])
        for kind, model in body.models.items():
            if model not in MODELS.get(kind, ()):
                raise Refusal("model_unknown", model=model, kind=kind)
        switches = body.features.get("intelligence_features")
        if switches is not None and (not isinstance(switches, dict) or any(
                k not in INTELLIGENCE_FEATURES or not isinstance(v, bool) for k, v in switches.items())):
            raise Refusal("plan_features_invalid")
        return body.model_dump(exclude={"id"})

    def subscribers(plan_id: str) -> list[dict]:
        return [r for r in orgs_where() if r["plan_id"] == plan_id]

    @app.post("/api/plans", status_code=201)
    def create_plan(body: NewPlan):
        if body.id in plans:
            raise Refusal("plan_exists", plan=body.id)
        plans[body.id] = checked_plan(body)
        store.save()
        audit("plan.create", body.id, body.name)
        app.state.plan_changed(body.id)
        return {"id": body.id, **plans[body.id]}

    @app.put("/api/plans/{plan_id}")
    def edit_plan(plan_id: PlanId, body: PlanBody):
        if plan_id not in plans:
            raise Refusal("plan_unknown", plan=plan_id)
        plans[plan_id] = checked_plan(body)
        store.save()
        members = subscribers(plan_id)
        for record in members:
            push(record)
        audit("plan.update", plan_id, f"pushed to {len(members)} organizations")
        app.state.plan_changed(plan_id)
        return {"updated": len(members), "failed": sum(not r["synced"] for r in members)}

    @app.delete("/api/plans/{plan_id}")
    def delete_plan(plan_id: PlanId):
        if plan_id not in plans:
            raise Refusal("plan_unknown", plan=plan_id)
        if plan_id == DEFAULT_PLAN or plan_id in (adopt_plan, signup_plan):
            raise Refusal("plan_default")
        if used := subscribers(plan_id):
            raise Refusal("plan_used", orgs=messages.plural(len(used), "organization", "organizations"))
        del plans[plan_id]
        store.save()
        audit("plan.delete", plan_id)
        app.state.plan_changed(plan_id)
        return {"deleted": True}

    @app.get("/api/overview")
    def overview():
        if missing := [g for g in store.data["gateways"] if g not in store.data["health"]]:
            poller.poll_once(store, gateway, missing)
        gateways = []
        for gid, g in store.data["gateways"].items():
            state = store.data["health"].get(gid, {"up": False, "connected": False})
            gateways.append(
                {
                    "gateway_id": gid,
                    **{k: g[k] for k in ("name", "url", "region")},
                    **state,
                    "orgs": len(orgs_where(gateway=gid)),
                }
            )
        visible = orgs_where()
        orgs = [view(r) for r in visible]
        month = this_month()
        paying = [r for r in visible if (r.get("billing") or {}).get("status") in BILLED]
        manual = [r for r in visible if top(r) and invoice_key(r, month) in store.data["invoices"]]
        mrr = sum(plans[r["plan_id"]]["price"] for r in paying) + sum(
            sum(c for _, c in invoice_lines(r, month)) / 100 for r in manual)  # a hidden root is never billed
        tops = [r for r in visible if top(r) and r["status"] == "active"]
        return {
            "gateways": gateways,
            "tenants": len(store.data["tenants"]),
            "tenants_unbilled": sum(plans[r["plan_id"]]["price"] > 0 and r not in paying for r in tops),
            "subscriptions": len(paying),
            "adopted": sum(t.get("origin") == "gateway" for t in store.data["tenants"].values()),
            "orgs": len(orgs),
            "suspended": sum(o["status"] == "suspended" for o in orgs),
            "mrr": mrr,
            "unsynced": sum(not o["synced"] for o in orgs),
            **overview_figures(visible, paying),
        }

    figures: dict = {}  # the last overview figures and when they were counted

    def overview_figures(visible: list[dict], paying: list[dict]) -> dict:
        """Plans, growth, today's use and invoices for the overview, counted again at most every OVERVIEW_SECONDS."""
        if figures and time.monotonic() - figures["at"] < OVERVIEW_SECONDS:
            return figures["value"]
        now = datetime.now(UTC)
        month, today = now.strftime("%Y-%m"), now.strftime("%Y-%m-%d")
        last = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
        on: dict[str, int] = {}
        for r in visible:
            on[r["plan_id"]] = on.get(r["plan_id"], 0) + 1
        mix = [{"plan_id": pid, "name": plans[pid]["name"], "price": plans[pid]["price"], "orgs": on.get(pid, 0),
                "share": round(on.get(pid, 0) * 100 / len(visible), 1) if visible else 0,
                "mrr": plans[pid]["price"] * sum(r["plan_id"] == pid for r in paying)}
               for pid in sorted(plans, key=lambda p: (plans[p].get("order", 9), p))
               if plans[pid].get("enabled", True) or on.get(pid)]
        born = [(r.get("created_at") or (store.data["tenants"].get(r["tenant"]) or {}).get("created_at") or "")[:7]
                for r in visible]  # an organization made before it carried its own date takes its tenant's
        ended = {a["subject"] for a in store.data["audit"] if a["action"] == "billing.canceled"
                 and a["at"].startswith(month)}
        ended |= {key_of(r["gateway"], r["org_id"]) for r in visible
                  if ((r.get("billing") or {}).get("cancel_at") or "").startswith(month)}
        searches = tokens = 0
        used: dict[tuple[str, str], dict] = {}
        for row in store.data["usage"].values():
            if row["day"] == today and not hidden(row["gateway"], row["org"]):
                searches += row["counts"].get("searches", 0)
                tokens += row["counts"].get("context_tokens", 0)
                used[(row["gateway"], row["org"])] = row["counts"]
        near = full = 0
        busy = []
        for r in visible:
            counts, limits = used.get((r["gateway"], r["org_id"])) or {}, plan_of(r)["limits"]
            share = max((counts.get(name, 0) / limits[cap] for name, cap in DAY_LIMITS.items()
                         if (limits.get(cap) or 0) > 0), default=0)
            near, full = near + (0.8 <= share < 1), full + (share >= 1)
            if counts.get("searches") or counts.get("context_tokens"):
                busy.append({"key": key_of(r["gateway"], r["org_id"]), "tenant": r["tenant"], "org_id": r["org_id"],
                             "name": r["name"], "plan_name": plans[r["plan_id"]]["name"],
                             "searches": counts.get("searches", 0), "tokens": counts.get("context_tokens", 0)})
        unpaid = [k for k, v in store.data["invoices"].items() if v.get("status") == "open"]
        figures.update(at=time.monotonic(), value={
            "plans_mix": mix,
            "growth": {"new_this_month": born.count(month), "new_last_month": born.count(last), "paid": len(paying),
                       "cancellations": len(ended)},
            "today": {"searches": searches, "tokens": tokens, "near_limit": near, "at_limit": full,
                      "busiest": sorted(busy, key=lambda o: (o["searches"], o["tokens"]), reverse=True)[:5]},
            "invoices": {
                "open": len(unpaid),
                "open_amount": sum(invoiced(k) for k in unpaid),
                "paid_month": sum(v.get("amount_paid") or 0 for v in store.data["billing_invoices"].values()
                                  if v.get("status") == "paid" and (v.get("created") or "").startswith(month)) / 100,
                "failed": sum((r.get("billing") or {}).get("status") in ("past_due", "unpaid") for r in visible),
            },
        })
        return figures["value"]

    def invoiced(key: str) -> float:
        """What a manual invoice asks for, counted again from its organization's plan and that month's usage."""
        org, _, month = key.partition("|")
        if ":" not in org:  # kept under the tenant: its own organization
            org = key_of((store.data["tenants"].get(org) or {}).get("gateway", ""), org)
        record = store.data["orgs"].get(org)
        return sum(c for _, c in invoice_lines(record, month)) / 100 if record else 0

    idp = (
        IdentityProvider(
            settings.idp_url,
            settings.idp_client_id or "",
            settings.idp_client_secret or "",
            settings.idp_client,
            settings.idp_resource,
        )
        if settings.idp_url
        else None
    )

    def tenant_of(gid: str, org: str) -> str | None:
        return (store.data["orgs"].get(key_of(gid, org)) or {}).get("tenant")

    sync_agents = agentsync.AgentSync(store, idp, tenant_of, settings.idp_agent_type, settings.idp_agent_ou,
                                      settings.idp_agent_project) if idp and settings.idp_agent_sync else None
    app.state.sync_agents = sync_agents

    @app.get("/api/audit")
    def audit_log(since: str | None = None, until: str | None = None, limit: int = Query(1000, le=5000)):
        """The audit records in a time range, newest first; each carries an id the console opens it by."""

        def moment(text: str | None) -> datetime | None:
            return datetime.fromisoformat(text) if text else None

        start, end = moment(since), moment(until)
        rows, seen = [], {}
        for record in store.data["audit"]:
            when = datetime.fromisoformat(record["at"])
            if (start and when < start) or (end and when > end):
                continue
            base = f"{record['at']}|{record['action']}|{record['subject']}"
            seen[base] = seen.get(base, 0) + 1
            rows.append({**record, "id": f"{base}|{seen[base]}"})
        return {"records": rows[:limit]}

    def gateway_row(gid: str, g: dict) -> dict:
        """A gateway as the console shows it: never a secret, only whether one is set or pending."""
        return {"gateway_id": gid, **{f: g[f] for f in ("name", "url", "region")},
                "secret": {"set": bool(g.get("secret")), "rotated_at": g.get("rotated_at"),
                           "pending": bool(g.get("secret_next"))}}

    @app.get("/api/gateways")
    def gateways():
        return {"gateways": [gateway_row(k, v) for k, v in store.data["gateways"].items()]}

    @app.get("/api/gateways/{gateway_id}")
    def gateway_detail(gateway_id: str):
        g = gateway_record(gateway_id)
        health = store.data["health"].get(gateway_id) or {"up": False, "connected": False}
        return {**gateway_row(gateway_id, g), "health": {k: v for k, v in health.items() if k != "limits"},
                "orgs": len(orgs_where(gateway=gateway_id)), "tenants": sum(
                    t["gateway"] == gateway_id for t in store.data["tenants"].values())}

    @app.patch("/api/gateways/{gateway_id}")
    def change_gateway(gateway_id: str, body: GatewayChange):
        g = gateway_record(gateway_id)
        changes = body.model_dump(exclude_none=True, exclude={"force"})
        if "url" in changes and changes["url"].rstrip("/") != g["url"].rstrip("/") and not body.force:
            moved = gateway(gateway_id)
            moved.url = changes["url"].rstrip("/")
            try:
                moved.call("GET", "/manifest")
            except GatewayError:
                raise Refusal("gateway_moved_unreachable") from None
        g.update(changes)
        if "url" in changes:
            store.data["health"].pop(gateway_id, None)
            manifests.pop(gateway_id, None)
        store.save()
        audit("gateway.update", gateway_id, ", ".join(sorted(changes)) or "nothing")
        return gateway_row(gateway_id, g)

    @app.post("/api/gateways/{gateway_id}/secret")
    def rotate_secret(gateway_id: str, body: SecretBody | None = None):
        """Step one of a rotation: the new secret is kept beside the old until the gateway answers to it."""
        g = gateway_record(gateway_id)
        value = (body.secret if body else None) or secrets.token_urlsafe(48)
        g["secret_next"] = vault.seal(value)
        store.save()
        audit("gateway.secret", gateway_id, "rotation started")
        return {"secret": value, "state": "pending"}

    @app.delete("/api/gateways/{gateway_id}/secret/next")
    def abandon_secret(gateway_id: str):
        g = gateway_record(gateway_id)
        dropped = g.pop("secret_next", None) is not None
        store.save()
        if dropped:
            audit("gateway.secret", gateway_id, "rotation abandoned")
        return {"pending": False}

    @app.post("/api/gateways", status_code=201)
    def register_gateway(body: GatewayBody):
        record = body.model_dump(exclude={"gateway_id"})
        store.data["gateways"][body.gateway_id] = {**record, "secret": vault.seal(body.secret)}
        store.data["health"].pop(body.gateway_id, None)
        store.save()
        audit("gateway.register", body.gateway_id, body.url)
        return {"gateway_id": body.gateway_id}

    @app.post("/api/gateways/{gateway_id}/connect")
    def connect(gateway_id: str, on: bool = True):
        g = gateway(gateway_id)
        if on:
            out = g.call("POST", "/connect", {"name": HOST, "console_url": f"https://{HOST}"})
        else:
            out = g.call("DELETE", "/connect")
        audit("gateway.connect" if on else "gateway.disconnect", gateway_id)
        store.data["health"].pop(gateway_id, None)
        return out

    @app.get("/api/tenants")
    def tenants():
        rows, incomplete = [], 0
        used = month_usage(this_month())
        for tid, t in store.data["tenants"].items():
            members = orgs_where(tenant=tid)  # its organizations: never its hidden root
            root = store.data["orgs"].get(key_of(t["gateway"], tid))
            if root is None:  # a tenant whose own record is missing is counted, not listed
                incomplete += 1
                continue
            rows.append(
                {
                    "tenant_id": tid,
                    **{k: v for k, v in t.items() if k not in ("stripe_customer", "people", "max_orgs")},
                    "origin": t.get("origin", "control"),
                    "orgs": len(members),
                    "orgs_cap": org_cap(tid),
                    "status": root["status"],
                    "plans": plan_mix(members),
                    "synced": all(o["synced"] for o in members),
                    "usage_month": used.get(tid, {}),
                }
            )
        return {"tenants": rows, "incomplete": incomplete}

    def plan_mix(records: list[dict]) -> str:
        """How many organizations are on each plan, cheapest first, as in "Basic 2, Ultimate 1"."""
        count: dict[str, int] = {}
        for r in records:
            count[r["plan_id"]] = count.get(r["plan_id"], 0) + 1
        ranked = sorted(count, key=lambda p: (plans[p].get("order", 9), p))
        return ", ".join(f"{plans[p]['name']} {count[p]}" for p in ranked)

    def make_tenant(tenant_id: str, name: str, gateway_id: str, plan_id: str, email: str | None = None) -> dict:
        gateway(gateway_id)
        if re.match(SIGNED_UP, tenant_id):
            raise Refusal("tenant_handle_reserved")
        if tenant_id in store.data["tenants"] or any(
            r["org_id"] == tenant_id for r in store.data["orgs"].values() if r["gateway"] == gateway_id
        ):
            raise Refusal("tenant_taken", handle=tenant_id)
        record = {
            "gateway": gateway_id,
            "org_id": tenant_id,
            "tenant": tenant_id,
            "name": name,
            "parent": None,
            "status": "active",
            "plan_id": plan_id,
            "limits": {},
            "models": {},
            "synced": False,
            "error": None,
            "created_at": now_iso(),
        }
        store.data["tenants"][tenant_id] = {"name": name, "gateway": gateway_id, "origin": "control",
                                            "created_at": now_iso(),
                                            **({"email": email} if email else {})}
        store.data["orgs"][key_of(gateway_id, tenant_id)] = record
        push(record)
        audit("tenant.create", tenant_id, f"{plan_id} on {gateway_id}")
        return view(record)

    app.state.make_tenant = make_tenant  # the sign-up's way to make a tenant, which tests use too

    def live_of(record: dict) -> dict:
        try:
            return gateway(record["gateway"]).call("GET", f"/orgs/{record['org_id']}/usage")
        except (GatewayError, HTTPException) as e:
            return messages.failure(e, "gateway_error")

    @app.get("/api/orgs")
    def orgs(tenant: str | None = None, detail: bool = False):
        rows = orgs_where(tenant=tenant) if tenant else orgs_where()
        return {"orgs": [{**view(r), "live": live_of(r)} if detail else view(r) for r in rows]}

    @app.post("/api/orgs", status_code=201)
    def create_org(body: OrgBody):
        tenant = store.data["tenants"].get(body.tenant)
        if tenant is None:
            raise Refusal("tenant_unknown", tenant=body.tenant)
        parent = org_record(key_of(tenant["gateway"], body.parent or body.tenant), root=not body.parent)
        key = key_of(tenant["gateway"], body.org_id)
        if key in store.data["orgs"] and store.data["orgs"][key]["status"] != "deleted":
            raise Refusal("org_exists", org=body.org_id)
        if len(orgs_where(tenant=body.tenant)) >= (cap := org_cap(body.tenant)):
            raise Refusal("org_limit", cap=cap)
        record = {
            "gateway": tenant["gateway"],
            "org_id": body.org_id,
            "tenant": body.tenant,
            "name": body.name,
            "parent": parent["org_id"],
            "status": "active",
            "plan_id": body.plan_id or DEFAULT_PLAN,
            "limits": {},
            "models": {},
            "synced": False,
            "error": None,
            "created_at": now_iso(),
        }
        store.data["orgs"][key] = record
        push(record)
        audit("org.create", body.org_id, f"under {parent['org_id']}")
        tell(body.tenant, "org-created", org_name=body.name, plan=plans[record["plan_id"]]["name"],
             created=day(datetime.now(UTC)))
        return view(record)

    @app.get("/api/orgs/{key}")
    def org_detail(key: str):
        record = org_record(key)
        children = [r["org_id"] for r in orgs_where(parent=record["org_id"], gateway=record["gateway"])]
        return {**view(record), "live": live_of(record), "children": children}

    @app.post("/api/orgs/{key}/tokens", status_code=201)
    def mint(key: str, body: TokenBody):
        record = org_record(key)
        out = gateway(record["gateway"]).call("POST", f"/orgs/{record['org_id']}/tokens", body.model_dump())
        audit("org.token", record["org_id"], f"{body.role} {body.subject}")
        tell(
            record["tenant"],
            "token-created",
            org_name=record["name"],
            token_name=body.subject,
            role=body.role.capitalize(),
            created_by=who.get(),
            expires=day(datetime.now(UTC) + timedelta(seconds=out.get("expires_in", 0))),
            tokens_url=f"{mailer.settings.console_url}/connect",
        )
        return out

    @app.delete("/api/orgs/{key}")
    def delete_org(key: str):
        record = org_record(key)
        if orgs_where(parent=record["org_id"], gateway=record["gateway"]):
            raise Refusal("org_has_children")
        gateway(record["gateway"]).call("DELETE", f"/orgs/{record['org_id']}", query={"purge": "true"})
        if not record.get("hidden"):  # told while the tenant and its contact are still known
            tell(record["tenant"], "org-deleted", org_name=record["name"], deleted=day(datetime.now(UTC)))
        del store.data["orgs"][key]
        if record["parent"] is None:
            store.data["tenants"].pop(record["org_id"], None)
        store.save()
        audit("org.delete", record["org_id"])
        return {"deleted": True}

    @app.patch("/api/orgs/{key}")
    def change_org(key: str, body: OrgChange):
        record = org_record(key)
        changes = body.model_dump(exclude_none=True, exclude={"force"})
        reason = changes.pop("reason", None)
        if changes.get("plan_id") not in (None, record["plan_id"]):
            if changes["plan_id"] not in plans:
                raise Refusal("plan_unknown", 400, plan=changes["plan_id"])
            if app.state.subscribed(key) and not body.force:
                raise Refusal("org_plan_subscribed")
        before = {"status": record["status"], "plan_id": record["plan_id"], "limits": plan_of(record)["limits"]}
        if "limits" in changes:
            record["limits"] = {**record["limits"], **changes.pop("limits")}
        if "features" in changes:
            new = changes.pop("features")
            own = {} if new.pop("reset", False) else record.get("features") or {}
            if bad := [k for k in new.get("intelligence_features") or {} if k not in INTELLIGENCE_FEATURES]:
                raise Refusal("feature_unknown", feature=bad[0])
            if "intelligence" in new:
                own["intelligence"] = new["intelligence"]
            if "intelligence_features" in new:
                own["intelligence_features"] = new["intelligence_features"]
            record["features"] = {k: v for k, v in own.items() if v not in ({}, None)}
        record.update(changes)
        push(record)
        audit("org.update", record["org_id"], ", ".join(body.model_dump(exclude_none=True, exclude={"force"})))
        if record["synced"]:
            if record["status"] != before["status"]:
                if record["status"] == "suspended":
                    tell(
                        record["tenant"],
                        "org-suspended",
                        org_name=record["name"],
                        reason=reason or "a problem with your account",
                        since=day(datetime.now(UTC)),
                        billing_url=f"{mailer.settings.console_url}/billing",
                    )
                else:
                    tell(record["tenant"], "org-reactivated", org_name=record["name"])
            if record["plan_id"] != before["plan_id"] and top(record):
                old, new = plans[before["plan_id"]], plans[record["plan_id"]]
                tell(
                    record["tenant"],
                    "plan-changed",
                    tenant_name=record["name"],  # the plan is the organization's, never the account's
                    plan=new["name"],
                    old_plan=old["name"],
                    price=f"{money(new['price'])} a month" if new["price"] else "free",
                    effective="now",
                    plans_url=f"{mailer.settings.console_url}/billing",
                    limits=limit_changes(old, new),
                )
            elif record["plan_id"] == before["plan_id"] and not record.get("hidden") and (
                    changed := limit_changes(before, plan_of(record))):
                tell(record["tenant"], "limits-changed", org_name=record["name"], limits=changed,
                     plans_url=f"{mailer.settings.console_url}/billing")
        return view(record)

    @app.post("/api/models/upgrade")
    def upgrade(body: Upgrade):
        if body.to not in MODELS[body.kind]:
            raise Refusal("model_unknown", model=body.to, kind=body.kind)
        scoped = {
            "org": lambda r: key_of(r["gateway"], r["org_id"]) == body.target,
            "tenant": lambda r: r["tenant"] == body.target,
            "plan": lambda r: r["plan_id"] == body.target,
            "gateway": lambda r: r["gateway"] == body.target,
            "all": lambda r: True,
        }[body.scope]
        hit = [r for r in store.data["orgs"].values() if scoped(r) and not r.get("hidden")]
        if not hit:
            raise Refusal("upgrade_no_match")
        for record in hit:
            record["models"] = {**record["models"], body.kind: body.to}
            push(record)
        audit("model.upgrade", f"{body.scope}:{body.target or '*'}", f"{body.kind} to {body.to}")
        return {"updated": len(hit), "failed": sum(not r["synced"] for r in hit)}

    def modules_of(gid: str) -> dict:
        """A gateway's own module list, so the console shows what that gateway can really install."""
        wanted = store.data["plugins"].get(gid, {})
        held = store.data["plugin_jobs"].get(gid, {})
        jobs = [{"job_id": k, **v} for k, v in held.items() if v["state"] not in JOB_DONE]
        try:
            listed = gateway(gid).call("GET", "/modules", timeout=90)
        except (GatewayError, HTTPException) as e:
            return {**messages.failure(e, "gateway_error"), "wanted": wanted, "jobs": jobs}
        return {"extras": listed["extras"], "install_enabled": listed["install_enabled"], "wanted": wanted,
                "jobs": jobs}

    @app.get("/api/plugins")
    def plugins():
        return {"gateways": {gid: modules_of(gid) for gid in store.data["gateways"]}}

    @app.get("/api/gateways/{gateway_id}/plugins")
    def gateway_plugins(gateway_id: str):
        gateway(gateway_id)
        return modules_of(gateway_id)

    @app.post("/api/gateways/{gateway_id}/plugins")
    def change_plugin(gateway_id: str, body: PluginChange):
        payload = {"extra": body.name, **({"version": body.version} if body.version else {})}
        wanted = store.data["plugins"].setdefault(gateway_id, {})
        state, key = "applied", str(uuid.uuid4())
        g = gateway(gateway_id)
        try:
            # a gateway with module jobs answers 202 at once; an older one installs inline, for up to pip's 900 s
            out = g.call("POST", f"/modules/{body.action}", payload, headers={"Prefer": "respond-async",
                         "Idempotency-Key": key}, timeout=30 if abilities(gateway_id).get("module_jobs") else 900)
            if out.get("accepted") and out.get("job_id"):
                now = now_iso()
                jobs = store.data["plugin_jobs"].setdefault(gateway_id, {})
                jobs[out["job_id"]] = {"name": body.name, "action": body.action, "version": body.version,
                                       "state": "running" if out.get("state") != "queued" else "queued",
                                       "started_at": out.get("started_at") or now, "updated_at": now,
                                       "result": None, "error": None}
                store.save()
                what = f"{body.name} {body.version or ''} (started)".replace("  ", " ")
                audit(f"plugin.{body.action}", gateway_id, what)
                return JSONResponse({"name": body.name, "state": "running", "job_id": out["job_id"]}, status_code=202)
            wanted.pop(body.name, None)
        except GatewayError as e:
            if e.upstream == 404 and e.raw != "Not Found":
                raise Refusal("module_unknown", module=body.name, who=e.values["who"]) from None
            if (e.upstream, e.raw) not in ((404, "Not Found"), (405, "Method Not Allowed")):
                raise
            state = "pending"  # this gateway predates the modules API: the wanted state waits here
            wanted[body.name] = {"action": body.action, "version": body.version}
        store.save()
        audit(f"plugin.{body.action}", gateway_id, f"{body.name} {body.version or ''} ({state})".replace("  ", " "))
        return {"name": body.name, "state": state}

    def job_view(gateway_id: str, job_id: str, job: dict, **more) -> dict:
        """A plugin job as the console shows it; a failed one carries the sentence that says what to do."""
        out = {"job_id": job_id, **job, **more}
        if job["state"] == "failed":
            lost = (job.get("error") or {}).get("code") == "lost"
            name = (store.data["gateways"].get(gateway_id) or {}).get("name") or gateway_id
            out["message"] = messages.text("job_lost" if lost else "job_failed", module=job["name"],
                                           doing=messages.JOB_DOING.get(job["action"], "Changing"),
                                           who=messages.who(name))
        return out

    @app.get("/api/gateways/{gateway_id}/plugins/jobs/{job_id}")
    def plugin_job(gateway_id: str, job_id: str):
        """A plugin job as the gateway reports it; the outcome is audited once, when it ends."""
        job = store.data["plugin_jobs"].get(gateway_id, {}).get(job_id)
        if job is None:
            raise Refusal("job_unknown")
        if job["state"] not in JOB_DONE:
            try:
                out = gateway(gateway_id).call("GET", f"/modules/jobs/{job_id}")
                job.update({k: out.get(k) for k in ("state", "result", "error", "finished_at")})
            except GatewayError as e:
                if e.status != 404:  # the gateway is busy or away for a moment: the job is still what it was
                    return job_view(gateway_id, job_id, job, reachable=False, detail=e.detail)
                job.update(state="failed", error={"code": "lost", "detail": messages.text("job_lost")})
            job["updated_at"] = now_iso()
            if job["state"] in JOB_DONE:
                if job["state"] == "succeeded":
                    store.data["plugins"].get(gateway_id, {}).pop(job["name"], None)
                detail = (job.get("error") or {}).get("detail") or ""
                audit(f"plugin.{job['action']}", gateway_id,
                      f"{job['name']} {job['version'] or ''} ({job['state']}) {detail}".replace("  ", " ").strip())
            cutoff = (datetime.now(UTC) - timedelta(days=JOB_DAYS)).isoformat()
            jobs = store.data["plugin_jobs"][gateway_id]
            for old in [k for k, v in jobs.items() if v["state"] in JOB_DONE and v["updated_at"] < cutoff]:
                del jobs[old]
            store.save()
        return job_view(gateway_id, job_id, job, reachable=True)

    @app.get("/api/usage")
    def usage():
        rows = [
            {"gateway": r["gateway"], "org": r["org"], "day": r["day"], "counts": r["counts"]}
            for r in store.data["usage"].values() if not hidden(r["gateway"], r["org"])
        ]
        return {"usage": sorted(rows, key=lambda r: (r["day"], r["gateway"], r["org"]), reverse=True)}

    def month_usage(month: str) -> dict[str, dict]:
        """Each tenant's counts for the month, summed over its visible organizations."""
        used: dict[str, dict] = {}
        for row in store.data["usage"].values():
            record = store.data["orgs"].get(key_of(row["gateway"], row["org"]))
            if record and not record.get("hidden") and row["day"].startswith(month):
                add_counts(used.setdefault(record["tenant"], {}), row["counts"])
        return used

    def invoice_key(record: dict, month: str) -> str:
        """Where a manual invoice is kept: under the tenant for its own organization, as before, else the key."""
        org = record["tenant"] if record["org_id"] == record["tenant"] else key_of(record["gateway"], record["org_id"])
        return f"{org}|{month}"

    def under(record: dict) -> set[str]:
        """The organization and the visible ones inside it, whose usage its invoice carries."""
        inside, grown = {record["org_id"]}, True
        family = [r for r in store.data["orgs"].values() if r["gateway"] == record["gateway"]
                  and r["tenant"] == record["tenant"] and not r.get("hidden")]
        while grown:
            more = {r["org_id"] for r in family if r["parent"] in inside} - inside
            inside, grown = inside | more, bool(more)
        return inside

    def inside_rows(record: dict, month: str) -> list[dict]:
        """The month's usage rows of the organization and the visible ones inside it."""
        inside = under(record)
        return [r for r in store.data["usage"].values()
                if r["gateway"] == record["gateway"] and r["org"] in inside and r["day"].startswith(month)]

    def invoice_lines(record: dict, month: str) -> list[tuple[str, int]]:
        plan = plans[record["plan_id"]]
        searches = sum(r["counts"].get("searches", 0) for r in inside_rows(record, month))
        lines = [(f"{plan['name']} plan, {month}", plan["price"] * 100)]
        if cents := round(searches * plan.get("searches_per_1k_cents", 0) / 1000):
            lines.append((f"{searches:,} searches, {month}", cents))
        return lines

    def inside_usage(record: dict, month: str) -> dict:
        total: dict[str, int] = {}
        for r in inside_rows(record, month):
            add_counts(total, r["counts"])
        return total

    @app.get("/api/billing")
    def billing():
        month = this_month()
        rows = []
        for r in store.data["orgs"].values():  # one preview per organization at the top of its tenant
            sent = store.data["invoices"].get(invoice_key(r, month))
            if not top(r) or (r["status"] == "deleted" and not sent):  # gone from its gateway, never invoiced
                continue
            t = store.data["tenants"].get(r["tenant"]) or {}
            lines = invoice_lines(r, month)
            rows.append(
                {
                    "tenant_id": r["tenant"],
                    "name": t.get("name") or r["tenant"],
                    "email": t.get("email"),
                    "origin": t.get("origin", "control"),
                    "org_key": key_of(r["gateway"], r["org_id"]),
                    "org_name": r["name"],
                    "orgs": sum(store.data["orgs"][key_of(r["gateway"], o)]["status"] != "deleted" for o in under(r)),
                    "status": r["status"],
                    "usage": inside_usage(r, month),
                    "total": sum(cents for _, cents in lines) / 100,
                    "invoice": sent,
                    "lines": [{"description": text, "amount": cents / 100} for text, cents in lines],
                }
            )
        subs = {v.get("org_key"): {"id": k, **{f: v.get(f) for f in ("status", "plan", "current_period_end")}}
                for k, v in store.data["subscriptions"].items() if isinstance(v, dict)}
        per_org = []
        for r in orgs_where():  # a subscription belongs to a visible organization: a hidden root has none
            key = key_of(r["gateway"], r["org_id"])
            bill = r.get("billing") or {"status": "none"}
            per_org.append({
                "key": key, "org_id": r["org_id"], "name": r["name"], "tenant": r["tenant"],
                "tenant_name": (store.data["tenants"].get(r["tenant"]) or {}).get("name") or r["tenant"],
                "top": top(r),
                "plan_id": r["plan_id"], "plan": plans[r["plan_id"]]["name"], "price": plans[r["plan_id"]]["price"],
                "status": r["status"], "billing": {k: bill.get(k) for k in ("status", "renews_at", "cancel_at")},
                "subscription": subs.get(key),
                "manual_invoice": store.data["invoices"].get(invoice_key(r, month)) if top(r) else None,
            })
        return {
            "month": month,
            "invoices": sorted(rows, key=lambda r: (r["tenant_id"], r["org_name"].lower())),
            "orgs": sorted(per_org, key=lambda o: (o["tenant"], not o["top"], o["name"].lower())),
            "stripe": bool(settings.stripe_key),
            "total": sum(r["total"] for r in rows if r["status"] == "active"),
        }

    @app.post("/api/billing/{tenant_id}/invoice")
    def tenant_invoice(tenant_id: str):
        raise Refusal("invoice_per_org")

    @app.api_route("/api/tenants/{tenant_id}", methods=["PUT", "PATCH"])
    def tenant_change(tenant_id: str):
        raise Refusal("tenant_no_plan")

    @app.post("/api/orgs/{key}/invoice", status_code=201)
    def invoice(key: str, month: str | None = None):
        record = org_record(key)
        if not top(record):
            raise Refusal("invoice_child")
        tenant_id = record["tenant"]
        month = month or this_month()
        if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", month):
            raise Refusal("month_invalid")
        if not settings.stripe_key:
            raise Refusal("billing_not_configured")
        if tenant_id not in store.data["tenants"]:
            raise Refusal("tenant_unknown", tenant=tenant_id)
        if app.state.subscribed(key):
            raise Refusal("invoice_subscribed")
        if store.data["invoices"].get(invoice_key(record, month)):
            raise Refusal("invoice_done", month=month)
        tenant, lines = store.data["tenants"][tenant_id], invoice_lines(record, month)
        if not sum(cents for _, cents in lines):
            raise Refusal("invoice_nothing", month=month)
        subject = invoice_key(record, month).split("|")[0].replace(":", "-")
        try:
            made = Stripe(settings.stripe_key, settings.stripe_client).invoice(
                tenant_id, tenant["name"], tenant.get("email"), month, lines, tenant.get("stripe_customer"), subject
            )
        except StripeError as e:
            log.warning("payment provider refused the invoice for %s %s: %s", key, month, e)
            raise Refusal("invoice_failed") from None
        tenant["stripe_customer"] = made["customer"]
        store.data["invoices"][invoice_key(record, month)] = made
        store.save()
        audit("billing.invoice", key, f"{month} {made['id']}")
        total = sum(cents for _, cents in lines) / 100
        tell(
            tenant_id,
            "invoice",
            number=made["id"],
            amount=money(total),
            subtotal=money(total),
            tax=money(0),
            issued=day(datetime.now(UTC)),
            due=day(datetime.now(UTC) + timedelta(days=14)),
            period=datetime.strptime(month, "%Y-%m").strftime("%B %Y"),
            pay_url=made.get("url") or mailer.settings.console_url,
            lines=[{"description": text, "detail": month, "amount": money(cents / 100)} for text, cents in lines],
        )
        return made

    @app.post("/api/public/signup", status_code=201)
    def signup(request: Request, body: Signup):
        if not settings.signup_gateway:
            raise Refusal("signup_closed")
        ip, now = request.client.host if request.client else "?", time.monotonic()
        recent = [t for t in signups.get(ip, []) if now - t < 3600]
        if len(recent) >= SIGNUPS_PER_HOUR:
            raise Refusal("signup_too_many")
        signups[ip] = [*recent, now]
        who.set(f"signup:{body.email}")
        created = make_tenant(body.tenant_id, body.name, settings.signup_gateway, signup_plan, body.email)
        if not created["synced"]:
            raise Refusal("signup_failed")
        out = gateway(settings.signup_gateway).call(
            "POST", f"/orgs/{body.tenant_id}/tokens", {"subject": body.email, "role": "admin"}
        )
        audit("signup.token", body.tenant_id, body.email)
        welcome(body.tenant_id, None)
        return {
            "tenant_id": body.tenant_id,
            "token": out["token"],
            "gateway": store.data["gateways"][settings.signup_gateway]["url"],
        }

    core = Core(store, plans, settings, mailer, idp, gateway, push, orgs_where, org_record, key_of, plan_of, abilities,
                tell, audit, auth)
    mount_directory(app, core, sync_agents)
    mount_mail(app, core)
    mount_intelligence(app, core)
    mount_portal(app, core)
    mount_billing(app, core)
    events.mount(app, hub, store)
    app.state.events, store.watch = hub, events.Watch(store.data, hub.publish)

    @app.get("/api/me")
    def me(request: Request):
        return {**(auth.user(request) or {}), "auth": auth.enabled, "stripe": bool(settings.stripe_key)}

    @app.get("/healthz")
    def healthz():
        return {"ok": True}

    @app.get("/auth/login")
    def login():
        if not auth.enabled:
            return RedirectResponse("/")
        url, flow = auth.start()
        out = RedirectResponse(url)
        out.set_cookie(FLOW, flow, max_age=600, httponly=True, samesite="lax", secure=auth.base_url.startswith("https"))
        return out

    def idp_email(sub: str) -> str | None:
        """The email the identity provider's admin API holds for this subject, if it can say."""
        if idp is None or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", sub):
            return None
        try:
            return ((idp.get(f"/users/{sub}").get("attributes") or {}).get("email") or "").strip().lower() or None
        except (IdpError, ValueError, AttributeError):
            return None

    def customer_seen() -> None:
        """Someone signed in as a customer: from now on the first-admin fallback is closed for good."""
        if auth.portal and not store.data.get("customer_seen"):
            store.data["customer_seen"] = now_iso()
            store.save()

    def console_owner(claims: dict) -> str | None:
        """Admin for the console owner (kept as issuer and subject), None for anyone else.

        Fresh install: the first admin is someone in CP_ADMIN_GROUP, or, with CP_FIRST_ADMIN on, the person whose
        verified email or subject equals CP_FIRST_ADMIN_EMAIL, while no owner, tenant or customer sign-in exists yet
        (with CP_PORTAL=off and no CP_FIRST_ADMIN_EMAIL, the first person to sign in, as before).
        """
        iss, sub, email = claims.get("iss"), str(claims["sub"]), (verified_email(claims) or "").lower()
        now, held = now_iso(), store.data.get("owner")
        asked = idp_email(sub) if isinstance(held, str) and held and email != held.strip().lower() else None
        with store.lock:  # the identity provider is asked above, never while the store is locked
            held = store.data.get("owner")
            if isinstance(held, dict):  # the owner keeps admin even after CP_FIRST_ADMIN is turned off
                if held.get("iss") == iss and held.get("sub") == sub:
                    return "admin"
                return customer_seen()
            if isinstance(held, str) and held:  # an owner kept by email (older releases): upgraded at next sign-in
                legacy = held.strip().lower()
                if (email and email == legacy) or asked == legacy:
                    store.data["owner"] = {"iss": iss, "sub": sub, "email": held, "since": now}
                    store.save()
                    store.audit("owner.upgrade", sub, "the console owner is now kept by issuer and subject", held)
                    return "admin"
                return customer_seen()
            if not auth.first_admin or store.data.get("customer_seen") or store.data["tenants"]:
                return customer_seen()
            wanted = auth.first_admin_id or ""
            if wanted and wanted.lower() != email and wanted != sub:
                return customer_seen()
            if not wanted and auth.portal:  # with the portal open, an unnamed first admin would be anyone
                return customer_seen()
            store.data["owner"] = {"iss": iss, "sub": sub, "email": email or None, "since": now}
            store.save()
            store.audit("owner.claim", sub, "the first admin of this console", email or sub)
            return "admin"

    @app.get("/auth/callback")
    def callback(request: Request, code: str, state: str):
        session = auth.finish(code, state, request.cookies.get(FLOW, ""), console_owner)
        out = RedirectResponse("/")
        out.set_cookie(
            COOKIE, session, max_age=8 * 3600, httponly=True, samesite="lax", secure=auth.base_url.startswith("https")
        )
        out.delete_cookie(FLOW)
        return out

    @app.get("/auth/logout")
    def logout():
        out = RedirectResponse("/")
        out.delete_cookie(COOKIE)
        return out

    if (STATIC / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")

    @app.get("/{path:path}")
    def console(path: str):
        """The console is one page: files that exist are served, every other address opens it."""
        if path.startswith(("api/", "auth/", "docs", "redoc", "openapi")):
            raise Refusal("not_found")
        target = (STATIC / path).resolve()
        if path and target.is_file() and STATIC.resolve() in target.parents:
            return FileResponse(target)
        if not (STATIC / "index.html").is_file():
            raise Refusal("console_missing")
        return FileResponse(STATIC / "index.html")

    return app


def check_bind(auth: Auth, host: str, allow_open: bool = False) -> None:
    """CP_AUTH=off makes everyone an admin: refuse it on any address other than loopback, unless allowed."""
    if auth.enabled or allow_open:
        return
    try:
        loopback = host == "localhost" or ipaddress.ip_address(host.strip("[]")).is_loopback
    except ValueError:
        loopback = False
    if not loopback:
        raise SystemExit(f"CP_AUTH=off only binds to a loopback address, not {host}: set CP_HOST=127.0.0.1")


def main() -> None:
    auth, host = Auth.from_env(), os.environ.get("CP_HOST", "127.0.0.1")
    check_bind(auth, host, os.environ.get("CP_AUTH_OFF_ANYWHERE") == "1")
    store = open_store(os.environ.get("CP_DSN"), Path(os.environ.get("CP_DATA", "data/cp.json")))
    app = build_app(store, auth, Settings.from_env(), poll=True, mailer=Mailer(MailSettings.from_env(), store=store))
    events.serve(app, app.state.events, host=host, port=int(os.environ.get("CP_PORT", "8200")), proxy_headers=True)


if __name__ == "__main__":
    main()
