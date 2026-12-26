# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Every error message follows one standard: plain sentences that say what happened and what to do next."""
import re
import string

import httpx
import pytest
from fastapi.testclient import TestClient

from cp import messages
from cp.app import build_app
from cp.gateway import Gateway, GatewayError
from tests.conftest import ISSUER, SECRET

SAMPLE = {"who": "the gateway eu-1", "doing": "installing the module", "field": "plan", "gateway": "eu-1",
          "org": "acme", "tenant": "acme", "plan": "Basic", "template": "welcome", "handle": "acme",
          "orgs": "2 organizations", "cap": 3, "topic": "orgs", "limit": "seats", "model": "small",
          "kind": "embedder", "feature": "skill_review", "month": "2026-12", "to": "ada@example.com",
          "module": "presidio", "size": 32}
BANNED = re.compile(
    r"\b(timeout|timed out|upstream|json|exception|traceback|stack|readtimeout|connecterror|connectionerror|httpx"
    r"|http|status code|values\.yaml|helm|stripe|resend|pip|ago)\b"
    r"|(?-i:\bNone\b|\bnull\b|\bundefined\b)|\bCP_[A-Z_]+|\bu-[0-9a-f]{12}\b|\bcontrol:"
    r"|it may|might still|!|\u00b7|\b[1-5]\d\d\b",
    re.IGNORECASE)


def every_text():
    """Each situation as an operator and as a customer reads it, filled in with sample values."""
    for code in messages.ENTRIES:
        for customer in (False, True):
            yield code, customer, messages.title(code, customer), messages.text(code, customer, **SAMPLE)


@pytest.mark.parametrize(("code", "customer", "title", "text"), list(every_text()),
                         ids=lambda v: v if isinstance(v, str) and v in messages.ENTRIES else None)
def test_each_message_follows_the_standard(code, customer, title, text):
    assert not BANNED.search(text) and not BANNED.search(title), text
    assert text.endswith(".") and text[0].isupper() and len(text) < 200, text
    assert 1 <= len(title.split()) <= 5 and not title.endswith(".") and title[0].isupper(), title
    assert len(text.split(". ")) >= 2 or code in ("account_paid", "account_confirm"), "what happened, then what to do"


def test_every_placeholder_has_a_sample():
    fields = {f for e in messages.ENTRIES.values() for t in (e.text, *(e.customer or ()))
              for _, f, _, _ in string.Formatter().parse(t) if f}
    assert fields <= set(SAMPLE)


def test_a_customer_never_reads_a_gateway_name_or_an_operator_detail():
    for code, entry in messages.ENTRIES.items():
        if entry.customer:
            assert "eu-1" not in messages.text(code, True, **SAMPLE), code
    assert messages.customer_path("/api/account/orgs/x") and not messages.customer_path("/api/gateways")


def test_a_gateway_is_named_once_and_a_sentence_starts_with_a_capital():
    assert messages.who("eu-1") == "the gateway eu-1" and messages.who("EU gateway") == "EU gateway"
    assert messages.who("") == "the gateway"
    assert messages.text("gateway_unreachable", who=messages.who("eu-1")).startswith("The control plane")
    assert messages.text("gateway_error", who="the gateway eu-1").startswith("The gateway eu-1 had a problem")


def test_a_field_is_named_in_plain_words():
    assert messages.field_name(("body", "tenant_id")) == "handle"
    assert messages.field_name(("body", "plan", "max_seats")) == "max seats"
    assert messages.invalid([{"loc": ("body", "secret"), "type": "string_too_short", "ctx": {"min_length": 32}}]) \
        == ("short_field", {"field": "secret", "size": 32})
    assert messages.invalid([{"loc": ("body", "email"), "type": "missing"}]) == ("missing_field",
                                                                                   {"field": "email address"})
    assert messages.invalid([{"loc": ("body",), "type": "missing"}]) == ("empty_request", {})


def gateway(handler) -> Gateway:
    return Gateway("http://gateway.test", SECRET, ISSUER, httpx.Client(transport=httpx.MockTransport(handler)),
                   name="eu-1")


def refuse(status: int, detail: object = "no"):
    return lambda request: httpx.Response(status, json={"detail": detail})


def drop(error: type[Exception]):
    def handler(request: httpx.Request) -> httpx.Response:
        raise error("down", request=request)
    return handler


@pytest.mark.parametrize(("handler", "method", "path", "code", "status"), [
    (drop(httpx.ConnectError), "GET", "/manifest", "gateway_unreachable", 502),
    (drop(httpx.ReadTimeout), "GET", "/manifest", "gateway_timeout", 504),
    (drop(httpx.ReadTimeout), "POST", "/modules/install", "gateway_timeout_change", 504),
    (refuse(401), "GET", "/manifest", "gateway_credentials", 502),
    (refuse(403), "GET", "/manifest", "gateway_credentials", 502),
    (refuse(404), "GET", "/orgs/x/usage", "gateway_not_found", 404),
    (refuse(409), "PUT", "/orgs/x", "gateway_conflict", 409),
    (refuse(422, [{"loc": ["body", "plan", "name"], "msg": "x"}]), "PUT", "/orgs/x", "gateway_invalid", 422),
    (refuse(429), "GET", "/usage", "gateway_busy", 429),
    (refuse(503), "GET", "/usage", "gateway_error", 502),
    (refuse(405), "POST", "/connect", "gateway_refused", 502),
    (lambda request: httpx.Response(200, text="<html>"), "GET", "/manifest", "gateway_unreadable", 502),
])
def test_each_gateway_failure_has_its_own_situation(handler, method, path, code, status):
    with pytest.raises(GatewayError) as e:
        gateway(handler).call(method, path)
    assert (e.value.code, e.value.status) == (code, status)
    assert "eu-1" in e.value.detail and not BANNED.search(e.value.detail)


def test_a_slow_change_says_to_check_before_trying_again_and_a_slow_read_says_nothing_changed():
    with pytest.raises(GatewayError) as change:
        gateway(drop(httpx.ReadTimeout)).call("POST", "/modules/install")
    with pytest.raises(GatewayError) as read:
        gateway(drop(httpx.ReadTimeout)).call("GET", "/modules")
    assert "installing the module" in change.value.detail and "check the current status" in change.value.detail.lower()
    assert "listing its modules" in read.value.detail and "Nothing was changed" in read.value.detail


def test_an_error_reply_carries_a_code_a_title_and_for_a_fault_a_request_id(store, settings):
    with TestClient(build_app(store, settings=settings)) as cp:
        missing = cp.get("/api/gateways/nope").json()
        assert missing == {"detail": messages.text("gateway_unknown", gateway="nope"), "code": "gateway_unknown",
                           "title": "Gateway not found"}
        bad = cp.post("/api/gateways", json={"gateway_id": "eu-2", "name": "x", "url": "https://x", "secret": "s"})
        assert bad.status_code == 422 and bad.json()["code"] == "short_field" and "secret" in bad.json()["detail"]
    fault = messages.problem("unexpected", "/api/account")
    assert fault.status_code == 500 and b"support@cxt2.xyz" in fault.body and b"req_" in fault.body
