# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The customer portal: the account pages a person who is not an operator sees."""
from fastapi import FastAPI

from cp.core import Core


def mount(app: FastAPI, core: Core) -> None:
    """Add the portal's routes to the app."""
