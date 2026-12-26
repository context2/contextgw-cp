# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The identity provider: reads the accounts that belong to tenants and organizations."""
import logging
import threading
import time

import httpx

from cp import messages

PAGE = 100  # the most the identity provider returns in one page of users
KEPT = 5000  # the most accounts the console lists


class IdpError(Exception):
    def __init__(self, code: str, upstream: int | None = None):
        self.code, self.upstream = code, upstream  # upstream: the provider's own status
        self.status, self.detail = messages.ENTRIES[code].status, messages.text(code)
        super().__init__(self.detail)

    @property
    def denied(self) -> bool:
        return self.upstream in (401, 403)


class IdentityProvider:
    """Management calls with a client-credentials token that is kept until shortly before it expires."""

    def __init__(
        self,
        url: str,
        client_id: str,
        client_secret: str,
        client: httpx.Client | None = None,
        resource: str | None = None,
    ):
        self.resource = resource
        self.url, self.client_id, self.client_secret = url.rstrip("/"), client_id, client_secret
        self.client = client or httpx.Client(timeout=15)
        self.lock, self.cached = threading.Lock(), ("", 0.0)

    def token(self) -> str:
        with self.lock:
            token, until = self.cached
            if token and time.monotonic() < until:
                return token
            data = {"grant_type": "client_credentials", "scope": "system"}
            if self.resource:
                data["resource"] = self.resource
            reply = self._send("POST", "/oauth2/token", data=data, auth=(self.client_id, self.client_secret))
            body = reply.json()
            self.cached = (body["access_token"], time.monotonic() + max(30, int(body.get("expires_in", 300)) - 30))
            return self.cached[0]

    def _send(self, method: str, path: str, **options) -> httpx.Response:
        try:
            reply = self.client.request(method, f"{self.url}{path}", **options)
        except httpx.HTTPError as e:
            logging.getLogger("cp").warning("user directory not reachable: %s", e)
            raise IdpError("directory_unreachable") from None
        if reply.status_code >= 400:
            logging.getLogger("cp").warning("user directory %s %s answered %s", method, path, reply.status_code)
            code = {401: "directory_denied", 403: "directory_denied", 404: "directory_not_found"}.get(
                reply.status_code, "directory_error" if reply.status_code >= 500 else "directory_refused")
            raise IdpError(code, reply.status_code)
        return reply

    def get(self, path: str, params: dict | None = None) -> dict:
        return self._send("GET", path, params=params, headers={"Authorization": f"Bearer {self.token()}"}).json()

    def write(self, method: str, path: str, body: dict | None = None) -> dict:
        """A create or delete; a 204 answers an empty object."""
        reply = self._send(method, path, json=body, headers={"Authorization": f"Bearer {self.token()}"})
        return reply.json() if reply.content else {}

    def users(self) -> list[dict]:
        """Every account, a page at a time, each with its display name and the handle of its organization unit."""
        found: list[dict] = []
        while len(found) < KEPT:
            page = self.get("/users", {"include": "display", "limit": PAGE, "offset": len(found)})
            found.extend(page.get("users", []))
            if not page.get("users") or len(found) >= page.get("totalResults", 0):
                break
        return found[:KEPT]

    def agents(self) -> list[dict]:
        """Every agent in every project (the provider lists only agents outside projects without includeAll)."""
        found: list[dict] = []
        while len(found) < KEPT:
            page = self.get("/agents", {"include": "display", "includeAll": "true", "limit": PAGE,
                                        "offset": len(found)})
            found.extend(page.get("agents", []))
            if not page.get("agents") or len(found) >= page.get("totalResults", 0):
                break
        return found[:KEPT]

    def agent_types(self) -> list[dict]:
        page = self.get("/agent-types", {"limit": PAGE})
        return page.get("agentTypes") or page.get("types") or page.get("agent_types") or []


def agent(a: dict) -> dict:
    """One agent as the console shows it."""
    attrs = a.get("attributes") or {}
    owner = a.get("owner") or {}
    status = a.get("status") or {}
    return {"id": a["id"], "name": a.get("display") or attrs.get("name") or a.get("clientId") or a["id"],
            "type": a.get("type"), "kind": a.get("kind"), "client_id": a.get("clientId"),
            "status": status.get("value", "ACTIVE") if isinstance(status, dict) else str(status),
            "owner_id": owner.get("id"), "ou": a.get("ouHandle"), "last_login": a.get("lastLoginAt")}


def account(user: dict) -> dict:
    """One account as the console shows it."""
    attrs = user.get("attributes") or {}
    full = " ".join(p for p in (attrs.get("firstname"), attrs.get("lastname")) if p)
    status = user.get("status") or {}
    details = status.get("details") or {}
    name = user.get("display") or full or attrs.get("username") or attrs.get("email") or user["id"]
    return {"id": user["id"], "name": name, "email": attrs.get("email"), "username": attrs.get("username"),
            "type": user.get("type"), "ou": user.get("ouHandle"), "status": status.get("value", "ACTIVE"),
            "reason": details.get("reason"),
            "last_login": user.get("lastLoginAt"), "read_only": bool(user.get("isReadOnly"))}
