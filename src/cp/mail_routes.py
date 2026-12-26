# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The operator's mail pages: how mail goes out, the templates with their samples, a test send and the log."""
from fastapi import FastAPI
from pydantic import BaseModel, Field

from cp.core import Core
from cp.mailer import EMAIL, MailError
from cp.messages import Refusal


class MailTest(BaseModel):
    template: str
    to: str = Field(pattern=EMAIL)


def mount(app: FastAPI, core: Core) -> None:
    """Add the mail routes to the app."""
    store, mailer = core.store, core.mailer

    @app.get("/api/mail")
    def mail_status():
        log = store.data.get("mail", [])
        return {
            "configured": mailer.configured,
            "transport": mailer.settings.transport,
            "sender": mailer.settings.sender,
            "host": mailer.settings.host if mailer.settings.transport == "smtp" else "api.resend.com",
            "api": mailer.client is not None,
            "sent": sum(m["state"] == "sent" for m in log),
            "failed": sum(m["state"] == "failed" for m in log),
            "templates": [
                {"id": k, "name": v["name"], "group": v["group"], "subject": mailer.sample_subject(k)}
                for k, v in mailer.index.items()
            ],
        }

    @app.get("/api/mail/templates/{template}")
    def mail_template(template: str):
        try:
            sample = mailer.sample(template)
            shown = mailer.render(template, sample)
        except MailError:
            raise Refusal("mail_template_unknown", template=template) from None
        return {
            "id": template,
            **{f: mailer.index[template][f] for f in ("name", "group")},
            "subject": shown.subject,
            "html": shown.html,
            "text": shown.text,
        }

    @app.post("/api/mail/test")
    def mail_test(body: MailTest):
        """Send a template, filled with its sample, to one address."""
        if body.template not in mailer.index:
            raise Refusal("mail_template_unknown", template=body.template)
        entry = mailer.send(body.template, body.to, mailer.sample(body.template))
        core.audit("mail.test", body.template, f"to {body.to}: {entry['state']}")
        if entry["state"] == "failed":
            raise Refusal(entry["code"])
        return entry

    @app.get("/api/mail/log")
    def mail_log():
        return {"mail": store.data.get("mail", [])}

    @app.get("/api/mail/log/{entry_id}")
    def mail_delivery(entry_id: str):
        """The log entry, with what Resend says happened to it when its API key is set."""
        entry = next((m for m in store.data.get("mail", []) if m["id"] == entry_id), None)
        if entry is None:
            raise Refusal("mail_entry_unknown")
        try:
            return {**entry, "delivery": mailer.delivery(entry["provider_id"]) if entry["provider_id"] else None}
        except MailError as e:
            raise Refusal(e.code) from None
