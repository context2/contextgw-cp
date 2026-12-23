# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The control plane's API and its admin console: one place to run every gateway, tenant, organization and plugin."""

import copy
import os
import re
import time
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from cp import poller
from cp.auth import COOKIE, FLOW, Auth
from cp.catalog import LIMITS, MODELS, PLANS
from cp.gateway import Gateway, GatewayError
from cp.idp import IdpError, ThunderID, account
from cp.mailer import Mailer, MailError, MailSettings
from cp.store import Store, open_store
from cp.stripe import Stripe, StripeError
from cp.vault import Vault

HANDLE = r"^[a-z0-9][a-z0-9-]{0,39}$"
STATIC = Path(__file__).parent / "static"
HOST = "control.cxt2.xyz"
PUBLIC = ("/api/public/", "/assets/", "/auth/", "/healthz", "/signup", "/favicon.svg", "/img/")
SIGNUPS_PER_HOUR = 5
who: ContextVar[str] = ContextVar("who", default="system")


@dataclass
class Settings:
    issuer: str = HOST  # the `iss` of the tokens this service signs for gateways
    poll_seconds: int = 60
    signup_gateway: str | None = None  # the gateway new self-serve tenants land on; unset turns sign-up off
    stripe_key: str | None = None
    secret_key: str | None = None  # a Fernet key that encrypts gateway secrets at rest
    gateway_client: httpx.Client | None = None  # tests pass a client that talks to a fake gateway
    stripe_client: httpx.Client | None = None
    idp_url: str | None = None  # ThunderID, where the accounts live
    idp_client_id: str | None = None
    idp_client_secret: str | None = None
    idp_resource: str | None = None  # the resource server the management token is for (ThunderID asks for one)
    idp_client: httpx.Client | None = None
    gateway_seed: dict | None = None  # a gateway to register at start: id, name, url, secret, region

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ.get
        return cls(
            env("CP_ISSUER", HOST),
            int(env("CP_POLL_SECONDS", "60")),
            env("CP_SIGNUP_GATEWAY"),
            env("CP_STRIPE_KEY"),
            env("CP_SECRET_KEY"),
            idp_url=env("CP_IDP_URL"),
            idp_client_id=env("CP_IDP_CLIENT_ID"),
            idp_client_secret=env("CP_IDP_CLIENT_SECRET"),
            idp_resource=env("CP_IDP_RESOURCE"),
            gateway_seed=seed_from_env(env),
        )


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


class TenantBody(BaseModel):
    email: str | None = Field(
        None, pattern=r"^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,120}\.[A-Za-z]{2,}$"
    )  # who the tenant's mail goes to
    tenant_id: str = Field(pattern=HANDLE)
    name: str
    gateway: str
    plan_id: Literal["basic", "pro"] = "basic"


class OrgBody(BaseModel):
    org_id: str = Field(pattern=HANDLE)
    name: str
    tenant: str
    parent: str | None = None
    plan_id: Literal["basic", "pro"] | None = None


class MailTest(BaseModel):
    template: str
    to: str = Field(pattern=r"^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,120}\.[A-Za-z]{2,}$")


class OrgChange(BaseModel):
    reason: str | None = Field(
        None, max_length=120
    )  # said in the mail to the tenant when the organization is suspended
    status: Literal["active", "suspended"] | None = None
    plan_id: Literal["basic", "pro"] | None = None
    limits: dict[str, int] | None = None


class Signup(BaseModel):
    tenant_id: str = Field(pattern=HANDLE)
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(pattern=r"^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,120}\.[A-Za-z]{2,}$")


class PlanBody(BaseModel):
    name: str
    price: int = Field(ge=0)
    searches_per_1k_cents: int = Field(0, ge=0)  # what 1000 searches add to the month's invoice
    limits: dict[str, int]
    features: dict
    models: dict[str, str]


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
        stop = poller.start(store, gateway, settings.poll_seconds, after=usage_alerts) if poll else None
        yield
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
                    return JSONResponse({"detail": "sign in"}, status_code=401)
                return RedirectResponse("/auth/login")
            if user["role"] != "admin" and request.method not in ("GET", "HEAD"):
                return JSONResponse({"detail": "viewers cannot change anything"}, status_code=403)
            who.set(user["sub"])
        return await call_next(request)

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
            mailer.queue(template, to, {"tenant_name": store.data["tenants"][tenant_id]["name"], "email": to, **data})

    def usage_alerts() -> None:
        """One mail when an organization passes 80% of today's searches, and one when it reaches the limit."""
        today = datetime.now(UTC).strftime("%Y-%m-%d")
        sent = store.data.setdefault("mail_sent", {})
        for stale in [k for k in sent if f"|{today}|" not in k]:
            del sent[stale]
        for row in list(store.data["usage"].values()):
            record = store.data["orgs"].get(key_of(row["gateway"], row["org"]))
            cap = plan_of(record)["limits"].get("searches_per_day") if record else None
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
    def gateway_failed(_, e: GatewayError):
        return JSONResponse({"detail": e.detail}, status_code=e.status if e.status != 401 else 502)

    def gateway(gateway_id: str) -> Gateway:
        record = store.data["gateways"].get(gateway_id)
        if record is None:
            raise HTTPException(404, f"gateway '{gateway_id}' is not registered")
        try:
            return Gateway(record["url"], vault.unseal(record["secret"]), settings.issuer, settings.gateway_client)
        except ValueError as e:
            raise HTTPException(500, str(e)) from None

    def org_record(key: str) -> dict:
        record = store.data["orgs"].get(key)
        if record is None:
            raise HTTPException(404, f"organization '{key}' not found")
        return record

    def key_of(gateway_id: str, org_id: str) -> str:
        return f"{gateway_id}:{org_id}"

    def plan_of(record: dict) -> dict:
        """The plan as the gateway keeps it: the catalog's plan, with this organization's own limits and models."""
        plan = plans[record["plan_id"]]
        return {
            "id": record["plan_id"],
            "limits": {**plan["limits"], **record["limits"]},
            "features": plan["features"],
            "models": {**plan["models"], **record["models"]},
        }

    def push(record: dict) -> dict:
        """Send the whole organization: the gateway resets any field a PUT leaves out."""
        body = {
            "name": record["name"],
            "parent": record["parent"],
            "status": record["status"],
            "description": record["tenant"],
            "plan": plan_of(record),
        }
        try:
            gateway(record["gateway"]).call("PUT", f"/orgs/{record['org_id']}", body)
            record["synced"], record["error"] = True, None
        except GatewayError as e:
            record["synced"], record["error"] = False, e.detail
        store.save()
        return record

    def view(record: dict) -> dict:
        plan = plan_of(record)
        return {**record, "plan": plan, "plan_name": plans[record["plan_id"]]["name"]}

    def orgs_where(**match) -> list[dict]:
        return [r for r in store.data["orgs"].values() if all(r.get(k) == v for k, v in match.items())]

    @app.get("/api/catalog")
    def catalog():
        return {"plans": plans, "models": MODELS, "limits": LIMITS}

    app.state.usage_alerts = usage_alerts

    @app.put("/api/plans/{plan_id}")
    def edit_plan(plan_id: Literal["basic", "pro"], body: PlanBody):
        if unknown := sorted(set(body.limits) - set(LIMITS)):
            raise HTTPException(400, f"{unknown[0]} is not a limit the gateway enforces")
        for kind, model in body.models.items():
            if model not in MODELS.get(kind, ()):
                raise HTTPException(400, f"{model} is not a {kind} in the catalog")
        plans[plan_id] = body.model_dump()
        store.save()
        members = [r for r in store.data["orgs"].values() if r["plan_id"] == plan_id]
        for record in members:
            push(record)
        audit("plan.update", plan_id, f"pushed to {len(members)} organizations")
        return {"updated": len(members), "failed": sum(not r["synced"] for r in members)}

    @app.get("/api/overview")
    def overview(audit: int = 12):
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
        orgs = [view(r) for r in store.data["orgs"].values()]
        mrr = sum(
            plans[r["plan_id"]]["price"]
            for r in store.data["orgs"].values()
            if r["status"] == "active" and r["parent"] is None
        )
        return {
            "gateways": gateways,
            "tenants": len(store.data["tenants"]),
            "orgs": len(orgs),
            "suspended": sum(o["status"] == "suspended" for o in orgs),
            "mrr": mrr,
            "unsynced": sum(not o["synced"] for o in orgs),
            "audit": store.data["audit"][:audit],
        }

    idp = (
        ThunderID(
            settings.idp_url,
            settings.idp_client_id or "",
            settings.idp_client_secret or "",
            settings.idp_client,
            settings.idp_resource,
        )
        if settings.idp_url
        else None
    )

    @app.get("/api/users")
    def users(tenant: str | None = None):
        """The accounts in the identity provider, each tied to the tenant and organization whose handle is its unit."""
        if idp is None:
            return {"configured": False, "users": []}
        by_handle = {r["org_id"]: r for r in store.data["orgs"].values()}
        try:
            found = [account(u) for u in idp.users()]
        except IdpError as e:
            raise HTTPException(e.status, e.detail) from None
        for row in found:
            record = by_handle.get(row["ou"] or "")
            row["org"], row["tenant"] = (record["org_id"], record["tenant"]) if record else (None, None)
        return {"configured": True, "users": [u for u in found if tenant is None or u["tenant"] == tenant]}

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

    @app.get("/api/gateways")
    def gateways():
        return {
            "gateways": [
                {"gateway_id": k, **{f: v[f] for f in ("name", "url", "region")}}
                for k, v in store.data["gateways"].items()
            ]
        }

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
        rows = []
        for tid, t in store.data["tenants"].items():
            members = orgs_where(tenant=tid)
            top = org_record(key_of(t["gateway"], tid))
            rows.append(
                {
                    "tenant_id": tid,
                    **t,
                    "orgs": len(members),
                    "status": top["status"],
                    "plan_name": plans[top["plan_id"]]["name"],
                    "synced": all(o["synced"] for o in members),
                }
            )
        return {"tenants": rows}

    def make_tenant(tenant_id: str, name: str, gateway_id: str, plan_id: str, email: str | None = None) -> dict:
        gateway(gateway_id)
        if tenant_id in store.data["tenants"] or any(
            r["org_id"] == tenant_id for r in store.data["orgs"].values() if r["gateway"] == gateway_id
        ):
            raise HTTPException(409, f"'{tenant_id}' is taken")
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
        }
        store.data["tenants"][tenant_id] = {"name": name, "gateway": gateway_id, **({"email": email} if email else {})}
        store.data["orgs"][key_of(gateway_id, tenant_id)] = record
        push(record)
        audit("tenant.create", tenant_id, f"{plan_id} on {gateway_id}")
        return view(record)

    @app.post("/api/tenants", status_code=201)
    def create_tenant(body: TenantBody):
        return make_tenant(body.tenant_id, body.name, body.gateway, body.plan_id, body.email)

    def live_of(record: dict) -> dict:
        try:
            return gateway(record["gateway"]).call("GET", f"/orgs/{record['org_id']}/usage")
        except (GatewayError, HTTPException) as e:
            return {"error": getattr(e, "detail", str(e))}

    @app.get("/api/orgs")
    def orgs(tenant: str | None = None, detail: bool = False):
        rows = orgs_where(tenant=tenant) if tenant else list(store.data["orgs"].values())
        return {"orgs": [{**view(r), "live": live_of(r)} if detail else view(r) for r in rows]}

    @app.post("/api/orgs", status_code=201)
    def create_org(body: OrgBody):
        tenant = store.data["tenants"].get(body.tenant)
        if tenant is None:
            raise HTTPException(404, f"tenant '{body.tenant}' not found")
        parent = org_record(key_of(tenant["gateway"], body.parent or body.tenant))
        if (key := key_of(tenant["gateway"], body.org_id)) in store.data["orgs"]:
            raise HTTPException(409, f"organization '{body.org_id}' exists")
        record = {
            "gateway": tenant["gateway"],
            "org_id": body.org_id,
            "tenant": body.tenant,
            "name": body.name,
            "parent": parent["org_id"],
            "status": "active",
            "plan_id": body.plan_id or parent["plan_id"],
            "limits": {},
            "models": dict(parent["models"]),
            "synced": False,
            "error": None,
        }
        store.data["orgs"][key] = record
        push(record)
        audit("org.create", body.org_id, f"under {parent['org_id']}")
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
            raise HTTPException(400, "delete this organization's children first")
        gateway(record["gateway"]).call("DELETE", f"/orgs/{record['org_id']}", query={"purge": "true"})
        del store.data["orgs"][key]
        if record["parent"] is None:
            store.data["tenants"].pop(record["org_id"], None)
        store.save()
        audit("org.delete", record["org_id"])
        return {"deleted": True}

    @app.patch("/api/orgs/{key}")
    def change_org(key: str, body: OrgChange):
        record = org_record(key)
        changes = body.model_dump(exclude_none=True)
        reason = changes.pop("reason", None)
        before = {"status": record["status"], "plan_id": record["plan_id"]}
        if "limits" in changes:
            record["limits"] = {**record["limits"], **changes.pop("limits")}
        record.update(changes)
        push(record)
        audit("org.update", record["org_id"], ", ".join(body.model_dump(exclude_none=True)))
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
            if record["plan_id"] != before["plan_id"] and record["parent"] is None:
                old, new = plans[before["plan_id"]], plans[record["plan_id"]]
                names = {k: k.replace("_", " ").capitalize() for k in {*old["limits"], *new["limits"]}}
                tell(
                    record["tenant"],
                    "plan-changed",
                    plan=new["name"],
                    old_plan=old["name"],
                    price=f"${new['price']} a month",
                    effective="now",
                    plans_url=f"{mailer.settings.console_url}/billing",
                    limits=[
                        {"name": names[k], "old": f"{old['limits'].get(k, 0):,}", "now": f"{new['limits'].get(k, 0):,}"}
                        for k in new["limits"]
                        if old["limits"].get(k) != new["limits"][k]
                    ],
                )
        return view(record)

    @app.post("/api/models/upgrade")
    def upgrade(body: Upgrade):
        if body.to not in MODELS[body.kind]:
            raise HTTPException(400, f"{body.to} is not a {body.kind} in the catalog")
        scoped = {
            "org": lambda r: key_of(r["gateway"], r["org_id"]) == body.target,
            "tenant": lambda r: r["tenant"] == body.target,
            "plan": lambda r: r["plan_id"] == body.target,
            "gateway": lambda r: r["gateway"] == body.target,
            "all": lambda r: True,
        }[body.scope]
        hit = [r for r in store.data["orgs"].values() if scoped(r)]
        if not hit:
            raise HTTPException(404, "no organization matches that scope")
        for record in hit:
            record["models"] = {**record["models"], body.kind: body.to}
            push(record)
        audit("model.upgrade", f"{body.scope}:{body.target or '*'}", f"{body.kind} to {body.to}")
        return {"updated": len(hit), "failed": sum(not r["synced"] for r in hit)}

    def modules_of(gid: str) -> dict:
        """A gateway's own module list, so the console shows what that gateway can really install."""
        wanted = store.data["plugins"].get(gid, {})
        try:
            listed = gateway(gid).call("GET", "/modules")
        except (GatewayError, HTTPException) as e:
            return {"error": getattr(e, "detail", str(e)), "wanted": wanted}
        return {"extras": listed["extras"], "install_enabled": listed["install_enabled"], "wanted": wanted}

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
        state = "applied"
        try:
            gateway(gateway_id).call("POST", f"/modules/{body.action}", payload)
            wanted.pop(body.name, None)
        except GatewayError as e:
            if (e.status, e.detail) not in ((404, "Not Found"), (405, "Method Not Allowed")):
                raise
            state = "pending"  # this gateway predates the modules API: the wanted state waits here
            wanted[body.name] = {"action": body.action, "version": body.version}
        store.save()
        audit(f"plugin.{body.action}", gateway_id, f"{body.name} {body.version or ''} ({state})".replace("  ", " "))
        return {"name": body.name, "state": state}

    @app.get("/api/usage")
    def usage():
        rows = [
            {"gateway": r["gateway"], "org": r["org"], "day": r["day"], "counts": r["counts"]}
            for r in store.data["usage"].values()
        ]
        return {"usage": sorted(rows, key=lambda r: (r["day"], r["gateway"], r["org"]), reverse=True)}

    def month_usage(month: str) -> dict[str, dict]:
        used: dict[str, dict] = {}
        for row in store.data["usage"].values():
            record = store.data["orgs"].get(key_of(row["gateway"], row["org"]))
            if record and row["day"].startswith(month):
                total = used.setdefault(record["tenant"], {})
                for name, n in row["counts"].items():
                    total[name] = total.get(name, 0) + n
        return used

    def invoice_lines(tenant_id: str, month: str) -> tuple[dict, list[tuple[str, int]]]:
        tenant = store.data["tenants"][tenant_id]
        plan = plans[org_record(key_of(tenant["gateway"], tenant_id))["plan_id"]]
        searches = month_usage(month).get(tenant_id, {}).get("searches", 0)
        lines = [(f"{plan['name']} plan, {month}", plan["price"] * 100)]
        if cents := round(searches * plan.get("searches_per_1k_cents", 0) / 1000):
            lines.append((f"{searches:,} searches, {month}", cents))
        return tenant, lines

    @app.get("/api/billing")
    def billing():
        month = datetime.now(UTC).strftime("%Y-%m")
        used, rows = month_usage(month), []
        for tid, t in store.data["tenants"].items():
            top = org_record(key_of(t["gateway"], tid))
            _, lines = invoice_lines(tid, month)
            sent = store.data["invoices"].get(f"{tid}|{month}")
            rows.append(
                {
                    "tenant_id": tid,
                    "name": t["name"],
                    "plan": plans[top["plan_id"]]["name"],
                    "status": top["status"],
                    "base": plans[top["plan_id"]]["price"],
                    "usage": used.get(tid, {}),
                    "total": sum(cents for _, cents in lines) / 100,
                    "invoice": sent,
                    "lines": [{"description": text, "amount": cents / 100} for text, cents in lines],
                }
            )
        return {
            "month": month,
            "invoices": rows,
            "stripe": bool(settings.stripe_key),
            "total": sum(r["total"] for r in rows if r["status"] == "active"),
        }

    @app.post("/api/billing/{tenant_id}/invoice", status_code=201)
    def invoice(tenant_id: str, month: str | None = None):
        month = month or datetime.now(UTC).strftime("%Y-%m")
        if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", month):
            raise HTTPException(400, "month is YYYY-MM")
        if not settings.stripe_key:
            raise HTTPException(503, "Stripe is not configured: set CP_STRIPE_KEY")
        if tenant_id not in store.data["tenants"]:
            raise HTTPException(404, f"tenant '{tenant_id}' not found")
        if held := store.data["invoices"].get(f"{tenant_id}|{month}"):
            raise HTTPException(409, f"{month} is already invoiced: {held['id']}")
        tenant, lines = invoice_lines(tenant_id, month)
        try:
            made = Stripe(settings.stripe_key, settings.stripe_client).invoice(
                tenant_id, tenant["name"], tenant.get("email"), month, lines, tenant.get("stripe_customer")
            )
        except StripeError as e:
            raise HTTPException(502, f"Stripe refused the invoice: {e}") from None
        tenant["stripe_customer"] = made["customer"]
        store.data["invoices"][f"{tenant_id}|{month}"] = made
        store.save()
        audit("billing.invoice", tenant_id, f"{month} {made['id']}")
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
            raise HTTPException(404, "sign-up is not open")
        ip, now = request.client.host if request.client else "?", time.monotonic()
        recent = [t for t in signups.get(ip, []) if now - t < 3600]
        if len(recent) >= SIGNUPS_PER_HOUR:
            raise HTTPException(429, "too many sign-ups from this address: try again later")
        signups[ip] = [*recent, now]
        who.set(f"signup:{body.email}")
        created = make_tenant(body.tenant_id, body.name, settings.signup_gateway, "basic", body.email)
        if not created["synced"]:
            raise HTTPException(502, "the gateway could not create the account yet: try again later")
        out = gateway(settings.signup_gateway).call(
            "POST", f"/orgs/{body.tenant_id}/tokens", {"subject": body.email, "role": "admin"}
        )
        audit("signup.token", body.tenant_id, body.email)
        tell(body.tenant_id, "welcome", first_name=body.email.split("@")[0].replace(".", " ").title().split()[0])
        return {
            "tenant_id": body.tenant_id,
            "token": out["token"],
            "gateway": store.data["gateways"][settings.signup_gateway]["url"],
        }

    @app.get("/api/mail")
    def mail_status():
        log = store.data.get("mail", [])
        return {
            "configured": mailer.configured,
            "transport": mailer.settings.transport,
            "sender": mailer.settings.sender,
            "host": mailer.settings.host if mailer.settings.transport == "smtp" else "api.resend.com",
            "api": mailer.client is not None,
            "sent": sum(m["state"] == "sent" for m in log),
            "failed": sum(m["state"] == "failed" for m in log),
            "templates": [
                {"id": k, "name": v["name"], "group": v["group"], "subject": mailer.sample_subject(k)}
                for k, v in mailer.index.items()
            ],
        }

    @app.get("/api/mail/templates/{template}")
    def mail_template(template: str):
        try:
            sample = mailer.sample(template)
            shown = mailer.render(template, sample)
        except MailError as e:
            raise HTTPException(404, str(e)) from None
        return {
            "id": template,
            **{f: mailer.index[template][f] for f in ("name", "group")},
            "subject": shown.subject,
            "html": shown.html,
            "text": shown.text,
        }

    @app.post("/api/mail/test")
    def mail_test(body: MailTest):
        """Send a template, filled with its sample, to one address."""
        if body.template not in mailer.index:
            raise HTTPException(404, f"no mail template '{body.template}'")
        entry = mailer.send(body.template, body.to, mailer.sample(body.template))
        audit("mail.test", body.template, f"to {body.to}: {entry['state']}")
        if entry["state"] == "failed":
            raise HTTPException(502, entry["error"])
        return entry

    @app.get("/api/mail/log")
    def mail_log():
        return {"mail": store.data.get("mail", [])}

    @app.get("/api/mail/log/{entry_id}")
    def mail_delivery(entry_id: str):
        """The log entry, with what Resend says happened to it when its API key is set."""
        entry = next((m for m in store.data.get("mail", []) if m["id"] == entry_id), None)
        if entry is None:
            raise HTTPException(404, "no such message")
        try:
            return {**entry, "delivery": mailer.delivery(entry["provider_id"]) if entry["provider_id"] else None}
        except MailError as e:
            raise HTTPException(502, str(e)) from None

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

    @app.get("/auth/callback")
    def callback(request: Request, code: str, state: str):
        def owner(who: str) -> str | None:
            """The first person to sign in, when no group has been set up yet, owns the console; it is kept for them."""
            if store.data.setdefault("owner", who) != who:
                return None
            store.save()
            return "admin"

        session = auth.finish(code, state, request.cookies.get(FLOW, ""), owner)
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
            raise HTTPException(404, "not found")
        target = (STATIC / path).resolve()
        if path and target.is_file() and STATIC.resolve() in target.parents:
            return FileResponse(target)
        if not (STATIC / "index.html").is_file():
            raise HTTPException(503, "the console is not built: run pnpm build in console/")
        return FileResponse(STATIC / "index.html")

    return app


def main() -> None:
    import uvicorn

    store = open_store(os.environ.get("CP_DSN"), Path(os.environ.get("CP_DATA", "data/cp.json")))
    app = build_app(
        store, Auth.from_env(), Settings.from_env(), poll=True, mailer=Mailer(MailSettings.from_env(), store=store)
    )
    uvicorn.run(
        app,
        host=os.environ.get("CP_HOST", "127.0.0.1"),
        port=int(os.environ.get("CP_PORT", "8200")),
        proxy_headers=True,
    )


if __name__ == "__main__":
    main()
