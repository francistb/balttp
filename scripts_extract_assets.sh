#!/usr/bin/env bash
# Usage: ./scripts_extract_assets.sh /path/to/zelda3.sfc
set -euo pipefail
ROM="${1:?path to US ROM}"
cd "$(dirname "$0")/vendor/zelda3"
cp "$ROM" zelda3.sfc

../../.venv/bin/python assets/restool.py --extract-from-rom
mkdir -p ../../server/data
mv zelda3_assets.dat ../../server/data/
rm -f zelda3.sfc
echo "wrote server/data/zelda3_assets.dat"
