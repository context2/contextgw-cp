# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The console's empty states and tables follow the copy rules: short titles, one short sentence, one action."""
import re
from pathlib import Path

ROOT = Path(__file__).parent.parent / "console/src"
SOURCES = sorted(p for p in ROOT.rglob("*.tsx"))
BLOCK = re.compile(r"<EmptyBlock\b(?P<body>[^>]*?(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}[^>]*?)*)/?>", re.DOTALL)
EMPTY = re.compile(r"empty=\{\{(?P<body>.*?)\}\}(?=\s*(?:>|\w+=))", re.DOTALL)
TEXT = re.compile(r"""(?P<key>title|description)(?:=|:\s*)(?P<q>["'])(?P<text>.*?)(?P=q)""", re.DOTALL)


def literals() -> list[tuple[str, str, dict, bool, bool]]:
    """Each empty state: where, its body, its title and description, whether it has an action, whether it is excused."""
    found = []
    for path in SOURCES:
        text = path.read_text()
        for pattern in (BLOCK, EMPTY):
            for m in pattern.finditer(text):
                body = m.group("body")
                if pattern is BLOCK and "{...props.empty}" in body:
                    continue
                line = text.count("\n", 0, m.start()) + 1
                around = "\n".join(text.splitlines()[max(0, line - 2):line + 1])
                fields = {t.group("key"): t.group("text") for t in TEXT.finditer(body)}
                found.append((f"{path.relative_to(ROOT)}:{line}", body, fields, "action" in body, "copy-ok:" in around))
    return found


def test_the_checker_finds_the_empty_states():
    assert len(literals()) >= 10


def test_every_empty_state_follows_the_copy_rule():
    wrong = []
    for where, body, fields, action, excused in literals():
        title, description = fields.get("title"), fields.get("description")
        if excused:
            continue
        if title is None or not 2 <= len(title.split()) <= 3 or title.endswith("."):
            wrong.append(f"{where}: title {title!r} is 2 or 3 words, without a period")
        if description is None or "description={" in body.replace(" ", "") and "description=" not in body:
            wrong.append(f"{where}: a description is a string literal")
        elif len(description.split()) > 6 or not description.endswith(".") or description[:-1].count(". "):
            wrong.append(f"{where}: description {description!r} is one sentence of at most 6 words")
        if not action:
            wrong.append(f"{where}: one action")
    assert wrong == []


def test_the_tenant_table_has_at_most_four_columns():
    text = (ROOT / "pages/Tenant.tsx").read_text()
    columns = text[text.index("const columns"):text.index("];", text.index("const columns"))]
    assert len(re.findall(r"\{ key: '", columns)) <= 4


def test_no_ui_string_says_workspace():
    hits = [f"{p.relative_to(ROOT)}" for p in SOURCES
            if re.search(r"""(["'`>])[^"'`<]*\bworkspaces?\b""", p.read_text(), re.IGNORECASE)]
    assert hits == []
