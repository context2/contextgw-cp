# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Who may call which route: one decision per request, made before the route runs."""


def decide(user: dict, method: str, path: str, headers) -> tuple[int, str] | None:
    """A refusal as (status, detail), or None to let the request through."""
    if user["role"] != "admin" and method not in ("GET", "HEAD"):
        return 403, "viewers cannot change anything"
    return None
