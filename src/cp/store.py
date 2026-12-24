# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Everything the control plane knows: one document, kept in PostgreSQL when CP_DSN is set, else in a JSON file."""
import json
import threading
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

COLLECTIONS = ("gateways", "tenants", "orgs", "plugins", "usage", "health", "invoices", "plugin_jobs", "subscriptions",
               "stripe", "stripe_events", "checkouts", "billing_invoices", "agent_ids", "agent_sync")
AUDIT_KEPT = 5000


class Store:
    def __init__(self, path: Path):
        self.path, self.lock = path, threading.RLock()
        self.watch: Callable[[dict], Callable[[], None]] | None = None  # hears each save: what changed, for live pages
        self.data: dict = {name: {} for name in COLLECTIONS} | {"audit": [], "mail": [], "mail_sent": {}}
        self.data |= self._read()

    def _read(self) -> dict:
        return json.loads(self.path.read_text()) if self.path.exists() else {}

    def _write(self, text: str) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(text)
        tmp.replace(self.path)

    def save(self) -> None:
        with self.lock:
            self._write(json.dumps(self.data))
            tell = self.watch(self.data) if self.watch else None
        if tell:
            tell()  # after the lock, so a slow listener never holds the store

    def audit(self, action: str, subject: str, detail: str = "", actor: str = "system") -> None:
        with self.lock:
            self.data["audit"].insert(0, {"at": datetime.now(UTC).isoformat(timespec="seconds"), "actor": actor,
                                          "action": action, "subject": subject, "detail": detail})
            del self.data["audit"][AUDIT_KEPT:]
        self.save()


class PgStore(Store):
    """The document in one PostgreSQL row, so the control plane survives a restart of its host."""

    def __init__(self, dsn: str):
        import psycopg
        self.dsn, self.connect = dsn, psycopg.connect
        with self.connect(dsn) as conn:
            # before 0.2.1 the table and its columns were lower case: keep the row under the upper case names
            lower = conn.execute("SELECT 1 FROM information_schema.tables WHERE table_name = 'cp_state'").fetchone()
            upper = conn.execute("SELECT 1 FROM information_schema.tables WHERE table_name = 'CP_STATE'").fetchone()
            if lower and not upper:
                conn.execute('ALTER TABLE cp_state RENAME TO "CP_STATE"')
                for name in ("id", "doc", "updated_at"):
                    conn.execute(f'ALTER TABLE "CP_STATE" RENAME COLUMN {name} TO "{name.upper()}"')
            conn.execute('CREATE TABLE IF NOT EXISTS "CP_STATE" ("ID" INT PRIMARY KEY, "DOC" JSONB NOT NULL, '
                         '"UPDATED_AT" TIMESTAMPTZ NOT NULL DEFAULT now())')
        super().__init__(Path("unused"))

    def _read(self) -> dict:
        with self.connect(self.dsn) as conn:
            row = conn.execute('SELECT "DOC" FROM "CP_STATE" WHERE "ID" = 1').fetchone()
        return row[0] if row else {}

    def _write(self, text: str) -> None:
        with self.connect(self.dsn) as conn:
            conn.execute('INSERT INTO "CP_STATE" ("ID", "DOC") VALUES (1, %s::jsonb) ON CONFLICT ("ID") '
                         'DO UPDATE SET "DOC" = EXCLUDED."DOC", "UPDATED_AT" = now()', (text,))


def open_store(dsn: str | None, path: Path) -> Store:
    return PgStore(dsn) if dsn and dsn.startswith("postgres") else Store(path)
