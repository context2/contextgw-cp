# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Sign-in with OpenID Connect (code flow with PKCE): operators by their groups, everyone else as a customer."""
import base64
import hashlib
import logging
import os
import secrets
import time
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import Request

from cp.messages import Refusal

COOKIE, FLOW = "cp_session", "cp_flow"
SESSION_SECONDS = 8 * 3600
FLOW_SECONDS = 600
PERSON = ("uid", "iss", "email", "name")  # what a session keeps of the ID token


@dataclass
class Auth:
    secret: str
    issuer: str | None = None
    client_id: str | None = None
    client_secret: str | None = None
    base_url: str = "http://127.0.0.1:8200"
    admin_group: str = "cp-admin"
    viewer_group: str = "cp-viewer"
    first_admin: bool = False
    first_admin_id: str | None = None  # the verified email or subject that may claim an unowned console
    enabled: bool = True
    portal: bool = True  # someone in neither group signs in as a customer, else is refused
    client: httpx.Client | None = None
    _meta: dict | None = None

    @classmethod
    def from_env(cls) -> "Auth":
        env = os.environ.get
        if env("CP_AUTH") == "off":
            return cls(secrets.token_urlsafe(32), enabled=False)
        for name in ("CP_OIDC_ISSUER", "CP_OIDC_CLIENT_ID", "CP_OIDC_CLIENT_SECRET", "CP_SESSION_SECRET"):
            if not env(name):
                raise SystemExit(f"set {name}, or CP_AUTH=off for local development")
        if len(env("CP_SESSION_SECRET")) < 32:
            raise SystemExit("CP_SESSION_SECRET needs 32 or more characters")
        return cls(env("CP_SESSION_SECRET"), env("CP_OIDC_ISSUER").rstrip("/"), env("CP_OIDC_CLIENT_ID"),
                   env("CP_OIDC_CLIENT_SECRET"), env("CP_BASE_URL", "http://127.0.0.1:8200").rstrip("/"),
                   env("CP_ADMIN_GROUP", "cp-admin"), env("CP_VIEWER_GROUP", "cp-viewer"),
                   env("CP_FIRST_ADMIN", "").lower() in ("1", "true", "yes"),
                   (env("CP_FIRST_ADMIN_EMAIL") or "").strip() or None, portal=env("CP_PORTAL") != "off")

    # Sessions

    def issue(self, user: str, role: str, **person) -> str:
        now = int(time.time())
        claims = {"sub": user, "role": role, "iat": now, "exp": now + SESSION_SECONDS}
        claims |= {k: person[k] for k in PERSON if person.get(k)}
        return jwt.encode(claims, self.secret, "HS256")

    def user(self, request: Request) -> dict | None:
        if not self.enabled:
            return {"sub": "local", "role": "admin", "local": True}
        try:
            return jwt.decode(request.cookies.get(COOKIE, ""), self.secret, algorithms=["HS256"])
        except jwt.PyJWTError:
            return None

    def role_of(self, claims: dict) -> str | None:
        groups = {*claims.get("groups", []), *claims.get("roles", [])}
        if self.admin_group in groups:
            return "admin"
        return "viewer" if self.viewer_group in groups else None

    # Code flow

    def _http(self) -> httpx.Client:
        self.client = self.client or httpx.Client(timeout=15)
        return self.client

    def meta(self) -> dict:
        if self._meta is None:
            self._meta = self._http().get(f"{self.issuer}/.well-known/openid-configuration").raise_for_status().json()
        return self._meta

    def start(self) -> tuple[str, str]:
        """The provider's login address and the signed flow cookie that the callback checks."""
        state, nonce = (secrets.token_urlsafe(24) for _ in range(2))
        verifier = secrets.token_urlsafe(48)  # RFC 7636: 43 to 128 characters; this is 64
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        url = self.meta()["authorization_endpoint"] + "?" + urlencode({
            "response_type": "code", "client_id": self.client_id, "redirect_uri": f"{self.base_url}/auth/callback",
            "scope": "openid profile email groups", "state": state, "nonce": nonce, "code_challenge": challenge,
            "code_challenge_method": "S256"})
        now = int(time.time())
        flow = jwt.encode({"state": state, "nonce": nonce, "verifier": verifier, "exp": now + FLOW_SECONDS},
                          self.secret, "HS256")
        return url, flow

    def finish(self, code: str, state: str, flow: str, fallback=None) -> str:
        """Check the callback against its flow cookie, verify the ID token and return a session."""
        return self.session(self.verify(code, state, flow), fallback)

    def verify(self, code: str, state: str, flow: str) -> dict:
        """The ID token's claims, once the flow cookie, the code exchange, the signature and the nonce all check."""
        try:
            saved = jwt.decode(flow, self.secret, algorithms=["HS256"])
        except jwt.PyJWTError:
            raise Refusal("signin_expired") from None
        if not secrets.compare_digest(saved["state"], state):
            raise Refusal("signin_mismatch")
        meta = self.meta()
        reply = self._http().post(meta["token_endpoint"], data={
            "grant_type": "authorization_code", "code": code, "redirect_uri": f"{self.base_url}/auth/callback",
            "client_id": self.client_id, "client_secret": self.client_secret, "code_verifier": saved["verifier"]})
        if reply.status_code >= 400:
            logging.getLogger("cp").warning("sign-in code exchange refused: %s", reply.status_code)
            raise Refusal("signin_refused")
        try:
            token = reply.json()["id_token"]
            key = jwt.PyJWKClient(meta["jwks_uri"]).get_signing_key_from_jwt(token).key
            claims = jwt.decode(token, key, algorithms=["RS256", "ES256"], audience=self.client_id, issuer=self.issuer)
        except (jwt.PyJWTError, KeyError) as e:
            logging.getLogger("cp").warning("sign-in token not verified: %s", e)
            raise Refusal("signin_invalid") from None
        if not secrets.compare_digest(str(claims.get("nonce", "")), saved["nonce"]):
            logging.getLogger("cp").warning("sign-in token nonce does not match")
            raise Refusal("signin_invalid")
        return claims

    def session(self, claims: dict, fallback=None) -> str:
        """A session for verified claims: groups first, then `fallback(claims)` (the console owner), then customer."""
        role = self.role_of(claims)
        if role is None and fallback:
            role = fallback(claims)
        if role is None and self.portal:
            role = "customer"
        who = verified_email(claims) or str(claims["sub"])
        if role is None:
            raise Refusal("signin_no_access", who=who)
        return self.issue(who, role, **person(claims))


def verified_email(claims: dict) -> str | None:
    """The email of the ID token only when the identity provider says it is verified."""
    email = claims.get("email")
    return email if email and claims.get("email_verified") is True else None


def person(claims: dict) -> dict:
    """Who signed in, from the ID token: the portal finds their organizations by issuer and subject."""
    name = claims.get("name") or " ".join(p for p in (claims.get("given_name"), claims.get("family_name")) if p)
    return {"uid": str(claims["sub"]), "iss": claims.get("iss"), "email": claims.get("email"), "name": name or None}
