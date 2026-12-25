# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import jwt
import pytest
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.testclient import TestClient

from cp.app import Settings, build_app
from cp.catalog import ADAPTER1_LIMITS, SKILL_FEATURES
from cp.gateway import Gateway
from cp.store import Store

SECRET = "a-shared-secret-of-at-least-32-characters"
ISSUER = "control.test"


class FakeGateway:
    """The gateway's control API in memory: it checks the signed token and keeps what the control plane pushed."""

    def __init__(self):
        self.connected, self.orgs, self.puts, self.rows, self.modules = False, {}, [], [], True
        self.module_calls, self.purges, self.refuse = [], [], None
        self.adapter, self.tenants, self.tenants_fail, self.jobs, self.module_headers = 1, [], False, {}, []
        self.seen_agents: list[dict] = []
        self.skills = False  # a gateway with the skills registry: its manifest lists the keys, its gauges the counts
        self.playground = False  # a gateway that knows the playground insights switch
        self.registered: list[dict] = []  # adapter 3: agent tokens issued on the gateway
        self.secret, self.down_hosts = SECRET, set()  # the secret it checks; hosts that never answer
        self.intelligence = {"enabled": True, "provider": {"type": "typesafe", "model": "ts-large"},
                             "features": {"rerank": False, "agent_routing": True}, "opt_in": ["rerank"],
                             "policy_version": "v1", "policies": {"route": {"threshold": 0.7}}, "by_type": {},
                             "settings": {"cache_ttl": 300, "price_per_million": 2.0}}
        self.intelligence_puts: list[tuple[str, dict]] = []
        self.app = FastAPI()
        api = self.app

        @api.middleware("http")
        async def away(request: Request, call_next):
            if request.url.hostname in self.down_hosts:
                return JSONResponse({"detail": "no route to host"}, status_code=503)
            return await call_next(request)

        def check(authorization: str | None) -> None:
            try:
                jwt.decode((authorization or "")[7:], self.secret, algorithms=["HS256"], audience="contextgw-control",
                           issuer=ISSUER, options={"require": ["exp", "iat", "iss", "aud", "sub"]})
            except jwt.PyJWTError as e:
                raise HTTPException(401, str(e)) from None

        @api.get("/cx/v1/control/manifest")
        def manifest(authorization: str | None = Header(None)):
            check(authorization)
            if self.adapter < 2:
                return {"adapter": 1, "version": "0.9.5", "connected": self.connected}
            limits = {name: name for name in (*ADAPTER1_LIMITS, "orgs")}
            out = {"adapter": 2, "version": "0.12.0", "connected": self.connected, "limits": limits,
                   "plan_keys": ["id", "name", "limits", "features", "models"], "tenants": True,
                   "module_jobs": True, "agents": True}
            if self.skills:
                out["limits"] |= {"skills": "skills", "skill_bytes": "skill_bytes"}
                out["features"] = ["intelligence", "memory", "skills"]
            if self.adapter >= 3:
                out |= {"adapter": 3, "version": "0.13.0", "people": True, "org_billing": True,
                        "agents_registered": True, "intelligence": True, "intelligence_features": [
                            "rerank", *(SKILL_FEATURES if self.skills else ()),
                            *(["playground_insights"] if self.playground else ())],
                        "plan_keys": [*out["plan_keys"], "billing"]}
            return out

        @api.get("/cx/v1/control/tenants")
        def tenants(authorization: str | None = Header(None)):
            check(authorization)
            if self.tenants_fail:
                raise HTTPException(500, "tenants are broken")
            return {"tenants": self.tenants}

        @api.get("/cx/v1/control/agents")
        def agents(authorization: str | None = Header(None)):
            check(authorization)
            return {"agents": self.seen_agents, **({"registered": self.registered} if self.adapter >= 3 else {})}

        @api.get("/cx/v1/control/intelligence")
        def intelligence(authorization: str | None = Header(None)):
            check(authorization)
            return self.intelligence

        @api.put("/cx/v1/control/intelligence/{what}")
        async def intelligence_put(what: str, request: Request, authorization: str | None = Header(None)):
            check(authorization)
            body = await request.json()
            self.intelligence_puts.append((what, body))
            if what == "features":
                self.intelligence["features"] |= body["features"]
                return self.intelligence["features"]
            return {"version": "v2", "policies": body["policies"]}

        @api.get("/cx/v1/control/modules/jobs/{job_id}")
        def job(job_id: str, authorization: str | None = Header(None)):
            check(authorization)
            if job_id not in self.jobs:
                raise HTTPException(404, "no such job")
            return self.jobs[job_id]

        @api.post("/cx/v1/control/connect")
        def connect(authorization: str | None = Header(None)):
            check(authorization)
            self.connected = True
            return {"connected": True}

        @api.delete("/cx/v1/control/connect")
        def disconnect(authorization: str | None = Header(None)):
            check(authorization)
            self.connected = False
            return {"connected": False}

        @api.put("/cx/v1/control/orgs/{org_id}")
        async def put_org(org_id: str, request: Request, authorization: str | None = Header(None)):
            check(authorization)
            body = await request.json()
            known = set(ADAPTER1_LIMITS) | ({"orgs"} if self.adapter >= 2 else set()) | (
                {"skills", "skill_bytes"} if self.skills else set())
            if "skills" in (body.get("plan") or {}).get("features", {}) and not self.skills:
                raise HTTPException(400, "plan feature skills is not known")
            if unknown := set((body.get("plan") or {}).get("limits", {})) - known:
                raise HTTPException(400, f"plan limit {min(unknown)} is not known")
            if self.adapter < 2 and "name" in (body.get("plan") or {}):
                raise HTTPException(400, "plan has no name")
            self.puts.append((org_id, body))
            self.orgs[org_id] = body
            return {"org_id": org_id, **body}

        @api.delete("/cx/v1/control/orgs/{org_id}")
        def delete_org(org_id: str, purge: bool = False, authorization: str | None = Header(None)):
            check(authorization)
            self.purges.append((org_id, purge))
            self.orgs.pop(org_id, None)
            return {"org_id": org_id, "deleted": True}

        @api.get("/cx/v1/control/orgs/{org_id}/usage")
        def org_usage(org_id: str, authorization: str | None = Header(None)):
            check(authorization)
            more = {"skills": 4, "skill_bytes": 12_000} if self.skills else {}
            return {"org_id": org_id, "gauges": {"spaces": 1, "documents": 10, "tokens": 2, **more},
                    "today": {"searches": 3}, "limits": {}}

        @api.post("/cx/v1/control/orgs/{org_id}/tokens", status_code=201)
        def mint(org_id: str, authorization: str | None = Header(None)):
            check(authorization)
            return {"token": f"token-for-{org_id}", "org_id": org_id}

        @api.get("/cx/v1/control/usage")
        def usage(since: str | None = None, authorization: str | None = Header(None)):
            check(authorization)
            return {"since": since, "usage": [r for r in self.rows if since is None or r["day"] >= since]}

        @api.get("/cx/v1/control/modules")
        def listing(authorization: str | None = Header(None)):
            check(authorization)
            if not self.modules:
                raise HTTPException(404, "Not Found")
            return {"extras": [{"name": "presidio", "title": "PII", "description": "d", "installed": False,
                                "version": None, "latest": "1.0.0", "versions": ["1.0.0"], "active": False}],
                    "install_enabled": True}

        @api.post("/cx/v1/control/modules/{action}")
        async def modules(action: str, request: Request, authorization: str | None = Header(None)):
            check(authorization)
            if not self.modules:
                raise HTTPException(404, "Not Found")
            if self.refuse:
                raise HTTPException(404, self.refuse)
            body = await request.json()
            if "extra" not in body:
                raise HTTPException(422, "extra is required")
            self.module_calls.append((action, body))
            self.module_headers.append(dict(request.headers))
            if self.adapter >= 2 and request.headers.get("prefer") == "respond-async":
                job_id = request.headers.get("idempotency-key") or "job-1"
                self.jobs[job_id] = {"job_id": job_id, "operation": action, "extra": body["extra"],
                                     "version": body.get("version"), "state": "queued", "result": None, "error": None,
                                     "started_at": "2026-12-23T10:10:00+00:00", "finished_at": None}
                return JSONResponse(self.jobs[job_id], status_code=202,
                                    headers={"Location": f"/cx/v1/control/modules/jobs/{job_id}"})
            return {"ok": True, "action": action, **body}


def reach(settings):
    """What the poller calls for a gateway: the fake one, whatever id it asks for."""
    return lambda _gid: Gateway("http://gateway.test", SECRET, ISSUER, settings.gateway_client)


@pytest.fixture(autouse=True)
def fresh_overview(monkeypatch):
    monkeypatch.setattr("cp.app.OVERVIEW_SECONDS", 0)  # tests change the store between calls: always recount


@pytest.fixture
def fake():
    return FakeGateway()


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "cp.json")


@pytest.fixture
def settings(fake):
    return Settings(issuer=ISSUER, gateway_client=TestClient(fake.app), signup_gateway="eu-1")


CONSOLE = {"X-CP-Console": "1"}  # what the console sends on every call


@pytest.fixture
def cp(store, settings):
    with TestClient(build_app(store, settings=settings), headers=CONSOLE) as c:
        yield c


@pytest.fixture
def registered(cp):
    """A control plane with one connected gateway."""
    body = {"gateway_id": "eu-1", "name": "Frankfurt", "url": "http://gateway.test", "secret": SECRET, "region": "eu"}
    assert cp.post("/api/gateways", json=body).status_code == 201
    assert cp.post("/api/gateways/eu-1/connect").status_code == 200
    return cp


def add_tenant(client, tenant_id, name=None, gateway="eu-1", plan_id="basic", email=None) -> dict:
    """A tenant made the way sign-up makes one, as the console no longer makes them by hand."""
    return client.app.state.make_tenant(tenant_id, name or tenant_id.title(), gateway, plan_id, email)


class FakeIdentityProvider:
    """The identity provider's token and user endpoints in memory; it records how it was called."""

    def __init__(self, users: list[dict] | None = None):
        self.users, self.calls, self.tokens = users or [], [], 0
        self.agents: list[dict] = []
        self.deny_agents, self.deny_writes, self.down = False, False, False  # down: every agent call answers 503
        self.app = FastAPI()

        @self.app.post("/oauth2/token")
        async def token(request: Request, authorization: str | None = Header(None)):
            self.tokens += 1
            form = (await request.body()).decode()
            self.calls.append(("token", form, authorization))
            if "grant_type=client_credentials" not in form or not (authorization or "").startswith("Basic "):
                raise HTTPException(400, "bad token request")
            return {"access_token": f"access-{self.tokens}", "expires_in": 3600, "token_type": "Bearer"}

        @self.app.get("/users")
        def listing(limit: int = 30, offset: int = 0, include: str | None = None,
                    authorization: str | None = Header(None)):
            self.calls.append(("users", offset, include))
            if not (authorization or "").startswith("Bearer access-"):
                raise HTTPException(401, "no token")
            page = self.users[offset:offset + limit]
            return {"totalResults": len(self.users), "startIndex": offset + 1, "count": len(page), "users": page}

        @self.app.get("/users/{user_id}")
        def one(user_id: str, authorization: str | None = Header(None)):
            self.calls.append(("user", user_id))
            if not (authorization or "").startswith("Bearer access-"):
                raise HTTPException(401, "no token")
            found = next((u for u in self.users if u["id"] == user_id), None)
            if found is None:
                raise HTTPException(404, "no such user")
            return found

        def gate(authorization: str | None, write: bool = False) -> None:
            if self.down:
                raise HTTPException(503, "unavailable")
            if not (authorization or "").startswith("Bearer access-"):
                raise HTTPException(401, "no token")
            if self.deny_agents or write and self.deny_writes:
                raise HTTPException(403, "insufficient permissions")

        @self.app.get("/agents")
        def agents(limit: int = 30, offset: int = 0, include: str | None = None, includeAll: str | None = None,
                   filter: str | None = None, authorization: str | None = Header(None)):
            self.calls.append(("agents", offset, limit, include, includeAll))
            gate(authorization)
            held = self.agents
            if filter:  # only `name eq "..."`, as the identity provider's agent filter reads it
                name = filter.split(" eq ", 1)[1].strip('"')
                held = [a for a in held if (a.get("attributes") or {}).get("name") == name]
            page = held[offset:offset + limit]
            return {"totalResults": len(held), "startIndex": offset + 1, "count": len(page), "agents": page}

        @self.app.post("/agents", status_code=201)
        async def create(request: Request, authorization: str | None = Header(None)):
            gate(authorization, write=True)
            body = await request.json()
            self.calls.append(("create", body))
            attrs = body.get("attributes") or {}
            if not body.get("type") or "name" not in attrs or set(attrs) - {"name", "modelProvider", "password"}:
                raise HTTPException(400, "AGT-1015 schema validation failed")
            if any((a.get("attributes") or {}).get("name") == attrs["name"] for a in self.agents):
                raise HTTPException(409, "AGT-1014 attribute conflict")
            made = {"id": f"m{len(self.calls)}", "type": body["type"], "display": attrs["name"], "attributes": attrs,
                    "description": body.get("description"), "ouId": body.get("ouId"), "status": {"value": "ACTIVE"}}
            self.agents.append(made)
            return made

        @self.app.get("/agents/{agent_id}")
        def one_agent(agent_id: str, authorization: str | None = Header(None)):
            gate(authorization)
            found = next((a for a in self.agents if a["id"] == agent_id), None)
            if found is None:
                raise HTTPException(404, "AGT-1006 agent not found")
            return found

        @self.app.delete("/agents/{agent_id}")
        def delete_agent(agent_id: str, authorization: str | None = Header(None)):
            gate(authorization, write=True)
            self.calls.append(("delete", agent_id))
            if not any(a["id"] == agent_id for a in self.agents):
                raise HTTPException(404, "AGT-1006 agent not found")
            self.agents = [a for a in self.agents if a["id"] != agent_id]
            return Response(status_code=204)

        @self.app.get("/agent-types")
        def agent_types(authorization: str | None = Header(None)):
            return {"totalResults": 1, "agentTypes": [{"id": "t1", "handle": "default", "name": "Default"}]}


@pytest.fixture
def idp():
    return FakeIdentityProvider()
