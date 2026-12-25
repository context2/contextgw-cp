# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Gives each agent a gateway holds live tokens for an identity provider identity, and removes it once they are gone."""
import logging
from collections.abc import Callable
from datetime import UTC, datetime

from cp.idp import IdentityProvider, IdpError
from cp.store import Store

MARK = "managed_by=contextgw"  # every agent this service makes has a description that starts so; no other is touched
WRITES = 20  # the most creates and deletes in one poll; the rest wait for the next poll
MESSAGES = {
    "pending": "Gateway agents sync on the next poll",
    "synced": "Gateway agents are kept in the directory",
    "read-only": "Read only: the directory refused agent changes",
    "error": "Directory unreachable, agents sync on the next poll",
}
log = logging.getLogger("cp")


def key(gateway: str, org: str | None, subject: str) -> str:
    """The stable name of a gateway's agent, unique across gateways and organizations."""
    return f"{gateway}:{org or ''}:{subject}"


def status(store: Store) -> dict:
    """What the last sync did, as GET /api/agents reports it."""
    held = store.data.get("agent_sync") or {}
    state = held.get("state", "pending")
    return {"sync": state, "write": held.get("write"), "message": MESSAGES[state]}


class AgentSync:
    """Called once per poll with the registered agents of every gateway that answered."""

    def __init__(self, store: Store, idp: IdentityProvider, tenant_of: Callable[[str, str], str | None],
                 agent_type: str = "default", ou: str | None = None, project: str | None = None):
        self.store, self.idp, self.tenant_of = store, idp, tenant_of
        self.agent_type, self.ou, self.project = agent_type, ou, project

    def __call__(self, reports: dict[str, list[dict]]) -> None:
        ids = self.store.data.setdefault("agent_ids", {})
        live = [(gid, row) for gid, rows in reports.items() for row in rows
                if isinstance(row, dict) and row.get("subject") and (row.get("tokens_active") or 0) > 0]
        wanted = {key(gid, row.get("org"), str(row["subject"])): (gid, row) for gid, row in live}
        gone = [k for k, e in ids.items() if k not in wanted and (
            e.get("gateway") in reports or e.get("gateway") not in self.store.data["gateways"])]
        new = [k for k in wanted if k not in ids]
        budget = WRITES
        try:
            for k in gone:
                if budget <= 0:
                    break
                budget -= self.remove(k)
            for k in new:
                if budget <= 0:
                    break
                self.create(k, *wanted[k])
                budget -= 1
        except IdpError as e:
            self.mark("read-only" if e.denied else "error", write=False if e.denied else None, detail=e.detail)
            return
        self.mark("synced", write=True)

    def mark(self, state: str, write: bool | None, detail: str = "") -> None:
        held = self.store.data.setdefault("agent_sync", {})
        if held.get("state") != state:  # said once when it changes, never on every poll
            (log.info if state == "synced" else log.warning)("agent identities: %s %s", state, detail)
        if write is None:
            write = held.get("write")
        held.update(state=state, write=write, at=datetime.now(UTC).isoformat(timespec="seconds"))

    def create(self, k: str, gid: str, row: dict) -> None:
        org, subject = row.get("org"), str(row["subject"])
        tenant = self.tenant_of(gid, org or "")
        about = f"{MARK} gateway={gid} org={org or ''} tenant={tenant or ''} owner={row.get('owner') or ''}"
        body = {"type": self.agent_type, "attributes": {"name": k}, "description": about}
        if self.ou:
            body["ouId"] = self.ou
        if self.project:
            body["projectId"] = self.project
        try:
            made = self.idp.write("POST", "/agents", body)  # no inbound auth: the identity gets no credential
        except IdpError as e:
            if e.upstream != 409:
                raise
            made = self.ours(k)  # made before and its id lost: take it back only when it carries our mark
            if made is None:
                log.warning("agent identities: %s is taken by an agent this service did not make", k)
        self.store.data["agent_ids"][k] = {"id": (made or {}).get("id"), "gateway": gid, "org": org,
                                           "subject": subject, "tenant": tenant,
                                           "at": datetime.now(UTC).isoformat(timespec="seconds")}
        if made:
            self.store.audit("agent.identity.create", k, f"identity {made.get('id', '')}")

    def ours(self, k: str) -> dict | None:
        if '"' in k:
            return None
        found = self.idp.get("/agents", {"filter": f'name eq "{k}"', "includeAll": "true", "limit": 5})
        return next((a for a in found.get("agents") or [] if str(a.get("description") or "").startswith(MARK)), None)

    def remove(self, k: str) -> int:
        """Deletes the identity made for k; the number of writes it took."""
        entry = self.store.data["agent_ids"][k]
        if not entry.get("id"):
            del self.store.data["agent_ids"][k]
            return 0
        try:
            found = self.idp.get(f"/agents/{entry['id']}")
        except IdpError as e:
            if e.upstream != 404:
                raise
            found = None
        if found is not None and not str(found.get("description") or "").startswith(MARK):
            log.warning("agent identities: %s no longer carries our mark and is left alone", entry["id"])
            found = None
        if found is not None:
            try:
                self.idp.write("DELETE", f"/agents/{entry['id']}")
            except IdpError as e:
                if e.upstream != 404:
                    raise
            self.store.audit("agent.identity.delete", k, f"identity {entry['id']}")
        del self.store.data["agent_ids"][k]
        return 1 if found is not None else 0
