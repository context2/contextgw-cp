# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import httpx
import pytest
from fastapi import HTTPException

from cp.gateway import Gateway, GatewayError
from tests.conftest import ISSUER, SECRET

INSTALL = {"name": "presidio", "version": "1.0.0", "action": "install"}


@pytest.fixture
def jobs(fake, registered):
    fake.adapter = 2
    registered.get("/api/overview")  # the first poll learns that this gateway runs module jobs
    return registered


def test_an_install_starts_a_job_that_is_followed_to_its_end(jobs, fake, store):
    reply = jobs.post("/api/gateways/eu-1/plugins", json=INSTALL)
    assert reply.status_code == 202
    job_id = reply.json()["job_id"]
    assert reply.json()["state"] == "running"
    sent = fake.module_headers[-1]
    assert sent["prefer"] == "respond-async" and sent["idempotency-key"] == job_id
    assert [j["job_id"] for j in jobs.get("/api/gateways/eu-1/plugins").json()["jobs"]] == [job_id]
    fake.jobs[job_id]["state"] = "running"
    assert jobs.get(f"/api/gateways/eu-1/plugins/jobs/{job_id}").json()["state"] == "running"
    fake.jobs[job_id] |= {"state": "succeeded", "result": {"restart_required": False}}
    done = jobs.get(f"/api/gateways/eu-1/plugins/jobs/{job_id}").json()
    assert done["state"] == "succeeded" and done["result"] == {"restart_required": False}
    assert jobs.get("/api/gateways/eu-1/plugins").json()["jobs"] == []
    jobs.get(f"/api/gateways/eu-1/plugins/jobs/{job_id}")
    ends = [a["detail"] for a in store.data["audit"] if a["action"] == "plugin.install"]
    assert ends == ["presidio 1.0.0 (succeeded)", "presidio 1.0.0 (started)"]


def test_a_failed_job_says_why(jobs, fake):
    job_id = jobs.post("/api/gateways/eu-1/plugins", json=INSTALL).json()["job_id"]
    fake.jobs[job_id] |= {"state": "failed", "error": {"code": "unavailable", "detail": "pip failed: no wheel"}}
    out = jobs.get(f"/api/gateways/eu-1/plugins/jobs/{job_id}").json()
    assert out["state"] == "failed" and out["error"]["detail"] == "pip failed: no wheel"


def test_a_job_the_gateway_forgot_is_lost_and_an_unknown_one_is_404(jobs, fake):
    job_id = jobs.post("/api/gateways/eu-1/plugins", json=INSTALL).json()["job_id"]
    fake.jobs.clear()
    out = jobs.get(f"/api/gateways/eu-1/plugins/jobs/{job_id}").json()
    assert out["state"] == "failed" and out["error"]["code"] == "lost"
    assert jobs.get("/api/gateways/eu-1/plugins/jobs/nope").status_code == 404


def test_a_gateway_away_for_a_moment_keeps_the_job_running(jobs, fake):
    job_id = jobs.post("/api/gateways/eu-1/plugins", json=INSTALL).json()["job_id"]
    route = "/cx/v1/control/modules/jobs/{job_id}"
    fake.app.router.routes = [r for r in fake.app.router.routes if getattr(r, "path", "") != route]

    @fake.app.get(route)
    def busy(job_id: str):
        raise HTTPException(503, "restarting")

    out = jobs.get(f"/api/gateways/eu-1/plugins/jobs/{job_id}")
    assert out.status_code == 200 and out.json()["state"] == "queued" and out.json()["reachable"] is False


def test_an_older_gateway_installs_inline_with_a_long_timeout(registered, fake, monkeypatch):
    seen = []
    real = Gateway.call

    def spy(self, method, path, body=None, query=None, timeout=None, headers=None):
        seen.append((path, timeout))
        return real(self, method, path, body, query, timeout, headers)

    monkeypatch.setattr(Gateway, "call", spy)
    reply = registered.post("/api/gateways/eu-1/plugins", json=INSTALL)
    assert reply.status_code == 200 and reply.json()["state"] == "applied"
    assert ("/modules/install", 900) in seen and fake.jobs == {}


def test_a_timeout_and_headers_reach_the_gateway_and_a_slow_gateway_is_not_a_bare_502():
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.headers.get("prefer"), request.extensions["timeout"]["read"]))
        if request.url.path.endswith("/slow"):
            raise httpx.ReadTimeout("slow", request=request)
        return httpx.Response(202, json={"job_id": "j"}, headers={"Location": "/cx/v1/control/modules/jobs/j"})

    g = Gateway("http://gateway.test", SECRET, ISSUER, httpx.Client(transport=httpx.MockTransport(handler), timeout=15))
    out = g.call("POST", "/modules/install", {}, timeout=900, headers={"Prefer": "respond-async"})
    assert out == {"job_id": "j", "accepted": True, "location": "/cx/v1/control/modules/jobs/j"}
    assert calls[-1] == ("respond-async", 900)
    g.call("GET", "/manifest")
    assert calls[-1][1] == 15
    with pytest.raises(GatewayError) as e:
        g.call("POST", "/slow")
    assert e.value.status == 504 and "did not answer in time" in e.value.detail
