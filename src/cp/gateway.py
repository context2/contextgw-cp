# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The signed calls the control plane makes to a gateway's /cx/v1/control API."""
import time
from collections.abc import Callable

import httpx
import jwt

AUDIENCE = "contextgw-control"
LIFETIME = 120  # seconds a token lives; the gateway refuses anything longer than its control.max_age


class GatewayError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


class Gateway:
    """Calls signed with the first secret; on a 401 the next one (a pending rotation) is tried once."""

    def __init__(self, url: str, secret: str | list[str], issuer: str, client: httpx.Client | None = None,
                 switched: Callable[[int], None] | None = None):
        self.url, self.issuer = url.rstrip("/"), issuer
        self.secrets = [secret] if isinstance(secret, str) else [s for s in secret if s]
        self.client = client or httpx.Client(timeout=15)
        self.used, self.switched = 0, switched  # which secret worked last; switched(i) hears when it is not the first

    @property
    def secret(self) -> str:
        return self.secrets[self.used]

    def token(self, secret: str | None = None) -> str:
        now = int(time.time())
        claims = {"iss": self.issuer, "aud": AUDIENCE, "sub": "control-plane", "iat": now, "exp": now + LIFETIME,
                  "scope": "control"}
        return jwt.encode(claims, secret or self.secret, "HS256")

    def call(self, method: str, path: str, body: dict | None = None, query: dict | None = None,
             timeout: float | None = None, headers: dict | None = None) -> dict:
        """The reply's JSON; a 202 also carries `accepted` and the job's `location`."""
        options = {"timeout": timeout} if timeout is not None else {}
        for index in range(self.used, len(self.secrets)):
            try:
                reply = self.client.request(method, f"{self.url}/cx/v1/control{path}", json=body, params=query,
                                            headers={**(headers or {}),
                                                     "Authorization": f"Bearer {self.token(self.secrets[index])}"},
                                            **options)
            except httpx.TimeoutException:
                raise GatewayError(504, "the gateway did not answer in time: it may still be working") from None
            except httpx.HTTPError as e:
                raise GatewayError(502, f"gateway unreachable: {e}") from None
            if reply.status_code != 401 or index == len(self.secrets) - 1:
                break
        if reply.status_code < 400 and index != self.used:
            self.used = index
            if self.switched:
                self.switched(index)
        if reply.status_code >= 400:
            try:
                detail = reply.json().get("detail", reply.text)
            except ValueError:
                detail = reply.text
            raise GatewayError(reply.status_code, str(detail))
        out = reply.json()
        if reply.status_code == 202 and isinstance(out, dict):
            out = {**out, "accepted": True, "location": reply.headers.get("location")}
        return out
