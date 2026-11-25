"""Builds server/app/ap/chest_map.json from a JA 1.0 ROM.

Archipelago addresses chests by position in the ROM's chest table (0xE96E + 3*i, item byte).
zelda3's extractor re-sorts that table by room, so its chest index differs. This maps one to the other.
Only the order of entries is written; no ROM data is kept.

Usage: python server/tools/build_chestmap.py /path/to/JA_1.0.sfc
"""
import hashlib
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "server"))
from app.chests import load_chests  # noqa: E402

JA_SHA1 = "E7E852F0159CE612E3911164878A9B08B3CB9060"
TABLE = 0xE96C
COUNT = 168


def main(path: str):
    rom = Path(path).read_bytes()
    if len(rom) & 0xFFFFF == 0x200:
        rom = rom[0x200:]
    if hashlib.sha1(rom).hexdigest().upper() != JA_SHA1:
        sys.exit("Not the JA 1.0 ROM")
    rows = []
    for i in range(COUNT):
        room = struct.unpack_from("<H", rom, TABLE + 3 * i)[0]
        rows.append((room & 0x7FFF, bool(room & 0x8000), rom[TABLE + 3 * i + 2]))
    order = sorted(range(COUNT), key=lambda i: rows[i][0])  # stable: keeps ROM order within a room
    rom_to_z3 = {rom_idx: z3_idx for z3_idx, rom_idx in enumerate(order)}
    chests = load_chests()
    for rom_idx, z3_idx in rom_to_z3.items():
        c = chests[z3_idx]
        assert (c.room, c.big, c.item) == rows[rom_idx], f"mismatch at rom index {rom_idx}"
    out = ROOT / "server" / "app" / "ap" / "chest_map.json"
    out.write_text(json.dumps({str(k): v for k, v in rom_to_z3.items()}))
    print(f"wrote {out} ({len(rom_to_z3)} entries, verified against zelda3 chest table)")


if __name__ == "__main__":
    main(sys.argv[1])
