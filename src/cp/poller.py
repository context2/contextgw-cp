# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Pulls every gateway's usage and health on an interval, so billing never depends on a gateway being up."""

import logging
import threading
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from cp.gateway import Gateway, GatewayError
from cp.store import Store

LOOKBACK_DAYS = 3  # re-read recent days: a replica's count for a day only ever grows


def poll_once(
    store: Store,
    gateway: Callable[[str], Gateway],
    only: list[str] | None = None,
    after: Callable[[], None] | None = None,
) -> None:
    since = (datetime.now(UTC) - timedelta(days=LOOKBACK_DAYS)).strftime("%Y-%m-%d")
    for gid in only or list(store.data["gateways"]):
        now = datetime.now(UTC).isoformat(timespec="seconds")
        try:
            g = gateway(gid)
            manifest = g.call("GET", "/manifest")
            if not manifest["connected"] and (join := store.data["gateways"][gid].get("connect")):
                g.call("POST", "/connect", join)  # a gateway this deployment registered joins on its own
                manifest = g.call("GET", "/manifest")
            health = {"up": True, "connected": manifest["connected"], "version": manifest["version"], "at": now}
            if manifest["connected"]:
                for row in g.call("GET", "/usage", query={"since": since})["usage"]:
                    store.data["usage"][f"{gid}|{row['org']}|{row['day']}"] = {"gateway": gid, **row}
        except (GatewayError, ValueError) as e:
            health = {"up": False, "connected": False, "error": str(e), "at": now}
        store.data["health"][gid] = health
    store.save()
    if after:
        after()


def start(
    store: Store, gateway: Callable[[str], Gateway], every: int, after: Callable[[], None] | None = None
) -> threading.Event:
    stop = threading.Event()

    def loop() -> None:
        while True:
            try:
                poll_once(store, gateway, after=after)
            except Exception:
                logging.getLogger("cp").exception("usage poll failed")
            if stop.wait(every):
                return

    threading.Thread(target=loop, daemon=True, name="usage-poller").start()
    return stop
