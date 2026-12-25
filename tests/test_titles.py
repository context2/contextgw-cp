# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).parent.parent
TITLE = "<title>Context Gateway Control</title>"
WRONG = re.compile(r"Context Gateway ·|Context Gateway\.")  # the old title, and the name with a dot


def files(*places: str) -> list[Path]:
    found = []
    for place in places:
        path = ROOT / place
        found += [p for p in path.rglob("*") if p.is_file()] if path.is_dir() else [path] if path.exists() else []
    return [p for p in found if p.suffix in (".ts", ".tsx", ".html", ".md", ".js", ".json", ".txt", ".css")]


def test_the_console_page_is_named_context_gateway_control():
    assert TITLE in (ROOT / "console/index.html").read_text()


def test_the_built_console_is_named_context_gateway_control():
    built = ROOT / "src/cp/static/index.html"
    if not built.exists():
        pytest.skip("the console is not built here")
    assert TITLE in built.read_text()


def test_the_landing_pages_logo_and_readme_say_the_same_name():
    ui = (ROOT / "console/src/ui.tsx").read_text()
    assert "PRODUCT = 'Context Gateway Control'" in ui  # the tab title of the landing pages
    # the header brand is the product name, as in the gateway console, and is not a link
    assert "Context Gateway Control</span>" in (ROOT / "console/src/ui/Logo.tsx").read_text()
    shell = (ROOT / "console/src/ui/Shell.tsx").read_text()
    assert ">Context Gateway Control</Header.BrandTitle>" in shell and "cursor: 'default'" in shell
    assert "Context Gateway Control" in (ROOT / "README.md").read_text().splitlines()[3]


def test_no_file_uses_an_old_form_of_the_name():
    places = ("console/src", "src/cp/static", "README.md", "src/cp/mail_templates")
    hits = [str(p.relative_to(ROOT)) for p in files(*places)
            if WRONG.search(p.read_text(errors="ignore"))]
    assert hits == []
