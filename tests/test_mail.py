# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import email
import json
import re
import socketserver
import threading
import time
from email import policy
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from cp import mailer as mailer_module
from cp.app import build_app
from cp.mailer import TEMPLATES, Mailer, MailError, MailSettings, ResendClient, html_to_text
from tests.conftest import SECRET, add_tenant

FALLBACK = re.compile(r"does not work|doesn't work|didn't work|paste|copy this link|trouble clicking|button above"
                      r"|open this link|link below", re.IGNORECASE)
GATEWAY = {"gateway_id": "eu-1", "name": "F", "url": "http://gateway.test", "secret": SECRET}


class Recorder:
    """A transport that keeps what it was given."""

    def __init__(self):
        self.messages = []

    def deliver(self, message):
        self.messages.append(message)
        return f"id-{len(self.messages)}"

    def subjects(self):
        return [str(m["Subject"]) for m in self.messages]

    def html(self, n=-1):
        return self.messages[n].get_body(("html",)).get_content()


@pytest.fixture
def recorder():
    return Recorder()


@pytest.fixture
def mailer(store, recorder):
    return Mailer(MailSettings(), transport=recorder, store=store)


@pytest.fixture
def mcp(store, settings, mailer):
    with TestClient(build_app(store, settings=settings, mailer=mailer)) as c:
        c.post("/api/gateways", json=GATEWAY)
        c.post("/api/gateways/eu-1/connect")
        yield c


def tenant(cp, tenant_id="acme", plan="pro", email="billing@acme.example"):
    return add_tenant(cp, tenant_id, plan_id=plan, email=email)


# The templates


@pytest.mark.parametrize("template", sorted(json.loads((TEMPLATES / "index.json").read_text())))
def test_every_template_renders_with_its_sample(mailer, template):
    shown = mailer.render(template, mailer.sample(template))
    assert "{{" not in shown.html and "{%" not in shown.html and "{{" not in shown.subject
    assert shown.subject and "<table" in shown.html and shown.text.strip()
    assert f"<title>{shown.subject}</title>" in shown.html.replace("&#39;", "'")
    assert "<img" not in shown.html and "prefers-color-scheme: dark" in shown.html  # no image to break, dark mode
    assert "·" not in shown.html + shown.text and "!" not in shown.subject + shown.text
    assert not FALLBACK.search(shown.html + shown.text)  # the button is the link: no "if it does not work" line
    assert not re.search(r">\s*https?://[^<]*<", shown.html)  # no address shown as text in the HTML


def test_every_template_is_in_the_index_and_every_index_entry_has_a_template():
    files = {f.stem for f in Path(TEMPLATES).glob("*.html") if not f.name.startswith("_")}
    index = json.loads((TEMPLATES / "index.json").read_text())
    assert files == set(index)
    assert all({"name", "group", "subject", "preheader", "sample"} <= set(v) for v in index.values())


def test_every_template_sent_from_the_code_is_in_the_index():
    source = "".join((Path(TEMPLATES).parent / f).read_text() for f in ("app.py", "billing.py", "portal.py"))
    named = set(re.findall(r"""(?:tell\([^,]+,\s*|queue\()\s*"([a-z-]+)\"""", source))
    named |= {"usage-reached", "usage-warning"}  # chosen by level in the usage alerts
    index = json.loads((TEMPLATES / "index.json").read_text())
    assert named <= set(index) and {"subscription-started", "renewal-upcoming", "account-deleted"} <= named


def test_a_template_with_missing_data_is_an_error_not_a_blank(mailer):
    with pytest.raises(Exception, match="inviter_name"):
        mailer.render("invite", {"org_name": "Acme"})
    with pytest.raises(MailError, match="no mail template"):
        mailer.render("nope", {})


def test_values_are_escaped(mailer):
    shown = mailer.render("org-reactivated", {"org_name": "<script>alert(1)</script>"})
    assert "<script>alert(1)</script>" not in shown.html and "&lt;script&gt;" in shown.html


def test_the_plain_text_has_the_words_and_the_links_and_none_of_the_markup(mailer):
    text = mailer.render("invite", mailer.sample("invite")).text
    assert "Grace Hopper invited you" in text and "https://console.cxt2.xyz/invite/9f8e7d6c" in text
    assert "<" not in text and "font:" not in text and "display:none" not in text
    assert "Accept the invitation (https://console.cxt2.xyz/invite/9f8e7d6c)" in text
    assert text.count("https://console.cxt2.xyz/invite/9f8e7d6c") == 1  # only on the action's own line
    assert "Role  Developer" in text and "Expires  29 December 2026" in text  # the facts table, a row a line
    assert (
        html_to_text('<div style="display:none">hidden</div><p>shown <a href="https://x.test/a">here</a></p>').strip()
        == "shown here (https://x.test/a)"
    )


def test_a_customer_is_never_told_what_runs_underneath():
    forbidden = ("jev", "typesafe", "embedder", "reranker", "bge", "minilm", "ms-marco")
    files = list(Path(TEMPLATES).glob("*"))
    found = [(f.name, word) for f in files for word in forbidden if word in f.read_text().lower()]
    assert found == []
    assert [f.name for f in files if "CXT2" in f.read_text()] == []  # the company name is not in the mail


def test_the_message_is_multipart_with_short_lines(mailer):
    message = mailer.message(mailer.render("invoice", mailer.sample("invoice")), "Ada Lovelace <ada@example.com>")
    assert message.get_body(("plain",)) is not None and message.get_body(("html",)) is not None
    assert message["To"] == "Ada Lovelace <ada@example.com>" and message["Message-ID"]
    assert max(len(line) for line in message.as_string().splitlines()) < 998
    with pytest.raises(MailError, match="not an email address"):
        mailer.message(mailer.render("invoice", mailer.sample("invoice")), "not-an-address")


# SMTP, against a small server in this process


class Sink(socketserver.StreamRequestHandler):
    def handle(self):
        send = lambda text: self.wfile.write(text.encode() + b"\r\n")  # noqa: E731
        send("220 sink ready")
        body, reading = [], False
        while raw := self.rfile.readline():
            line = raw.decode().rstrip("\r\n")
            if reading:
                if line == ".":
                    self.server.messages.append("\n".join(body))
                    reading = False
                    send("250 queued")
                else:
                    body.append(line[1:] if line.startswith("..") else line)
                continue
            word = line.upper()
            if word.startswith("EHLO"):
                self.wfile.write(b"250-sink\r\n250 AUTH PLAIN LOGIN\r\n")
            elif word.startswith("AUTH"):
                self.server.logins.append(line)
                send("235 ok")
            elif word == "DATA":
                send("354 go")
                body, reading = [], True
            elif word == "QUIT":
                send("221 bye")
                return
            else:
                send("250 ok")


@pytest.fixture
def sink():
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Sink)
    server.messages, server.logins, server.daemon_threads = [], [], True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()


def test_a_message_goes_out_over_smtp_with_the_login(store, sink):
    settings = MailSettings(
        transport="smtp",
        host="127.0.0.1",
        port=sink.server_address[1],
        user="login@example.com",
        password="smtp-password",
        security="none",
        sender="Context Gateway <no-reply@cxt2.xyz>",
    )
    sent = Mailer(settings, store=store).send("org-reactivated", "ada@example.com", {"org_name": "Acme"})
    assert sent["state"] == "sent" and sent["subject"] == "Acme is active again"
    got = email.message_from_string(sink.messages[0], policy=policy.default)
    assert (
        got["To"] == "ada@example.com"
        and got["From"] == "Context Gateway <no-reply@cxt2.xyz>"
        and got["Subject"] == "Acme is active again"
    )
    assert "Requests to Acme are accepted again" in got.get_body(("plain",)).get_content()
    assert "<table" in got.get_body(("html",)).get_content()
    assert sink.logins and store.data["mail"][0]["state"] == "sent"


def test_a_mail_that_cannot_go_out_is_recorded_not_raised(store):
    settings = MailSettings(host="127.0.0.1", port=1, user="u", password="p", security="none")
    sent = Mailer(settings, store=store).send("org-reactivated", "ada@example.com", {"org_name": "Acme"})
    assert sent["state"] == "failed" and sent["error"] and store.data["mail"][0]["state"] == "failed"


def test_without_settings_mail_is_off_and_says_so(store):
    mailer = Mailer(MailSettings(), store=store)
    assert mailer.configured is False
    assert "not configured" in mailer.send("org-reactivated", "ada@example.com", {"org_name": "x"})["error"]


# Resend's REST API


class FakeResend:
    """Resend's HTTP API in memory: a send and a lookup."""

    def __init__(self, refuse: bool = False):
        self.sent, self.calls, self.refuse = [], [], refuse

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.calls.append((request.method, request.url.path, request.headers.get("authorization")))
        if request.method == "POST" and request.url.path == "/emails":
            if self.refuse:
                return httpx.Response(403, json={"message": "The cxt2.xyz domain is not verified"})
            self.sent.append(json.loads(request.content))
            return httpx.Response(200, json={"id": "rs-123"})
        if request.url.path == "/emails/rs-123":
            return httpx.Response(200, json={"id": "rs-123", "last_event": "delivered"})
        return httpx.Response(404, json={"message": "not found"})


def api_mailer(store, fake):
    client = ResendClient("re_key", http=httpx.Client(transport=httpx.MockTransport(fake.handle)))
    return Mailer(MailSettings(api_key="re_key"), store=store, client=client)


def test_a_message_goes_out_through_the_resend_api(store):
    fake = FakeResend()
    sent = api_mailer(store, fake).send(
        "payment-received", "ada@example.com", Mailer(MailSettings()).sample("payment-received")
    )
    assert sent["state"] == "sent" and sent["provider_id"] == "rs-123"
    body = fake.sent[0]
    assert body["subject"] == "Receipt for your payment of $419.00" and body["to"] == ["ada@example.com"]
    assert body["from"] == "Context Gateway <no-reply@cxt2.xyz>"
    assert "$419.00" in body["html"] and "$419.00" in body["text"]
    assert fake.calls[0] == ("POST", "/emails", "Bearer re_key")


def test_a_refusal_from_resend_is_recorded_with_its_reason(store):
    sent = api_mailer(store, FakeResend(refuse=True)).send(
        "welcome", "ada@example.com", Mailer(MailSettings()).sample("welcome")
    )
    assert sent["state"] == "failed" and "not verified" in sent["error"]


def test_delivery_is_asked_of_resend_when_its_key_is_set(store):
    mailer = api_mailer(store, FakeResend())
    assert mailer.delivery("rs-123")["last_event"] == "delivered"
    assert Mailer(MailSettings(), store=store).delivery("rs-123") is None


def test_over_smtp_the_key_is_the_password_and_the_user_is_resend():
    mailer = Mailer(MailSettings(transport="smtp", api_key="re_key"))
    assert mailer.configured and (mailer.transport.user, mailer.transport.password) == ("resend", "re_key")
    assert mailer.transport.host == "smtp.resend.com"


# The control plane sends mail when things happen, and only to the tenant's contact


def test_the_mail_endpoints_list_preview_and_send_a_test(mcp, recorder):
    status = mcp.get("/api/mail").json()
    assert status["configured"] is True and len(status["templates"]) == 24 and status["templates"][0]["id"]
    shown = mcp.get("/api/mail/templates/invoice").json()
    assert shown["subject"].startswith("Invoice ") and "<table" in shown["html"] and "Pay the invoice" in shown["text"]
    assert mcp.get("/api/mail/templates/nope").status_code == 404
    sent = mcp.post("/api/mail/test", json={"template": "welcome", "to": "ops@example.com"})
    assert sent.status_code == 200 and recorder.subjects() == ["Your Context Gateway account is ready"]
    assert mcp.get("/api/mail/log").json()["mail"][0]["to"] == "ops@example.com"
    assert mcp.post("/api/mail/test", json={"template": "welcome", "to": "not-an-email"}).status_code == 422


def test_a_test_mail_says_when_mail_is_not_set_up(store, settings):
    with TestClient(build_app(store, settings=settings)) as cp:
        assert cp.get("/api/mail").json()["configured"] is False
        reply = cp.post("/api/mail/test", json={"template": "welcome", "to": "ops@example.com"})
        assert reply.status_code == 502 and "not configured" in reply.json()["detail"]


def test_suspending_and_reactivating_an_organization_mails_the_tenant(mcp, mailer, recorder):
    tenant(mcp)
    mcp.patch("/api/orgs/eu-1:acme", json={"status": "suspended", "reason": "an unpaid invoice"})
    mailer.drain()
    assert recorder.subjects() == ["Acme has been suspended"] and "an unpaid invoice" in recorder.html()
    assert str(recorder.messages[0]["To"]) == "billing@acme.example"
    mcp.patch("/api/orgs/eu-1:acme", json={"status": "active"})
    mailer.drain()
    assert recorder.subjects()[-1] == "Acme is active again"
    mcp.patch("/api/orgs/eu-1:acme", json={"status": "active"})  # nothing about status changed
    mailer.drain()
    assert len(recorder.messages) == 2


def text_of(recorder, n=-1):
    return recorder.messages[n].get_body(("plain",)).get_content()


def test_a_plan_change_mails_what_changed(mcp, mailer, recorder):
    tenant(mcp, plan="basic")
    mcp.patch("/api/orgs/eu-1:acme", json={"plan_id": "pro"})
    mailer.drain()
    assert recorder.subjects() == ["Acme is now on the Ultimate plan"]
    assert "Spaces  3  50" in text_of(recorder) and "$399.00 a month" in text_of(recorder)


def test_new_limits_are_mailed_and_an_unchanged_limit_is_not(mcp, mailer, recorder):
    tenant(mcp)
    mcp.patch("/api/orgs/eu-1:acme", json={"limits": {"spaces": 80}})
    mcp.patch("/api/orgs/eu-1:acme", json={"limits": {"spaces": 80}})  # the same again
    mailer.drain()
    assert recorder.subjects() == ["New limits for Acme"] and "Spaces  50  80" in text_of(recorder)


def test_an_organization_made_and_deleted_by_an_operator_is_mailed(mcp, mailer, recorder):
    tenant(mcp)
    made = mcp.post("/api/orgs", json={"org_id": "acme-eu", "name": "Acme Europe", "tenant": "acme"})
    assert made.status_code == 201
    mailer.drain()
    assert recorder.subjects() == ["Acme Europe was added to your account"]
    assert "Plan  Basic" in text_of(recorder) and str(recorder.messages[0]["To"]) == "billing@acme.example"
    assert mcp.delete("/api/orgs/eu-1:acme-eu").status_code == 200
    mailer.drain()
    assert recorder.subjects()[-1] == "Acme Europe was deleted" and "cannot be undone" in text_of(recorder)


def test_a_minted_token_is_announced_but_never_sent(mcp, mailer, recorder):
    tenant(mcp)
    mcp.post("/api/orgs/eu-1:acme/tokens", json={"subject": "support-agent", "role": "developer"})
    mailer.drain()
    assert recorder.subjects() == ["New access token in Acme"]
    assert "support-agent" in recorder.html() and "token-for-acme" not in recorder.html()


def test_sign_up_sends_a_welcome(mcp, mailer, recorder):
    reply = mcp.post(
        "/api/public/signup", json={"tenant_id": "initech", "name": "Initech", "email": "ada.lovelace@initech.example"}
    )
    assert reply.status_code == 201
    mailer.drain()
    assert recorder.subjects() == ["Your Context Gateway account is ready"] and "Hi Ada" in recorder.html()


def test_a_tenant_with_no_contact_gets_no_mail_and_nothing_breaks(mcp, mailer, recorder):
    tenant(mcp, email=None)
    assert mcp.patch("/api/orgs/eu-1:acme", json={"status": "suspended"}).status_code == 200
    mailer.drain()
    assert recorder.messages == []


def test_usage_alerts_go_out_once_at_80_percent_and_once_at_the_limit(mcp, mailer, recorder, store):
    tenant(mcp)
    day = time.strftime("%Y-%m-%d", time.gmtime())

    def used(n):
        store.data["usage"]["eu-1|acme|today"] = {
            "gateway": "eu-1",
            "org": "acme",
            "day": day,
            "counts": {"searches": n},
        }
        mcp.app.state.usage_alerts()
        mailer.drain()

    store.data["mail_sent"]["invite|linus@example.com|acme"] = True
    used(50_000)
    assert recorder.messages == []
    assert store.data["mail_sent"]["invite|linus@example.com|acme"]  # an invite stays sent: never mailed again
    used(85_000)
    used(90_000)
    assert recorder.subjects() == ["Acme has used 85% of today's searches"]
    used(100_000)
    used(120_000)
    assert recorder.subjects() == ["Acme has used 85% of today's searches", "Acme reached today's search limit"]


def test_an_invoice_mail_carries_the_pay_link(store, settings, mailer, recorder):
    import httpx

    calls = []

    def stripe(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path.endswith("/finalize"):
            return httpx.Response(
                200, json={"id": "in_1", "status": "open", "hosted_invoice_url": "https://pay.test/in_1"}
            )
        return httpx.Response(200, json={"id": "in_1" if request.url.path == "/v1/invoices" else "cus_1"})

    settings.stripe_key, settings.stripe_client = "sk_test", httpx.Client(transport=httpx.MockTransport(stripe))
    with TestClient(build_app(store, settings=settings, mailer=mailer)) as cp:
        cp.post("/api/gateways", json=GATEWAY)
        tenant(cp)
        assert cp.post("/api/orgs/eu-1:acme/invoice").status_code == 201
    mailer.drain()
    assert recorder.subjects() == ["Invoice in_1 from Context Gateway"]
    assert "https://pay.test/in_1" in recorder.html() and "$399.00" in recorder.html()


def test_the_wordmark_is_text_and_the_footer_names_the_sender(mailer):
    shown = mailer.render("org-reactivated", {"org_name": "x"})
    assert ">Context Gateway</td>" in shown.html and "Sent by Context Gateway." in shown.text
    assert "support@cxt2.xyz" in shown.text and shown.text.startswith("Context Gateway\n")


def test_settings_come_from_the_environment(monkeypatch):
    for name, value in {
        "CP_MAIL_TRANSPORT": "smtp",
        "CP_SMTP_USER": "me@example.com",
        "CP_SMTP_PASSWORD": "pw",
        "CP_SMTP_PORT": "2525",
        "CP_MAIL_FROM": "Ops <ops@example.com>",
        "CP_CONSOLE_URL": "https://console.example.com",
    }.items():
        monkeypatch.setenv(name, value)
    s = MailSettings.from_env()
    assert (s.host, s.port, s.user, s.sender) == ("smtp.resend.com", 2525, "me@example.com", "Ops <ops@example.com>")
    assert s.console_url == "https://console.example.com"
    assert mailer_module.Mailer(s).configured is True
