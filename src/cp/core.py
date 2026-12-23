# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What app.py hands the portal and billing modules: its store and the helpers they share."""
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any


@dataclass
class Core:
    store: Any
    plans: dict
    settings: Any
    vault: Any
    mailer: Any
    idp: Any
    gateway: Callable
    push: Callable
    view: Callable
    orgs_where: Callable
    org_record: Callable
    key_of: Callable
    month_usage: Callable
    plan_of: Callable
    abilities: Callable
    tell: Callable
    audit: Callable
    auth: Any = None
