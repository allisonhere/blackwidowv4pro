#!/usr/bin/env python3
"""Idempotently add (or refresh, or with --remove drop) the Razer Lighting
entries in ~/.config/omarchy/extensions/omarchy-menu.jsonc.

The managed lines live between two marker comments so re-running install.sh
never duplicates them and never disturbs anything else in the file.
"""
from __future__ import annotations

import os
import sys

BEGIN = "  // >>> razer-keyboard-ui (managed by install.sh)"
END = "  // <<< razer-keyboard-ui"

BLOCK = [
    BEGIN,
    '  "razer": {"icon":"\U000f030c","label":"Razer Lighting"},',
    '  "razer.profile": {"icon":"","label":"Apply Profile…","action":"razer-lighting-menu","description":"Quick-apply a saved BlackWidow lighting profile"},',
    '  "razer.app": {"icon":"","label":"Open Full App","action":"razer-keyboard-ui"},',
    END,
]


def strip_existing(lines: list[str]) -> list[str]:
    out: list[str] = []
    skipping = False
    for line in lines:
        if line.rstrip() == BEGIN:
            skipping = True
            continue
        if skipping:
            if line.rstrip() == END:
                skipping = False
            continue
        out.append(line)
    return out


def main() -> int:
    remove = "--remove" in sys.argv[1:]
    path = os.path.expanduser(
        os.environ.get("OMARCHY_MENU_JSONC")
        or "~/.config/omarchy/extensions/omarchy-menu.jsonc"
    )

    if os.path.exists(path):
        with open(path, encoding="utf-8") as handle:
            lines = handle.read().splitlines()
    else:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        lines = ["{", "}"]

    lines = strip_existing(lines)

    if not remove:
        # Insert just before the final closing brace of the top-level object.
        close_idx = max(i for i, ln in enumerate(lines) if ln.strip() == "}")
        lines[close_idx:close_idx] = BLOCK

    with open(path, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")

    print(("removed from " if remove else "updated ") + path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
