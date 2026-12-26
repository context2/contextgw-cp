# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Intelligence across the gateways: each one's provider, switches and policies, the plans' switches and token use."""
from datetime import UTC, datetime, timedelta

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel

from cp import messages
from cp.catalog import INTELLIGENCE_FEATURES
from cp.core import Core
from cp.gateway import GatewayError
from cp.messages import Refusal


class FeatureSwitches(BaseModel):
    features: dict[str, bool]


class PolicyChange(BaseModel):
    policies: dict[str, dict]


def mount(app: FastAPI, core: Core) -> None:
    """Add the intelligence routes to the app."""
    store, plans, key_of = core.store, core.plans, core.key_of

    def intelligence_of(gid: str) -> dict:
        """A gateway's intelligence as it reports it; one before adapter 3 or one that fails says so."""
        if not core.abilities(gid).get("intelligence"):
            return {"available": False, "error": None}
        try:
            return {"available": True, "error": None, **core.gateway(gid).call("GET", "/intelligence")}
        except (GatewayError, HTTPException) as e:
            return {"available": False, **messages.failure(e, "gateway_error")}

    @app.get("/api/intelligence")
    def intelligence(gateway: str | None = None, days: int = Query(30, ge=1, le=90)):
        """Provider, switches and policies per gateway, the plans' and organizations' switches, and token use."""
        shown = [g for g in store.data["gateways"] if gateway in (None, g)]
        states = {g: intelligence_of(g) for g in shown}
        since = (datetime.now(UTC) - timedelta(days=days - 1)).strftime("%Y-%m-%d")
        usage = []
        for row in store.data["usage"].values():
            record = store.data["orgs"].get(key_of(row["gateway"], row["org"]))
            if row["gateway"] not in shown or row["day"] < since or record is None or record.get("hidden"):
                continue
            counts = row["counts"]
            price = ((states[row["gateway"]].get("settings") or {}).get("price_per_million") or 0)
            tokens = counts.get("intelligence_tokens", 0)
            usage.append({"org_key": key_of(row["gateway"], row["org"]), "org_name": record["name"],
                          "tenant": record["tenant"], "plan_id": record["plan_id"], "day": row["day"],
                          "intelligence_calls": counts.get("intelligence_calls", 0), "intelligence_tokens": tokens,
                          "context_tokens": counts.get("context_tokens", 0),
                          "cost_usd": round(tokens * price / 1_000_000, 6)})
        overrides = [{"key": key_of(r["gateway"], r["org_id"]), "name": r["name"], "tenant": r["tenant"],
                      "plan_id": r["plan_id"], "features": r["features"]}
                     for r in core.orgs_where() if r.get("features")]
        return {
            "gateways": states,
            "labels": INTELLIGENCE_FEATURES,
            "plans": {pid: {"name": p["name"], "intelligence": bool(p["features"].get("intelligence")),
                            "intelligence_features": p["features"].get("intelligence_features") or {}}
                      for pid, p in sorted(plans.items(), key=lambda kv: kv[1].get("order", 9))},
            "overrides": overrides,
            "usage": sorted(usage, key=lambda u: (u["day"], u["org_key"]), reverse=True),
        }

    def intelligent(gid: str):
        if gid not in store.data["gateways"]:
            raise Refusal("gateway_unknown", gateway=gid)
        if not core.abilities(gid).get("intelligence"):
            raise Refusal("intelligence_unsupported", who=messages.who(store.data["gateways"][gid].get("name") or gid))
        return core.gateway(gid)

    @app.put("/api/intelligence/{gateway_id}/features")
    def intelligence_features(gateway_id: str, body: FeatureSwitches):
        out = intelligent(gateway_id).call("PUT", "/intelligence/features", body.model_dump())
        core.audit("intelligence.features", gateway_id, ", ".join(f"{k} {'on' if v else 'off'}"
                                                                  for k, v in sorted(body.features.items())))
        return out

    @app.put("/api/intelligence/{gateway_id}/policies")
    def intelligence_policies(gateway_id: str, body: PolicyChange):
        out = intelligent(gateway_id).call("PUT", "/intelligence/policies", body.model_dump())
        core.audit("intelligence.policies", gateway_id, ", ".join(sorted(body.policies)))
        return out
