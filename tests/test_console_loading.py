# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Every page loads the same way: one shared loader, in the content area, never over data already shown."""
import re
from pathlib import Path

CONSOLE = Path(__file__).parent.parent / "console"
SOURCES = sorted((CONSOLE / "src").rglob("*.tsx"))
SPINNER_IN_CONTROL = {"pages/Plugins.tsx"}  # its spinners sit inside a button or a status badge


def hits(pattern: str, skip: set[str] = frozenset()) -> list[str]:
    found = []
    for path in SOURCES:
        name = str(path.relative_to(CONSOLE / "src"))
        if name not in skip:
            text = path.read_text()
            found += [f"{name}:{text.count(chr(10), 0, m.start()) + 1}" for m in re.finditer(pattern, text)]
    return found


def test_pages_use_the_shared_loader_not_their_own():
    assert hits(r"<Loader\b", SPINNER_IN_CONTROL) == []
    assert hits(r"<Skeleton\b", {"ui.tsx", "ui/Loading.tsx"}) == []


def test_a_page_loader_never_sits_in_a_corner_or_under_a_blank_header():
    assert hits(r"return <Loading compact />") == []
    assert hits(r"<Page title=\"\"><Loading") == []


def test_a_refresh_keeps_what_is_shown():
    assert hits(r"loading \|\| !\w+") == []


def test_the_first_load_shows_the_product_not_a_blank_shell():
    assert hits(r"fallback=\{null\}") == [] and hits(r"return null;\n  if \(session") == []
    root = (CONSOLE / "index.html").read_text()
    assert re.search(r'<div id="root">\s*<div class="boot"[\s\S]*Context Gateway Control', root)
