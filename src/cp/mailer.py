# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Mail: the templates, Resend over its REST API or SMTP, and a log of what was sent."""

import json
import logging
import os
import re
import smtplib
import ssl
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from email.message import EmailMessage
from email.utils import make_msgid, parseaddr
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Protocol

import httpx
from jinja2 import Environment, FileSystemLoader, StrictUndefined, TemplateError

from cp import messages

TEMPLATES = Path(__file__).parent / "mail_templates"
LOG_KEPT = 500
ADDRESS = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")
EMAIL = r"^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,120}\.[A-Za-z]{2,}$"  # what a form accepts as an address
RESEND_API = "https://api.resend.com"
RESEND_HOST = "smtp.resend.com"


class MailError(Exception):
    """Mail that did not go out, or a template that is not there: the code says which."""

    def __init__(self, code: str, **values):
        super().__init__(messages.text(code, **values))
        self.code = code


@dataclass
class MailSettings:
    """Where mail goes out. Resend's REST API is the default; an API key is all it needs. SMTP is the other way in."""

    host: str = RESEND_HOST
    port: int = 587
    user: str | None = None
    password: str | None = None
    security: str = "starttls"  # starttls (587, 2525) | ssl (465) | none
    sender: str = "Context Gateway <no-reply@cxt2.xyz>"  # an address on a domain verified in Resend
    reply_to: str | None = None
    transport: str = "api"  # api | smtp: the REST API also answers for delivery
    api_key: str | None = None  # the Resend API key; over SMTP it is the password, with the user "resend"
    console_url: str = "https://console.cxt2.xyz"
    docs_url: str = "https://contextgw.cxt2.xyz/docs"
    support_email: str = "support@cxt2.xyz"

    @classmethod
    def from_env(cls) -> "MailSettings":
        env = os.environ.get
        return cls(
            host=env("CP_SMTP_HOST", RESEND_HOST),
            port=int(env("CP_SMTP_PORT", "587")),
            user=env("CP_SMTP_USER"),
            password=env("CP_SMTP_PASSWORD"),
            security=env("CP_SMTP_SECURITY", "starttls"),
            sender=env("CP_MAIL_FROM", cls.sender),
            reply_to=env("CP_MAIL_REPLY_TO"),
            transport=env("CP_MAIL_TRANSPORT", "api"),
            api_key=env("CP_RESEND_API_KEY"),
            console_url=env("CP_CONSOLE_URL", cls.console_url),
            support_email=env("CP_SUPPORT_EMAIL", cls.support_email),
        )


@dataclass
class Rendered:
    subject: str
    html: str
    text: str


class Transport(Protocol):
    def deliver(self, message: EmailMessage) -> str:
        """Send it; the provider's id for it, or the message id."""


class SmtpTransport:
    def __init__(
        self,
        host: str,
        port: int,
        user: str | None,
        password: str | None,
        security: str = "starttls",
        timeout: float = 20,
    ):
        self.host, self.port, self.user, self.password = host, port, user, password
        self.security, self.timeout = security, timeout

    def deliver(self, message: EmailMessage) -> str:
        context = ssl.create_default_context()
        server = (
            smtplib.SMTP_SSL(self.host, self.port, timeout=self.timeout, context=context)
            if self.security == "ssl"
            else smtplib.SMTP(self.host, self.port, timeout=self.timeout)
        )
        with server:
            server.ehlo()
            if self.security == "starttls":
                server.starttls(context=context)
                server.ehlo()
            if self.user:
                server.login(self.user, self.password or "")
            server.send_message(message)
        return str(message["Message-ID"])


def refusal(status: int, reason: str) -> str:
    """The situation for mail the mail service refused, from its status and its own reason."""
    if "verif" in reason.lower():
        return "mail_sender_unverified"
    return {401: "mail_key_refused", 403: "mail_key_refused", 429: "mail_busy"}.get(status, "mail_refused")


class ResendClient:
    """Resend's REST API: send a message, and ask what became of one."""

    def __init__(self, api_key: str, http: httpx.Client | None = None, base: str = RESEND_API):
        self.base = base.rstrip("/")
        self.http = http or httpx.Client(timeout=20)
        self.headers = {"Authorization": f"Bearer {api_key}", "User-Agent": "contextgw-cp"}

    def _call(self, method: str, path: str, extra: dict | None = None, **options) -> dict:
        try:
            headers = {**self.headers, **(extra or {})}
            reply = self.http.request(method, f"{self.base}{path}", headers=headers, **options)
        except httpx.HTTPError as e:
            logging.getLogger("cp").warning("mail service not reachable: %s", e)
            raise MailError("mail_unreachable") from None
        try:
            body = reply.json() if reply.content else {}
        except ValueError:
            body = {}
        if reply.status_code >= 400:
            reason = str(body.get("message") or reply.text[:200])
            logging.getLogger("cp").warning("mail service answered %s: %s", reply.status_code, reason)
            raise MailError(refusal(reply.status_code, reason))
        return body

    def send(self, body: dict, key: str | None = None) -> dict:
        return self._call("POST", "/emails", {"Idempotency-Key": key} if key else None, json=body)

    def get(self, email_id: str) -> dict:
        return self._call("GET", f"/emails/{email_id}")


class ApiTransport:
    def __init__(self, client: ResendClient):
        self.client = client

    def deliver(self, message: EmailMessage) -> str:
        html, text = message.get_body(("html",)), message.get_body(("plain",))
        body: dict[str, Any] = {
            "from": str(message["From"]),
            "to": [x.strip() for x in str(message["To"]).split(",")],
            "subject": str(message["Subject"]),
            "html": html.get_content() if html else "",
            "text": text.get_content() if text else "",
        }
        if message["Reply-To"]:
            body["reply_to"] = str(message["Reply-To"])
        reply = self.client.send(body, key=str(message["Message-ID"]))
        return str(reply.get("id") or message["Message-ID"])


class _Text(HTMLParser):
    """The text of a message: its paragraphs, rows and links, without the markup."""

    BREAK = {"p", "h1", "h2", "div", "tr", "br", "table"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip = 0
        self.href: str | None = None

    def handle_starttag(self, tag, attrs):
        if tag in ("style", "head", "title"):
            self.skip += 1
        if tag == "a":
            self.href = dict(attrs).get("href")
        if tag in self.BREAK:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("style", "head", "title"):
            self.skip -= 1
        if tag == "a" and self.href and not self.href.startswith("mailto:"):
            self.parts.append(f" ({self.href})")
            self.href = None
        if tag in ("td", "th"):
            self.parts.append("  ")
        if tag in self.BREAK:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def html_to_text(html: str) -> str:
    html = re.sub(r'<div style="display:none.*?</div>', "", html, flags=re.DOTALL)  # the preview text
    parser = _Text()
    parser.feed(html)
    text = "".join(parser.parts).replace("\xa0", " ").replace(" ", " ").replace("͏", "")
    text = re.sub(r"[ \t]*\n[ \t]*", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]{2,}", "  ", text)).strip() + "\n"


class Mailer:
    def __init__(
        self,
        settings: MailSettings | None = None,
        transport: Transport | None = None,
        store: Any = None,
        client: Any = None,
    ):
        self.settings, self.store = settings or MailSettings(), store
        self.client = client
        if client is None and self.settings.api_key:
            self.client = ResendClient(self.settings.api_key)
        self.transport = transport or self._transport()
        self.html = Environment(loader=FileSystemLoader(TEMPLATES), autoescape=True, undefined=StrictUndefined)
        self.plain = Environment(autoescape=False, undefined=StrictUndefined)
        self.index: dict[str, dict] = json.loads((TEMPLATES / "index.json").read_text())
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="mail")

    def _transport(self) -> Transport | None:
        s = self.settings
        if s.transport == "api":
            return ApiTransport(self.client) if self.client else None
        user, password = s.user or "resend", s.password or s.api_key
        return SmtpTransport(s.host, s.port, user, password, s.security) if password else None

    @property
    def configured(self) -> bool:
        return self.transport is not None

    # Rendering

    def common(self) -> dict:
        s = self.settings
        return {
            "console_url": s.console_url,
            "docs_url": s.docs_url,
            "support_email": s.support_email,
        }

    def render(self, template: str, data: dict) -> Rendered:
        if template not in self.index:
            raise MailError("mail_template_unknown", template=template)
        data, held = {**self.common(), **data}, self.index[template]
        subject = self.plain.from_string(held["subject"]).render(**data)
        preheader = self.plain.from_string(held["preheader"]).render(**data)
        page = {**data, "subject": subject, "preheader": preheader, "group": held["group"]}
        html = self.html.get_template(f"{template}.html").render(**page)
        return Rendered(subject, html, html_to_text(html))

    def sample_subject(self, template: str) -> str:
        """The subject with its sample data, for a list of templates."""
        return self.plain.from_string(self.index[template]["subject"]).render(
            **{**self.common(), **self.sample(template)}
        )

    def sample(self, template: str) -> dict:
        if template not in self.index:
            raise MailError("mail_template_unknown", template=template)
        return dict(self.index[template]["sample"])

    def message(self, rendered: Rendered, to: str) -> EmailMessage:
        if not ADDRESS.match(parseaddr(to)[1]):
            raise MailError("mail_address", to=to)
        message = EmailMessage()
        message["Subject"], message["From"], message["To"] = rendered.subject, self.settings.sender, to
        if self.settings.reply_to:
            message["Reply-To"] = self.settings.reply_to
        message["Message-ID"] = make_msgid(domain=parseaddr(self.settings.sender)[1].split("@")[-1] or "cxt2.xyz")
        # quoted-printable keeps every line short and the body 7-bit, which any mail server takes
        message.set_content(rendered.text, cte="quoted-printable")
        message.add_alternative(rendered.html, subtype="html", cte="quoted-printable")
        return message

    # Sending, and what is kept of it

    def _log(self, entry: dict) -> None:
        if self.store is None:
            return
        with self.store.lock:
            held = self.store.data.setdefault("mail", [])
            held[:] = [e for e in held if e["id"] != entry["id"]]
            held.insert(0, entry)
            del held[LOG_KEPT:]
            self.store.save()

    def send(self, template: str, to: str, data: dict) -> dict:
        """Send one message now. The record says what happened, and a failure is recorded, not raised."""
        entry = {
            "id": os.urandom(6).hex(),
            "at": datetime.now(UTC).isoformat(timespec="seconds"),
            "template": template,
            "to": parseaddr(to)[1],
            "subject": None,
            "transport": self.settings.transport,
            "state": "queued",
            "provider_id": None,
            "error": None,
            "code": None,
        }
        try:
            if self.transport is None:
                raise MailError("mail_not_configured")
            rendered = self.render(template, data)
            entry["subject"] = rendered.subject
            entry["provider_id"] = self.transport.deliver(self.message(rendered, to))
            entry["state"] = "sent"
        except Exception as e:
            code = e.code if isinstance(e, MailError) else "mail_template_broken" if isinstance(
                e, TemplateError) else "mail_server_failed"
            entry["state"], entry["code"] = "failed", code
            entry["error"] = str(e) if isinstance(e, MailError) else messages.text(code, template=template)
            logging.getLogger("cp").warning("mail %s to %s failed: %s", template, entry["to"], e)
        self._log(entry)
        return entry

    def queue(self, template: str, to: str, data: dict) -> None:
        """Send in the background, so a slow mail server never slows the call that asked for it."""
        self.pool.submit(self.send, template, to, data)

    def drain(self) -> None:
        self.pool.shutdown(wait=True)
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="mail")

    def delivery(self, provider_id: str) -> dict | None:
        """What Resend says happened to a message, when its API key is set."""
        if self.client is None:
            return None
        try:
            return self.client.get(provider_id)
        except Exception as e:
            logging.getLogger("cp").warning("mail delivery of %s not read: %s", provider_id, e)
            raise MailError("mail_status_unknown") from None
