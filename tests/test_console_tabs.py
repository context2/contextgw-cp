# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Long pages split into tabs kept in the URL, and the shell always fills the window."""
import re
from pathlib import Path

ROOT = Path(__file__).parent.parent / "console/src"
TABBED = [
    "portal/pages/Profile.tsx", "portal/pages/Organization.tsx", "pages/Gateways.tsx", "pages/Organization.tsx",
    "pages/Plans.tsx", "pages/Tenant.tsx", "pages/Billing.tsx", "pages/Usage.tsx",
]


def test_the_tab_state_lives_in_the_url():
    tabs = (ROOT / "ui/Tabs.tsx").read_text()
    assert "segments()" in tabs and "parts.push(encodeURIComponent(next))" in tabs
    assert "pushState" in tabs and "popstate" in tabs  # the back button steps through tabs
    assert 'role="tabpanel"' in tabs and "aria-labelledby" in tabs


def test_long_pages_use_the_shared_tabs():
    missing = [name for name in TABBED if "useTab(" not in (ROOT / name).read_text()]
    assert missing == []


def test_the_profile_tabs_cover_profile_security_and_danger():
    text = (ROOT / "portal/pages/Profile.tsx").read_text()
    for tab in ("id: 'profile'", "id: 'security'", "id: 'danger'"):
        assert tab in text
    assert "session.signOut" in text and "Delete account" in text


def test_a_page_with_three_sections_is_tabbed():
    pages = sorted((ROOT / "pages").glob("*.tsx")) + sorted((ROOT / "portal/pages").glob("*.tsx"))
    # Intelligence has its own path tabs; Mail has two views; Overview is the dashboard
    allowed = {"Intelligence.tsx", "Mail.tsx", "Overview.tsx"}
    stacked = [p.name for p in pages if len(re.findall(r"<Section\b", p.read_text())) >= 3
               and "useTab(" not in p.read_text() and p.name not in allowed]
    assert stacked == []


def test_the_shell_is_pinned_to_the_viewport_and_scrolls_inside():
    shell = (ROOT / "ui/Shell.tsx").read_text()
    assert "<AppShell" in shell and 'className="main"' in shell  # the app shell pins header and sidebar; .main scrolls
    css = (ROOT / "styles/shell.css").read_text()
    main = re.search(r"\.main \{([^}]*)\}", css).group(1)
    assert "overflow-y: auto" in main and "min-height: 0" in main
    assert re.search(r"\.main > \.page \{[^}]*padding-bottom", css)
    assert "overflow-x: clip" in (ROOT / "styles/base.css").read_text()  # the page never scrolls sideways


def test_a_failed_request_never_shows_a_status_text_or_parser_error():
    api = (ROOT / "api.ts").read_text()
    assert "reply.statusText" not in api
    assert "No connection" in (ROOT / "errors.ts").read_text() and "JSON.parse(text)" in api.split("try {", 2)[2]
