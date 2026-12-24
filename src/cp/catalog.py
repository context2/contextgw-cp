# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What the control plane offers: plans, the models an organization may use and the plugins a gateway may carry."""

PLANS = {
    "free": {"name": "Basic", "price": 0, "searches_per_1k_cents": 0,
             "limits": {"spaces": 1, "tokens": 3, "documents": 200, "requests_per_minute": 30,
                        "searches_per_day": 200, "context_tokens_per_day": 50000, "intelligence_calls_per_day": 0},
             "features": {"intelligence": False, "memory": True, "connectors": ["files"]},
             "models": {"embedder": "Xenova/bge-small-en-v1.5", "reranker": "Xenova/ms-marco-MiniLM-L-6-v2"},
             "enabled": True, "public": True, "order": 0, "currency": "usd", "description": "Try it on your own.",
             "highlights": ["1 space", "200 documents", "200 searches a day"]},
    "basic": {"name": "Standard", "price": 49, "searches_per_1k_cents": 0,
              "limits": {"spaces": 3, "tokens": 10, "documents": 2000, "requests_per_minute": 60,
                         "searches_per_day": 2000, "context_tokens_per_day": 500000, "intelligence_calls_per_day": 0},
              "features": {"intelligence": False, "memory": True, "connectors": ["files"]},
              "models": {"embedder": "Xenova/bge-small-en-v1.5", "reranker": "Xenova/ms-marco-MiniLM-L-6-v2"},
              "enabled": True, "public": True, "order": 1, "currency": "usd", "description": "For small teams.",
              "highlights": ["3 spaces", "2,000 documents", "2,000 searches a day"]},
    "pro": {"name": "Ultimate", "price": 399, "searches_per_1k_cents": 20,
            "limits": {"spaces": 50, "tokens": 200, "documents": 100000, "requests_per_minute": 600,
                       "searches_per_day": 100000, "context_tokens_per_day": 20000000,
                       "intelligence_calls_per_day": 5000},
            "features": {"intelligence": True, "memory": True, "connectors": "*"},
            "models": {"embedder": "Xenova/bge-base-en-v1.5", "reranker": "Xenova/ms-marco-MiniLM-L-12-v2"},
            "enabled": True, "public": True, "order": 2, "currency": "usd", "description": "For teams in production.",
            "highlights": ["50 spaces", "100,000 searches a day", "Intelligence"]},
}
# Default names before 0.6: a stored plan still named so gets the new default once, at start
OLD_NAMES = {"free": "Free", "basic": "Basic", "pro": "Pro"}
# Plan fields added in 0.5: a stored plan gains them at start
FIELDS = ("enabled", "public", "order", "description", "highlights", "currency")

LIMITS = ("spaces", "tokens", "documents", "requests_per_minute", "searches_per_day", "context_tokens_per_day",
          "intelligence_calls_per_day")
ADAPTER1_LIMITS = LIMITS  # what a gateway knows when its manifest lists no limits
MAX_ORGS = 3  # organizations a tenant may have unless its gateway says otherwise; a tenant setting, not a plan limit
# What a customer reads for each limit, on the pages and in the mails
LIMIT_NAMES = {"spaces": "Spaces", "tokens": "Access tokens", "documents": "Documents",
               "searches_per_day": "Searches a day", "requests_per_minute": "Requests a minute",
               "context_tokens_per_day": "Context tokens a day",
               "intelligence_calls_per_day": "Intelligence calls a day"}
DEFAULT_PLAN = "free"  # the plan a sign-up or an adopted tenant starts on

MODELS = {
    "embedder": ["Xenova/bge-small-en-v1.5", "Xenova/bge-base-en-v1.5", "Xenova/bge-large-en-v1.5"],
    "reranker": ["Xenova/ms-marco-MiniLM-L-6-v2", "Xenova/ms-marco-MiniLM-L-12-v2", "BAAI/bge-reranker-base"],
}

# The intelligence features a plan or an organization can switch, with the label the console shows
INTELLIGENCE_FEATURES = {
    "context_discovery": "Context discovery", "document_classification": "Document classification",
    "retrieval_scoring": "Retrieval scoring", "agent_routing": "Agent routing", "source_routing": "Source routing",
    "query_rewrite": "Query rewrite", "rerank": "Rerank", "query_intent": "Query intent",
    "memory_curation": "Memory curation", "personalization": "Personalization",
}


def limit_changes(old: dict, new: dict) -> list[dict]:
    """The limits a move from one plan to another changes, as the plan-changed mail lists them."""
    names = {k: LIMIT_NAMES.get(k, k.replace("_", " ").capitalize()) for k in {*old["limits"], *new["limits"]}}
    return [{"name": names[k], "old": f"{old['limits'].get(k, 0):,}", "now": f"{new['limits'].get(k, 0):,}"}
            for k in new["limits"] if old["limits"].get(k) != new["limits"][k]]
