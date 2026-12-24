# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Who may call which route: one decision per request, made before the route runs, and deny by default.

Operators are admins (every change) and viewers (reads only). Everyone else who signs in is a customer and reaches
only the account pages. Every /api route is listed here; one that is not is refused to everyone.
"""
import re

READS = ("GET", "HEAD")
PUBLIC = ("/api/public/signup", "/api/public/stripe/webhook")  # what anyone may call, without a session
SESSION = ("/api/me", "/api/events")  # what any signed-in person may read; the live stream filters by person
CUSTOMER = ("/api/account", "/api/account/{rest:path}")
OPERATOR = (  # viewers read these, admins also change them
    "/api/catalog", "/api/overview", "/api/agents", "/api/users", "/api/audit", "/api/usage",
    "/api/gateways", "/api/gateways/{gid}", "/api/gateways/{gid}/connect", "/api/gateways/{gid}/secret",
    "/api/gateways/{gid}/secret/next", "/api/gateways/{gid}/plugins", "/api/gateways/{gid}/plugins/jobs/{job_id}",
    "/api/tenants", "/api/tenants/{tenant_id}", "/api/orgs", "/api/orgs/{key}", "/api/orgs/{key}/tokens",
    "/api/orgs/{key}/invoice",
    "/api/plans", "/api/plans/{plan_id}", "/api/models/upgrade", "/api/plugins",
    "/api/billing", "/api/billing/{tenant_id}/invoice", "/api/billing/stripe", "/api/billing/stripe/sync",
    "/api/billing/orgs/{key}/overage",
    "/api/intelligence", "/api/intelligence/{gid}/features", "/api/intelligence/{gid}/policies",
    "/api/mail", "/api/mail/test", "/api/mail/templates/{template}", "/api/mail/log", "/api/mail/log/{entry_id}",
)
CSRF = "x-cp-console"  # a cross-site form cannot set a header, so every change through the API carries this one


def pattern(template: str) -> re.Pattern:
    """A route template as a regular expression: {name} is one path segment, {name:path} is the rest."""
    out = re.sub(r"\\\{[a-z_]+:path\\\}", ".+", re.escape(template))
    return re.compile("^" + re.sub(r"\\\{[a-z_]+\\\}", "[^/]+", out) + "/?$")


TABLE = [(pattern(t), kind) for kinds, kind in ((PUBLIC, "public"), (SESSION, "session"), (CUSTOMER, "customer"),
                                               (OPERATOR, "operator")) for t in kinds]


def classify(path: str) -> str | None:
    """public, session, customer or operator for an /api path; None when no rule names it."""
    return next((kind for rule, kind in TABLE if rule.match(path)), None)


def decide(user: dict, method: str, path: str, headers) -> tuple[int, str] | None:
    """A refusal as (status, detail), or None to let the request through."""
    if not path.startswith("/api/"):
        return None  # the console's page and its files: any session
    kind, role = classify(path), user.get("role")
    if kind is None:
        return 403, "this address is not open to anyone"
    if method not in READS and kind != "public" and not user.get("local") and headers.get(CSRF) != "1":
        return 403, "changes need the console's X-CP-Console header"
    if kind in ("public", "session"):
        return None
    if kind == "customer":
        return None if role == "customer" else (403, "the account pages are for customers")
    if role == "customer" or role not in ("admin", "viewer"):
        return 403, "for operators"
    if role != "admin" and method not in READS:
        return 403, "viewers cannot change anything"
    return None
