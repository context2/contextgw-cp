# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""What the control plane offers: plans, the models an organization may use and the plugins a gateway may carry."""

PLANS = {
    "basic": {"name": "Basic", "price": 49, "searches_per_1k_cents": 0,
              "limits": {"spaces": 3, "tokens": 10, "documents": 2000, "requests_per_minute": 60,
                         "searches_per_day": 2000, "context_tokens_per_day": 500000, "intelligence_calls_per_day": 0},
              "features": {"intelligence": False, "memory": True, "connectors": ["files"]},
              "models": {"embedder": "Xenova/bge-small-en-v1.5", "reranker": "Xenova/ms-marco-MiniLM-L-6-v2"}},
    "pro": {"name": "Pro", "price": 399, "searches_per_1k_cents": 20,
            "limits": {"spaces": 50, "tokens": 200, "documents": 100000, "requests_per_minute": 600,
                       "searches_per_day": 100000, "context_tokens_per_day": 20000000,
                       "intelligence_calls_per_day": 5000},
            "features": {"intelligence": True, "memory": True, "connectors": "*"},
            "models": {"embedder": "Xenova/bge-base-en-v1.5", "reranker": "Xenova/ms-marco-MiniLM-L-12-v2"}},
}

LIMITS = ("spaces", "tokens", "documents", "requests_per_minute", "searches_per_day", "context_tokens_per_day",
          "intelligence_calls_per_day")

MODELS = {
    "embedder": ["Xenova/bge-small-en-v1.5", "Xenova/bge-base-en-v1.5", "Xenova/bge-large-en-v1.5"],
    "reranker": ["Xenova/ms-marco-MiniLM-L-6-v2", "Xenova/ms-marco-MiniLM-L-12-v2", "BAAI/bge-reranker-base"],
}

PLUGINS = {
    "connector-files": {"kind": "connector", "versions": ["1.4.0", "1.5.0"]},
    "connector-sharepoint": {"kind": "connector", "versions": ["0.9.0", "1.0.0"]},
    "connector-confluence": {"kind": "connector", "versions": ["1.1.0", "1.2.0"]},
    "guardrail-pii": {"kind": "guardrail", "versions": ["0.3.0", "0.4.0"]},
    "model-onnx": {"kind": "model", "versions": ["2.0.0", "2.1.0"]},
}
