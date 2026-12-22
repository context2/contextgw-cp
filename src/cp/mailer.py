# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Mail: the templates, SendPulse over SMTP or its REST API, and a log of what was sent."""

import base64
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
from urllib.parse import quote

from jinja2 import Environment, FileSystemLoader, StrictUndefined

TEMPLATES = Path(__file__).parent / "mail_templates"
LOG_KEPT = 500
ADDRESS = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")
SENDPULSE_HOST = "smtp-pulse.com"
_MARK = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24">'
    '<circle cx="8.677" cy="12" r="8.308" fill="#0044f4"/><circle cx="15.323" cy="12" r="8.308" fill="#00fabe"/>'
    '<path d="M12 4.386A8.308 8.308 0 0 1 12 19.614A8.308 8.308 0 0 1 12 4.386Z" fill="{}"/></svg>'
)


class MailError(Exception):
    pass


@dataclass
class MailSettings:
    """Where mail goes out. SendPulse's SMTP service is the default; its login and SMTP password are in its settings."""

    host: str = SENDPULSE_HOST
    port: int = 587
    user: str | None = None
    password: str | None = None
    security: str = "starttls"  # starttls (587, 2525) | ssl (465) | none
    sender: str = "Context Gateway <no-reply@cxt2.xyz>"  # an address SendPulse has verified for the account
    reply_to: str | None = None
    transport: str = "smtp"  # smtp | api: the REST API sends too, and answers for delivery
    api_id: str | None = None  # SendPulse REST API credentials, for the API transport and for delivery status
    api_secret: str | None = None
    console_url: str = "https://console.cxt2.xyz"
    docs_url: str = "https://contextgw.cxt2.xyz/docs"
    support_email: str = "support@cxt2.xyz"
    logo_url: str = ""  # a PNG: Gmail and Outlook do not draw SVG
    logo_dark_url: str = ""

    @classmethod
    def from_env(cls) -> "MailSettings":
        env = os.environ.get
        base = (env("CP_BASE_URL") or "").rstrip("/")
        return cls(
            host=env("CP_SMTP_HOST", SENDPULSE_HOST),
            port=int(env("CP_SMTP_PORT", "587")),
            user=env("CP_SMTP_USER"),
            password=env("CP_SMTP_PASSWORD"),
            security=env("CP_SMTP_SECURITY", "starttls"),
            sender=env("CP_MAIL_FROM", cls.sender),
            reply_to=env("CP_MAIL_REPLY_TO"),
            transport=env("CP_MAIL_TRANSPORT", "smtp"),
            api_id=env("CP_SENDPULSE_ID"),
            api_secret=env("CP_SENDPULSE_SECRET"),
            console_url=env("CP_CONSOLE_URL", cls.console_url),
            support_email=env("CP_SUPPORT_EMAIL", cls.support_email),
            logo_url=env("CP_MAIL_LOGO_URL", f"{base}/img/mail-logo.png" if base else ""),
            logo_dark_url=env("CP_MAIL_LOGO_DARK_URL", f"{base}/img/mail-logo-dark.png" if base else ""),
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
        self.host, self.port, self.user, self.password, self.security, self.timeout = (
            host,
            port,
            user,
            password,
            security,
            timeout,
        )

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


class ApiTransport:
    """SendPulse's REST API, through its own Python SDK."""

    def __init__(self, client: Any):
        self.client = client

    def deliver(self, message: EmailMessage) -> str:
        html, text = message.get_body(("html",)), message.get_body(("plain",))
        name, address = parseaddr(message["From"])
        to = [{"name": n, "email": a} for n, a in (parseaddr(x) for x in str(message["To"]).split(","))]
        body: dict[str, Any] = {
            "subject": str(message["Subject"]),
            "from": {"name": name, "email": address},
            "to": to,
            "html": base64.b64encode(html.get_content().encode()).decode()
            if html
            else "",  # the API takes the HTML in base64
            "text": text.get_content() if text else "",
        }
        if message["Reply-To"]:
            body["reply_to"] = str(message["Reply-To"])
        reply = self.client.smtp.emails.sendSmtpEmail({"email": body})
        if isinstance(reply, dict) and reply.get("result") is False:
            raise MailError(f"SendPulse refused the message: {reply}")
        return str(reply.get("id") if isinstance(reply, dict) and reply.get("id") else message["Message-ID"])


def sendpulse(api_id: str, api_secret: str, http_client: Any = None, token_storage: Any = None):
    """The SendPulse SDK client; its token is kept in the temporary directory, which a read-only container still has."""
    from sendpulse import Client

    return Client(
        client_id=api_id,
        client_secret=api_secret,
        cache_dir="/tmp/sendpulse",
        http_client=http_client,
        token_storage=token_storage,
    )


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
        if client is None and self.settings.api_id and self.settings.api_secret:
            self.client = sendpulse(self.settings.api_id, self.settings.api_secret)
        self.transport = transport or self._transport()
        self.html = Environment(loader=FileSystemLoader(TEMPLATES), autoescape=True, undefined=StrictUndefined)
        self.plain = Environment(autoescape=False, undefined=StrictUndefined)
        self.index: dict[str, dict] = json.loads((TEMPLATES / "index.json").read_text())
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="mail")

    def _transport(self) -> Transport | None:
        s = self.settings
        if s.transport == "api":
            return ApiTransport(self.client) if self.client else None
        return SmtpTransport(s.host, s.port, s.user, s.password, s.security) if s.user and s.password else None

    @property
    def configured(self) -> bool:
        return self.transport is not None

    # Rendering

    def common(self) -> dict:
        s = self.settings
        light = s.logo_url or "data:image/svg+xml;utf8," + quote(
            _MARK.format("#111111")
        )  # without a hosted PNG, the mark inline: fine in a browser, not in Gmail
        dark = s.logo_dark_url or s.logo_url or "data:image/svg+xml;utf8," + quote(_MARK.format("#ffffff"))
        return {
            "logo_url": light,
            "logo_dark_url": dark,
            "console_url": s.console_url,
            "docs_url": s.docs_url,
            "support_email": s.support_email,
        }

    def render(self, template: str, data: dict) -> Rendered:
        if template not in self.index:
            raise MailError(f"no mail template '{template}'")
        data = {**self.common(), **data}
        html = self.html.get_template(f"{template}.html").render(**data)
        subject = self.plain.from_string(self.index[template]["subject"]).render(**data)
        return Rendered(subject, html, html_to_text(html))

    def sample_subject(self, template: str) -> str:
        """The subject with its sample data, for a list of templates."""
        return self.plain.from_string(self.index[template]["subject"]).render(
            **{**self.common(), **self.sample(template)}
        )

    def sample(self, template: str) -> dict:
        if template not in self.index:
            raise MailError(f"no mail template '{template}'")
        return dict(self.index[template]["sample"])

    def message(self, rendered: Rendered, to: str) -> EmailMessage:
        if not ADDRESS.match(parseaddr(to)[1]):
            raise MailError(f"'{to}' is not an email address")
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
        }
        try:
            if self.transport is None:
                raise MailError("mail is not configured: set CP_SMTP_USER and CP_SMTP_PASSWORD")
            rendered = self.render(template, data)
            entry["subject"] = rendered.subject
            entry["provider_id"] = self.transport.deliver(self.message(rendered, to))
            entry["state"] = "sent"
        except Exception as e:
            entry["state"], entry["error"] = "failed", str(e)[:300]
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
        """What SendPulse says happened to a message, when the REST API is set up."""
        if self.client is None:
            return None
        try:
            return self.client.smtp.emails.getSmtpEmailInfo({"id": provider_id})
        except Exception as e:
            raise MailError(f"SendPulse could not say: {e}") from None
