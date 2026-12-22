# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Fill a running control plane with a demo: one gateway, two tenants, a few organizations and plugins."""
import os
import sys

import httpx

CP = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8200"
GATEWAY = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:8100"
SECRET = os.environ["GATEWAY_SECRET"]  # the gateway's CONTROL_PLANE_SECRET


def post(path: str, body: dict | None = None) -> dict:
    reply = httpx.post(f"{CP}/api{path}", json=body, timeout=30)
    if reply.status_code >= 400:
        sys.exit(f"{path}: {reply.status_code} {reply.text}")
    return reply.json()


post("/gateways", {"gateway_id": "eu-1", "name": "Frankfurt", "url": GATEWAY, "secret": SECRET, "region": "eu-central"})
post("/gateways/eu-1/connect")
post("/tenants", {"tenant_id": "acme", "name": "Acme Corp", "gateway": "eu-1", "plan_id": "pro"})
post("/orgs", {"org_id": "acme-eu", "name": "Acme Europe", "tenant": "acme"})
post("/orgs", {"org_id": "acme-us", "name": "Acme US", "tenant": "acme"})
post("/tenants", {"tenant_id": "globex", "name": "Globex", "gateway": "eu-1", "plan_id": "basic"})
post("/orgs", {"org_id": "globex-labs", "name": "Globex Labs", "tenant": "globex"})
post("/gateways/eu-1/plugins", {"name": "connector-files", "version": "1.5.0", "action": "install"})
post("/gateways/eu-1/plugins", {"name": "guardrail-pii", "version": "0.4.0", "action": "install"})
print("seeded")
