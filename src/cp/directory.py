# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The directory pages: agents from the identity provider and the gateways, one row each, and the accounts it holds."""
from datetime import UTC, datetime
from typing import Literal

from fastapi import FastAPI, HTTPException

from cp import agentsync, messages
from cp.core import Core
from cp.gateway import GatewayError
from cp.idp import IdpError, account, agent
from cp.messages import Refusal


def mount(app: FastAPI, core: Core, sync_agents: agentsync.AgentSync | None) -> None:
    """Add the agent and account routes to the app."""
    store, idp = core.store, core.idp

    def owners() -> dict[str, str]:
        """The identity provider's id of each tenant's owner, to the tenant."""
        return {t["owner"]["sub"]: tid for tid, t in store.data["tenants"].items() if (t.get("owner") or {}).get("sub")}

    def gateway_agents() -> tuple[list[dict], dict[str, dict]]:
        """The agents each gateway reports: tokens issued to them and the calls it saw; a failing gateway says so."""
        rows: dict[tuple, dict] = {}
        state: dict[str, dict] = {}
        now = datetime.now(UTC).isoformat()
        for gid in store.data["gateways"]:
            if not core.abilities(gid).get("agents"):
                continue
            try:
                out = core.gateway(gid).call("GET", "/agents")
                seen, registered = out.get("agents") or [], out.get("registered") or []
            except (GatewayError, HTTPException) as e:
                state[gid] = {"ok": False, "error": e.detail}
                continue
            except (KeyError, TypeError, AttributeError):
                name = store.data["gateways"][gid].get("name") or gid
                state[gid] = {"ok": False, "error": messages.text("gateway_agents_unreadable", who=messages.who(name))}
                continue
            state[gid] = {"ok": True, "error": None}
            for t in registered:
                active = t.get("tokens_active") or 0
                status = "active" if active and t.get("last_used_at") else "idle" if active else \
                    "expired" if t.get("expires_at") and t["expires_at"] < now and not t.get("revoked") else "revoked"
                rows[(gid, t["subject"], t.get("org"))] = {
                    "name": t["subject"], "id": t["subject"], "sources": ["gateway"], "org": t.get("org"),
                    "gateway": gid, "status": status, "tokens_active": active, "tokens_total": t.get("tokens_total"),
                    "last_active": t.get("last_used_at"), "type": None, "kind": None, "owner_uid": t.get("owner")}
            for a in seen:
                orgs = a.get("orgs") or [None]
                for org in orgs:
                    held = rows.get((gid, a["agent"], org)) or rows.setdefault((gid, a["agent"], org), {
                        "name": a["agent"], "id": a["agent"], "sources": ["gateway"], "org": org, "gateway": gid,
                        "status": "active", "tokens_active": 0, "tokens_total": 0, "last_active": None,
                        "type": None, "kind": None, "owner_uid": None, "seen_only": True})
                    held["last_active"] = max(filter(None, (held["last_active"], a.get("last_seen"))), default=None)
                    if held["status"] == "idle":
                        held["status"] = "active"
        found = []
        for (gid, subject, org), row in rows.items():
            twins = sum(1 for g, s, _ in rows if (g, s) == (gid, subject))
            record = store.data["orgs"].get(core.key_of(gid, org or ""))
            row["key"] = f"{gid}:{subject}" if twins == 1 else f"{gid}:{subject}@{org}"
            row["tenant"] = record["tenant"] if record else None
            found.append(row)
        return found, state

    def people() -> set[str]:
        """Every name a known person goes by: tenant owners and members, by email and identity provider id."""
        return {str(v).lower() for t in store.data["tenants"].values() for v in (
            t.get("email"), (t.get("owner") or {}).get("sub"), (t.get("owner") or {}).get("user_id"),
            *(t.get("people") or ())) if v}

    @app.get("/api/agents")
    def agents(tenant: str | None = None, source: Literal["identity", "gateway"] | None = None):
        """Agents from the identity provider and the gateways, one row each; a failing source never hides the other."""
        ident = {"configured": idp is not None, "allowed": True, "error": None,
                 **(agentsync.status(store) if sync_agents else {"sync": "off", "write": None, "message": None})}
        found: list[dict] = []
        types: list = []
        if idp is not None:
            try:
                found = [agent(a) for a in idp.agents()]
            except IdpError as e:
                ident["allowed"] = not e.denied
                ident["error"] = messages.text("directory_agents_denied") if e.denied else e.detail
            try:
                types = idp.agent_types() if found else []
            except IdpError:
                types = []
        mine, gateways_state = gateway_agents()
        emails = {(t.get("owner") or {}).get("user_id"): t.get("email") for t in store.data["tenants"].values()}
        by_owner, by_handle = owners(), {r["org_id"]: r for r in core.orgs_where()}
        merged = {row["key"]: {**row, "owner": emails.get(row.pop("owner_uid"))} for row in mine}
        by_subject = {(r["gateway"], r["id"]): r for r in merged.values()}
        by_triple = {(r["gateway"], r["id"], r["org"]): r for r in merged.values()}
        made = {e["id"]: e for e in (store.data.get("agent_ids") or {}).values() if e.get("id")}
        for a in found:
            if entry := made.get(a["id"]):  # an identity this service made for a gateway's agent: one row
                twin = by_triple.get((entry["gateway"], entry["subject"], entry["org"]))
                if twin:
                    twin.update(identity_id=a["id"], sources=["gateway", "identity"], type=a["type"])
                    continue
                a = {**a, "name": entry["subject"], "client_id": entry["subject"]}
            tid = by_owner.get(a["owner_id"] or "")
            record = by_handle.get(a["ou"] or "")
            tid = tid or (record["tenant"] if record else None)
            gid = store.data["tenants"].get(tid or "", {}).get("gateway")
            org = record["org_id"] if record and record["tenant"] == tid else tid
            status = str(a["status"]).lower()
            if entry:
                tid, gid, org = entry.get("tenant"), entry["gateway"], entry["org"]
            twin = None if entry else by_subject.get((gid, a["client_id"] or "")) or by_subject.get((gid, a["id"]))
            if twin:
                twin.update(name=a["name"], type=a["type"], kind=a["kind"], identity_id=a["id"],
                            sources=["identity", "gateway"], status=twin["status"] if status == "active" else status)
                continue
            merged[f"identity:{a['id']}"] = {
                "key": f"identity:{a['id']}", "name": a["name"], "id": a["client_id"] or a["id"],
                "identity_id": a["id"],
                "sources": ["identity"], "tenant": tid, "org": org, "gateway": gid, "status": status,
                "tokens_active": None, "tokens_total": None, "last_active": a["last_login"], "type": a["type"],
                "kind": a["kind"], "owner": store.data["tenants"].get(tid or "", {}).get("email")}
        known = people()
        for key, row in list(merged.items()):  # a person seen calling is no agent; tokens and provider agents stay
            if row.pop("seen_only", False) and row["sources"] == ["gateway"] and str(row["id"]).lower() in known:
                del merged[key]
        shown = [r for r in merged.values() if (tenant is None or r["tenant"] == tenant)
                 and (source is None or source in r["sources"])]
        shown.sort(key=lambda r: (r["name"].lower(), r["key"]))
        return {"sources": {"identity": ident, "gateways": gateways_state}, "agents": shown, "types": types}

    @app.get("/api/users")
    def users(tenant: str | None = None):
        """The accounts in the identity provider, each tied to the tenant and organization whose handle is its unit."""
        if idp is None:
            return {"configured": False, "users": []}
        by_handle = {r["org_id"]: r for r in core.orgs_where()}
        by_owner = owners()
        try:
            found = [account(u) for u in idp.users()]
        except IdpError as e:
            raise Refusal(e.code) from None
        for row in found:
            if tid := by_owner.get(row["id"]):
                row["org"], row["tenant"], row["owner"] = tid, tid, True
                continue
            record = by_handle.get(row["ou"] or "")
            row["org"], row["tenant"] = (record["org_id"], record["tenant"]) if record else (None, None)
        return {"configured": True, "users": [u for u in found if tenant is None or u["tenant"] == tenant]}
