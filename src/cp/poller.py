# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Pulls every gateway's usage and health on an interval, so billing never depends on a gateway being up."""

import logging
import threading
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException

from cp import messages
from cp.catalog import ADAPTER1_LIMITS
from cp.gateway import Gateway, GatewayError
from cp.store import Store

LOOKBACK_DAYS = 3  # re-read recent days: a replica's count for a day only ever grows
Adopt = Callable[[str, list[dict]], None]
Agents = Callable[[dict[str, list[dict]]], None]  # hears the registered agents of every gateway that answered


def abilities(manifest: dict) -> dict:
    """What a gateway's manifest says it can do, as the control plane keeps it in its health record."""
    limits = manifest.get("limits")
    return {"adapter": manifest.get("adapter", 1),
            "limits": sorted(limits) if isinstance(limits, dict | list) else list(ADAPTER1_LIMITS),
            "plan_keys": manifest.get("plan_keys"), "module_jobs": bool(manifest.get("module_jobs")),
            "tenants": bool(manifest.get("tenants")), "agents": bool(manifest.get("agents")),
            **{k: bool(manifest.get(k)) for k in ("people", "org_billing", "agents_registered", "intelligence")},
            "features": sorted(manifest.get("features") or []),
            "intelligence_features": list(manifest.get("intelligence_features") or []),
            "max_orgs": manifest.get("max_orgs"),
            "counters": list(manifest.get("counters") or [])}


def poll_once(
    store: Store,
    gateway: Callable[[str], Gateway],
    only: list[str] | None = None,
    after: Callable[[], None] | None = None,
    adopt: Adopt | None = None,
    agents: Agents | None = None,
) -> None:
    reports: dict[str, list[dict]] = {}
    since = (datetime.now(UTC) - timedelta(days=LOOKBACK_DAYS)).strftime("%Y-%m-%d")
    for gid in only or list(store.data["gateways"]):
        now = datetime.now(UTC).isoformat(timespec="seconds")
        who = messages.who(store.data["gateways"][gid].get("name") or gid)
        try:
            g = gateway(gid)
            manifest = g.call("GET", "/manifest")
            if not manifest["connected"] and (join := store.data["gateways"][gid].get("connect")):
                g.call("POST", "/connect", join)  # a gateway this deployment registered joins on its own
                manifest = g.call("GET", "/manifest")
            health = {"up": True, "connected": manifest["connected"], "version": manifest["version"], "at": now,
                      **abilities(manifest)}
            if manifest["connected"]:
                for row in g.call("GET", "/usage", query={"since": since})["usage"]:
                    store.data["usage"][f"{gid}|{row['org']}|{row['day']}"] = {"gateway": gid, **row}
                if adopt and manifest.get("tenants"):
                    try:  # a failed adoption never costs the usage already read
                        adopt(gid, g.call("GET", "/tenants")["tenants"])
                    except (GatewayError, KeyError, TypeError, ValueError) as e:
                        health["adopt_error"] = messages.failure(e, "gateway_tenants_unreadable", who=who)["error"]
                if agents and manifest.get("agents_registered"):
                    try:  # nor does a failed agent listing
                        reports[gid] = list(g.call("GET", "/agents").get("registered") or [])
                    except (GatewayError, AttributeError, TypeError, ValueError) as e:
                        health["agents_error"] = messages.failure(e, "gateway_agents_unreadable", who=who)["error"]
        except (GatewayError, HTTPException, KeyError, ValueError) as e:
            health = {"up": False, "connected": False, **messages.failure(e, "gateway_unreadable", who=who), "at": now}
        store.data["health"][gid] = health
    if agents:
        try:  # the identity provider never stops a poll
            agents(reports)
        except Exception:
            logging.getLogger("cp").exception("agent identity sync failed")
    store.save()
    if after:
        after()


def start(
    store: Store, gateway: Callable[[str], Gateway], every: int, after: Callable[[], None] | None = None,
    adopt: Adopt | None = None, agents: Agents | None = None,
) -> threading.Event:
    stop = threading.Event()

    def loop() -> None:
        while True:
            try:
                poll_once(store, gateway, after=after, adopt=adopt, agents=agents)
            except Exception:
                logging.getLogger("cp").exception("usage poll failed")
            if stop.wait(every):
                return

    threading.Thread(target=loop, daemon=True, name="usage-poller").start()
    return stop
