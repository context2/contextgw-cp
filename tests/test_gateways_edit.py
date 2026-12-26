# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from cp import messages
from cp.app import build_app
from cp.auth import COOKIE, Auth
from tests.conftest import CONSOLE, SECRET

GATEWAY = {"gateway_id": "eu-1", "name": "Frankfurt", "url": "http://gateway.test", "secret": SECRET, "region": "eu"}


def connected(cp):
    assert cp.post("/api/gateways", json=GATEWAY).status_code == 201
    assert cp.post("/api/gateways/eu-1/connect").status_code == 200
    return cp


def test_a_rename_is_saved_and_audited(registered, store):
    out = registered.patch("/api/gateways/eu-1", json={"name": "Frankfurt 2", "region": "eu-central"})
    assert out.status_code == 200 and out.json()["name"] == "Frankfurt 2"
    assert store.data["gateways"]["eu-1"]["region"] == "eu-central"
    assert store.data["audit"][0]["action"] == "gateway.update" and "name" in store.data["audit"][0]["detail"]


def test_an_address_that_does_not_answer_is_refused_unless_forced(registered, fake, store):
    fake.down_hosts.add("nowhere.test")
    refused = registered.patch("/api/gateways/eu-1", json={"url": "http://nowhere.test"})
    assert refused.status_code == 409 and refused.json()["detail"] == messages.text("gateway_moved_unreachable")
    assert store.data["gateways"]["eu-1"]["url"] == "http://gateway.test"
    forced = registered.patch("/api/gateways/eu-1", json={"url": "http://nowhere.test", "force": True})
    assert forced.status_code == 200 and store.data["gateways"]["eu-1"]["url"] == "http://nowhere.test"
    moved = registered.patch("/api/gateways/eu-1", json={"url": "http://gateway2.test"})
    assert moved.status_code == 200


def test_rotation_keeps_the_new_secret_sealed_and_never_shows_it(store, settings, fake):
    settings.secret_key = Fernet.generate_key().decode()
    with TestClient(build_app(store, settings=settings), headers=CONSOLE) as cp:
        connected(cp)
        out = cp.post("/api/gateways/eu-1/secret").json()
        assert out["state"] == "pending" and len(out["secret"]) >= 32
        held = store.data["gateways"]["eu-1"]["secret_next"]
        assert held.startswith("enc:") and out["secret"] not in held
        listed = cp.get("/api/gateways").json()["gateways"][0]
        assert out["secret"] not in str(listed) and listed["secret"]["pending"] is True
        assert out["secret"] not in cp.get("/api/gateways/eu-1").text
        chosen = cp.post("/api/gateways/eu-1/secret", json={"secret": "x" * 40}).json()
        assert chosen["secret"] == "x" * 40


def test_the_gateway_on_the_new_secret_promotes_it(registered, fake, store):
    new = registered.post("/api/gateways/eu-1/secret").json()["secret"]
    assert registered.get("/api/gateways/eu-1/plugins").status_code == 200
    assert store.data["gateways"]["eu-1"].get("secret_next")
    fake.secret = new
    assert registered.get("/api/gateways/eu-1/plugins").status_code == 200
    held = store.data["gateways"]["eu-1"]
    assert "secret_next" not in held and held["secret"] == new and held["rotated_at"]
    assert any(a["action"] == "gateway.secret_rotated" for a in store.data["audit"])
    assert registered.get("/api/gateways").json()["gateways"][0]["secret"]["pending"] is False


def test_abandoning_a_rotation(registered, store):
    registered.post("/api/gateways/eu-1/secret")
    assert registered.delete("/api/gateways/eu-1/secret/next").json() == {"pending": False}
    assert "secret_next" not in store.data["gateways"]["eu-1"]


def test_a_viewer_cannot_edit_a_gateway(store, settings):
    auth = Auth(secret="s" * 40, issuer="https://idp.test", client_id="cp", client_secret="x", base_url="https://c.test")
    with TestClient(build_app(store, auth, settings), headers=CONSOLE) as cp:
        cp.cookies.set(COOKIE, auth.issue("ops@example.com", "viewer"))
        assert cp.patch("/api/gateways/eu-1", json={"name": "x"}).status_code == 403
        assert cp.post("/api/gateways/eu-1/secret").status_code == 403
