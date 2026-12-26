# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The signed calls the control plane makes to a gateway's /cx/v1/control API."""
import logging
import time
from collections.abc import Callable

import httpx
import jwt

from cp import messages

AUDIENCE = "contextgw-control"
LIFETIME = 120  # seconds a token lives; the gateway refuses anything longer than its control.max_age


class GatewayError(Exception):
    """A gateway that failed: the situation's code, the operator's sentence as `detail`, and what the gateway said."""

    def __init__(self, code: str, upstream: int | None = None, raw: object = None, **values):
        self.code, self.upstream, self.raw, self.values = code, upstream, raw, values
        self.status = upstream if code == "gateway_invalid" and upstream in (400, 422) else \
            messages.ENTRIES[code].status
        self.detail = messages.text(code, **values)
        self.title = messages.title(code)
        super().__init__(self.detail)


class Gateway:
    """Calls signed with the first secret; on a 401 the next one (a pending rotation) is tried once."""

    def __init__(self, url: str, secret: str | list[str], issuer: str, client: httpx.Client | None = None,
                 switched: Callable[[int], None] | None = None, name: str = ""):
        self.url, self.issuer, self.name = url.rstrip("/"), issuer, name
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
        said = {"who": messages.who(self.name), "doing": messages.doing(method, path)}
        for index in range(self.used, len(self.secrets)):
            try:
                reply = self.client.request(method, f"{self.url}/cx/v1/control{path}", json=body, params=query,
                                            headers={**(headers or {}),
                                                     "Authorization": f"Bearer {self.token(self.secrets[index])}"},
                                            **options)
            except httpx.TimeoutException:
                raise GatewayError(messages.gateway_code(None, method != "GET"), **said) from None
            except httpx.HTTPError as e:
                logging.getLogger("cp").warning("gateway %s at %s not reachable: %s", self.name, self.url, e)
                raise GatewayError("gateway_unreachable", **said) from None
            if reply.status_code != 401 or index == len(self.secrets) - 1:
                break
        if reply.status_code < 400 and index != self.used:
            self.used = index
            if self.switched:
                self.switched(index)
        if reply.status_code >= 400:
            try:
                detail = reply.json().get("detail", reply.text)
            except (ValueError, AttributeError):
                detail = reply.text
            logging.getLogger("cp").warning("gateway %s %s %s answered %s: %s", self.name, method, path,
                                            reply.status_code, str(detail)[:300])
            field = messages.field_name(detail[0].get("loc")) if isinstance(detail, list) and detail and isinstance(
                detail[0], dict) else ""
            raise GatewayError(messages.gateway_code(reply.status_code, method != "GET"), reply.status_code, detail,
                               **said, **({"field": field} if field else {}))
        try:
            out = reply.json()
        except ValueError:
            raise GatewayError("gateway_unreadable", reply.status_code, **said) from None
        if reply.status_code == 202 and isinstance(out, dict):
            out = {**out, "accepted": True, "location": reply.headers.get("location")}
        return out
