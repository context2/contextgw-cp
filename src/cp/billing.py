# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Subscriptions in Stripe: the plan catalog as products and prices, checkout, the billing portal and webhooks."""
from fastapi import FastAPI

from cp.core import Core


def mount(app: FastAPI, core: Core) -> None:
    """Add the billing routes to the app and replace its subscription hooks."""
