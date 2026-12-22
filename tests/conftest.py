# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import jwt
import pytest
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.testclient import TestClient

from cp.app import Settings, build_app
from cp.store import Store

SECRET = "a-shared-secret-of-at-least-32-characters"
ISSUER = "control.test"


class FakeGateway:
    """The gateway's control API in memory: it checks the signed token and keeps what the control plane pushed."""

    def __init__(self):
        self.connected, self.orgs, self.puts, self.rows, self.modules = False, {}, [], [], True
        self.module_calls, self.purges, self.refuse = [], [], None
        self.app = FastAPI()
        api = self.app

        def check(authorization: str | None) -> None:
            try:
                jwt.decode((authorization or "")[7:], SECRET, algorithms=["HS256"], audience="contextgw-control",
                           issuer=ISSUER, options={"require": ["exp", "iat", "iss", "aud", "sub"]})
            except jwt.PyJWTError as e:
                raise HTTPException(401, str(e)) from None

        @api.get("/cx/v1/control/manifest")
        def manifest(authorization: str | None = Header(None)):
            check(authorization)
            return {"adapter": 1, "version": "0.9.5", "connected": self.connected}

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
            return {"org_id": org_id, "gauges": {"spaces": 1, "documents": 10, "tokens": 2}, "today": {"searches": 3},
                    "limits": {}}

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
            return {"ok": True, "action": action, **body}


@pytest.fixture
def fake():
    return FakeGateway()


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "cp.json")


@pytest.fixture
def settings(fake):
    return Settings(issuer=ISSUER, gateway_client=TestClient(fake.app), signup_gateway="eu-1")


@pytest.fixture
def cp(store, settings):
    with TestClient(build_app(store, settings=settings)) as c:
        yield c


@pytest.fixture
def registered(cp):
    """A control plane with one connected gateway."""
    body = {"gateway_id": "eu-1", "name": "Frankfurt", "url": "http://gateway.test", "secret": SECRET, "region": "eu"}
    assert cp.post("/api/gateways", json=body).status_code == 201
    assert cp.post("/api/gateways/eu-1/connect").status_code == 200
    return cp


class FakeThunderID:
    """ThunderID's token and user endpoints in memory; it records how it was called."""

    def __init__(self, users: list[dict] | None = None):
        self.users, self.calls, self.tokens = users or [], [], 0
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


@pytest.fixture
def thunder():
    return FakeThunderID()
