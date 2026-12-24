# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Two tenants on a gateway that knows its people, and sign-ins for each kind of person."""
from fastapi import Header, HTTPException
from fastapi.testclient import TestClient

from cp.app import Settings, build_app
from cp.auth import COOKIE, Auth
from cp.catalog import ADAPTER1_LIMITS
from cp.mailer import Mailer, MailSettings
from cp.portal import gateway_uid
from tests.conftest import ISSUER, SECRET, FakeGateway
from tests.fake_stripe import KEY, FakeStripe

IDP = "https://idp.test"
BASE = "https://control.test"
ADA_TOP, BOB_TOP = "u-a481472d788d", "u-3f9a1c2b7d4e"
ADA = {"sub": "ada-sub", "email": "ada@example.com", "name": "Ada Lovelace"}
BOB = {"sub": "bob-sub", "email": "bob@example.com", "name": "Bob Baker"}


class PeopleGateway(FakeGateway):
    """A gateway at adapter 3: it answers who a person is and which organizations they reach."""

    def __init__(self):
        super().__init__()
        self.people: dict[str, dict] = {}
        self.deleted: list[str] = []
        self.people_fail, self.people_calls = False, 0
        self.adapter, self.connected = 2, True

        def check(authorization):
            if not (authorization or "").startswith("Bearer "):
                raise HTTPException(401, "no token")

        @self.app.get("/cx/v1/control/people/{uid}")
        def person(uid: str, authorization: str | None = Header(None)):
            check(authorization)
            self.people_calls += 1
            if self.people_fail:
                raise HTTPException(500, "people are broken")
            if uid not in self.people:
                raise HTTPException(404, "no such person")
            return self.people[uid]

        @self.app.delete("/cx/v1/control/people/{uid}")
        def forget(uid: str, purge: bool = False, authorization: str | None = Header(None)):
            check(authorization)
            self.deleted.append(uid)
            return {"deleted": self.people.pop(uid, None) is not None}


class Recorder:
    def __init__(self):
        self.messages = []

    def deliver(self, message):
        self.messages.append(message)
        return f"id-{len(self.messages)}"

    def subjects(self):
        return [str(m["Subject"]) for m in self.messages]


def org(gid, org_id, tenant, name, parent=None, plan="free"):
    return {"gateway": gid, "org_id": org_id, "tenant": tenant, "name": name, "parent": parent, "status": "active",
            "plan_id": plan, "limits": {}, "models": {}, "synced": True, "error": None, "origin": "gateway"}


class World:
    """The control plane with tenants A (Ada) and B (Bob); Ada is also a member of Bob's b-research."""

    def __init__(self, store, adapter=3, stripe=True, mail=False):
        self.store, self.gw, self.stripe, self.recorder = store, PeopleGateway(), FakeStripe(), Recorder()
        self.auth = Auth("s" * 40, IDP, "cp", "x", base_url=BASE)
        self.settings = Settings(issuer=ISSUER, gateway_client=TestClient(self.gw.app),
                                 stripe_key=KEY if stripe else None, stripe_client=self.stripe.client)
        self.mailer = Mailer(MailSettings(), transport=self.recorder, store=store) if mail else None
        data = store.data
        data["gateways"]["main"] = {"name": "Main", "url": "http://gateway.test", "region": "eu", "secret": SECRET}
        data["health"]["main"] = {"up": True, "connected": True, "adapter": adapter, "limits": sorted(ADAPTER1_LIMITS),
                                  "plan_keys": ["id", "name", "limits", "features", "models"], "tenants": True,
                                  "agents": True, "people": adapter >= 3, "org_billing": adapter >= 3}
        for top, who in ((ADA_TOP, ADA), (BOB_TOP, BOB)):
            data["tenants"][top] = {"name": f"{who['name']}'s organization", "gateway": "main", "origin": "gateway",
                                    "email": who["email"], "owner": {"sub": who["sub"], "iss": IDP, "name": who["name"],
                                                                     "user_id": gateway_uid(IDP, who["sub"])}}
        for record in (org("main", ADA_TOP, ADA_TOP, "Ada's organization"),
                       org("main", "a-dev", ADA_TOP, "Dev", ADA_TOP),
                       org("main", BOB_TOP, BOB_TOP, "Bob's organization", plan="pro"),
                       org("main", "b-research", BOB_TOP, "Research", BOB_TOP, plan="basic")):
            data["orgs"][f"main:{record['org_id']}"] = record
        store.save()
        if adapter >= 3:
            self.gw.people[gateway_uid(IDP, ADA["sub"])] = {
                "uid": gateway_uid(IDP, ADA["sub"]), "home": ADA_TOP, "memberships": [
                    {"org_id": ADA_TOP, "tenant": ADA_TOP, "relation": "owner", "role": "admin"},
                    {"org_id": "a-dev", "tenant": ADA_TOP, "relation": "owner", "role": "admin"},
                    {"org_id": "b-research", "tenant": BOB_TOP, "relation": "member", "role": "developer"}],
                "invites": []}
            self.gw.people[gateway_uid(IDP, BOB["sub"])] = {
                "uid": gateway_uid(IDP, BOB["sub"]), "home": BOB_TOP, "memberships": [
                    {"org_id": BOB_TOP, "tenant": BOB_TOP, "relation": "owner", "role": "admin"},
                    {"org_id": "b-research", "tenant": BOB_TOP, "relation": "owner", "role": "admin"}],
                "invites": []}
        self.app = build_app(store, auth=self.auth, settings=self.settings, mailer=self.mailer)

    def client(self, role="customer", who=ADA, header=True) -> TestClient:
        c = TestClient(self.app, base_url=BASE)
        if role == "customer":
            token = self.auth.issue(who["email"], "customer", uid=who["sub"], iss=IDP, email=who["email"],
                                    name=who["name"])
        else:
            token = self.auth.issue("ops@example.com", role)
        c.cookies.set(COOKIE, token)
        if header:
            c.headers["X-CP-Console"] = "1"
        return c
