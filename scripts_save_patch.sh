#!/usr/bin/env bash
# Turns the edits in build/z3 (a patched copy of vendor/zelda3, see scripts_build_web.sh) back into web/zelda3-rando.patch.
set -euo pipefail
cd "$(dirname "$0")"
[ -d build/z3-orig ] && [ -d build/z3 ] || { echo "Run ./scripts_build_web.sh first." >&2; exit 1; }
(cd build && diff -ruN z3-orig z3 || true) > web/zelda3-rando.patch
echo "wrote web/zelda3-rando.patch ($(grep -c '^+++ ' web/zelda3-rando.patch) files)"
