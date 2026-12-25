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


PORTAL = sorted((ROOT / "portal").rglob("*.tsx"))
BACKEND = [ROOT.parent.parent / "src/cp" / name for name in ("portal.py", "billing.py")]
MAIL = ROOT.parent.parent / "emails/index.html"
DESCRIPTION = re.compile(r"""\b(?:description|info)(?:=|:\s*)(?P<q>["'])(?P<text>.*?)(?P=q)""")
JSX_TEXT = re.compile(r"(?<![=-])>(?P<text>[^<>{}=;()]*[A-Za-z][^<>{}=;()]*)<")
SHOWN = re.compile(r"""(?P<q>["'`])(?P<text>[A-Z][^"'`\n]*)(?P=q)""")
DETAIL = re.compile(r"""HTTPException\(\d+, f?"(?P<text>[^"]+)"|^(?:NOT_FOUND|OWNER_ONLY) = "(?P<const>[^"]+)\"""",
                    re.MULTILINE)
JARGON = re.compile(
    r"\b(tenants?|principals?|scopes?|entitlements?|prorat\w*|idempoten\w*|webhooks?|org keys?|adapters?|gateways?"
    r"|values\.yaml|embedders?|rerankers?|models?|providers?|modules?|librar(?:y|ies)|thunderid|jev"
    r"|subscription objects?)\b",
    re.IGNORECASE,
)


def portal_strings() -> list[tuple[str, str]]:
    """Every sentence a customer reads on the portal pages: JSX text and quoted text that starts with a capital."""
    found = []
    for path in PORTAL:
        text = path.read_text()
        found += [(f"{path.relative_to(ROOT)}:{text.count(chr(10), 0, m.start()) + 1}", m.group("text"))
                  for pattern in (JSX_TEXT, SHOWN) for m in pattern.finditer(text)]
    return found


def test_the_checker_finds_the_portal_strings():
    assert len(portal_strings()) >= 40


def test_portal_descriptions_are_at_most_eight_words():
    long = [(f"{p.relative_to(ROOT)}", m.group("text")) for p in PORTAL for m in DESCRIPTION.finditer(p.read_text())
            if len(m.group("text").split()) > 8]
    assert long == []


def test_portal_strings_carry_no_jargon():
    assert [(where, text) for where, text in portal_strings() if JARGON.search(text)] == []


def test_customer_errors_carry_no_jargon():
    found = [(p.name, m.group("text") or m.group("const")) for p in BACKEND for m in DETAIL.finditer(p.read_text())]
    assert len(found) >= 15
    operator = ("Stripe refused", "no priced usage", "is already on an invoice")
    assert [(n, t) for n, t in found if JARGON.search(t) and not t.startswith(operator)] == []


def test_customer_mails_carry_no_jargon():
    text = MAIL.read_text()
    messages = text[text.index("const TEMPLATES"):text.index("/* ---------- The page")]
    words = re.findall(r"""(?:subject|preheader|name): '([^']*)'|P\.\w+\((?:"([^"]*)"|'([^']*)')""", messages)
    shown = [next(w for w in group if w) for group in words if any(group)]
    assert len(shown) >= 30
    assert [s for s in shown if JARGON.search(s.replace("Context Gateway", ""))] == []


def test_pickers_offer_organizations_never_tenants():
    shown = {p.relative_to(ROOT).as_posix(): p.read_text() for p in SOURCES}
    assert "label: 'A tenant'" not in shown["pages/Models.tsx"]  # a rollout names organizations, a plan or a gateway
    assert "data={orgOptions(" in shown["pages/Intelligence.tsx"] and "org: orgOptions(" in shown["pages/Models.tsx"]
    tenant_choices = re.compile(r"o\.tenant\)\)\]\.map\(\(value\) => \(\{ value, label: value \}\)\)")
    assert [name for name, text in shown.items() if tenant_choices.search(text)] == []


def test_the_tenants_list_keeps_only_the_columns_needed_to_scan():
    text = (ROOT / "pages/Tenants.tsx").read_text()
    columns = text[text.index("const columns"):text.index("];", text.index("const columns"))]
    assert re.findall(r"\{ key: '(\w+)'", columns) == ["name", "owner", "orgs", "status"]


def test_times_are_stamps_never_relative():
    shown = {p.relative_to(ROOT).as_posix(): p.read_text() for p in SOURCES}
    assert [n for n, t in shown.items() if re.search(r"TimeAgo|relativeTime|RelativeTimeFormat", t)] == []
    assert "export function Stamp(" in shown["ui.tsx"] and "stamp(iso, 'local')" in shown["ui.tsx"]


def test_every_status_label_reads_in_capitals():
    css = (ROOT / "styles/components.css").read_text()
    assert re.search(r"\.status, \.badge-status \{[^}]*text-transform: uppercase", css)
    status = (ROOT / "ui/status.tsx").read_text()
    # the badge carries the class; the style sheet sets the case
    assert "upper" not in status and 'className="status"' in status


def test_no_middle_dot_separators():
    """The middle dot is not a separator in this product: lines use commas or separate elements."""
    root = Path(__file__).resolve().parent.parent
    found = []
    for base in ("console/src", "emails", "src/cp/mail_templates"):
        for path in (root / base).rglob("*"):
            if path.suffix in (".tsx", ".ts", ".html", ".json", ".css") and path.is_file():
                text = path.read_text(encoding="utf-8", errors="ignore")
                if "·" in text or "&middot;" in text:
                    found.append(str(path.relative_to(root)))
    assert not found, f"middle dot found in: {found}"


def test_no_progress_bars_only_figures():
    files = sorted(ROOT.rglob("*.tsx")) + sorted(ROOT.rglob("*.css"))
    bar = re.compile(r"\bLinearProgress\b|\bProgress\b|\.meter\b|progress-bar|className=\"meter")
    assert [p.relative_to(ROOT).as_posix() for p in files
            if bar.search(p.read_text().replace("CircularProgress", ""))] == []
    assert "export function Amount(" in (ROOT / "ui/Stat.tsx").read_text()  # a count against its limit reads as text


def test_the_console_is_built_on_one_component_library():
    """The old component library is gone: no source imports it and the package file does not list it."""
    assert [p.relative_to(ROOT).as_posix() for p in SOURCES + sorted(ROOT.rglob("*.ts"))
            if "@mantine" in p.read_text()] == []
    assert "@mantine" not in (ROOT.parent / "package.json").read_text()


def test_detail_pages_show_details_lists_not_figure_tiles():
    detail = ["pages/Tenant.tsx", "pages/Organization.tsx", "portal/pages/Organization.tsx"]
    assert [name for name in detail if "<Summary" in (ROOT / name).read_text()] == []
