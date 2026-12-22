# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Invoices in Stripe: one draft per tenant and month, with a line for the plan and one for priced usage."""
import httpx

API = "https://api.stripe.com/v1"


class StripeError(Exception):
    pass


class Stripe:
    def __init__(self, key: str, client: httpx.Client | None = None):
        self.key, self.client = key, client or httpx.Client(timeout=20)

    def post(self, path: str, data: dict, idem: str) -> dict:
        reply = self.client.post(f"{API}{path}", data=data, auth=(self.key, ""),
                                 headers={"Idempotency-Key": idem})
        if reply.status_code >= 400:
            raise StripeError(reply.json().get("error", {}).get("message", reply.text))
        return reply.json()

    def invoice(self, tenant_id: str, name: str, email: str | None, month: str, lines: list[tuple[str, int]],
                customer: str | None) -> dict:
        """Create and finalize the month's invoice; the idempotency keys make a retry return the same objects."""
        if customer is None:
            customer = self.post("/customers", {"name": name, "metadata[tenant]": tenant_id,
                                                **({"email": email} if email else {})}, f"customer-{tenant_id}")["id"]
        invoice = self.post("/invoices", {"customer": customer, "collection_method": "send_invoice",
                                          "days_until_due": 14, "auto_advance": "false",
                                          "metadata[tenant]": tenant_id, "metadata[month]": month},
                            f"invoice-{tenant_id}-{month}")
        for n, (description, cents) in enumerate(lines):
            self.post("/invoiceitems", {"customer": customer, "invoice": invoice["id"], "amount": cents,
                                        "currency": "usd", "description": description},
                      f"item-{tenant_id}-{month}-{n}")
        done = self.post(f"/invoices/{invoice['id']}/finalize", {}, f"finalize-{tenant_id}-{month}")
        return {"id": done["id"], "customer": customer, "url": done.get("hosted_invoice_url"), "status": done["status"]}
