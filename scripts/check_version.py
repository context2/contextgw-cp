# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Fail unless the tag, when given, is the version in pyproject.toml: python scripts/check_version.py [vX.Y.Z]."""
import sys
import tomllib
from pathlib import Path

version = tomllib.loads((Path(__file__).resolve().parent.parent / "pyproject.toml").read_text())["project"]["version"]
tag = sys.argv[1].removeprefix("v") if len(sys.argv) > 1 else version
print({"pyproject.toml": version, "tag": tag})
sys.exit(0 if tag == version else 1)
