# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The identity provider, ThunderID: reads the accounts that belong to tenants and organizations."""
import threading
import time

import httpx

PAGE = 100  # the most ThunderID returns in one page of users
KEPT = 5000  # the most accounts the console lists


class IdpError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


class ThunderID:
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
            raise IdpError(502, f"the identity provider is unreachable: {e}") from None
        if reply.status_code >= 400:
            raise IdpError(502, f"the identity provider refused the call ({reply.status_code})")
        return reply

    def get(self, path: str, params: dict | None = None) -> dict:
        return self._send("GET", path, params=params, headers={"Authorization": f"Bearer {self.token()}"}).json()

    def users(self) -> list[dict]:
        """Every account, a page at a time, each with its display name and the handle of its organization unit."""
        found: list[dict] = []
        while len(found) < KEPT:
            page = self.get("/users", {"include": "display", "limit": PAGE, "offset": len(found)})
            found.extend(page.get("users", []))
            if not page.get("users") or len(found) >= page.get("totalResults", 0):
                break
        return found[:KEPT]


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
