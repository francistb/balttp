import struct
from pathlib import Path
from typing import List, NamedTuple

ASSETS = Path(__file__).resolve().parents[1] / "data" / "zelda3_assets.dat"
CHEST_ASSET = 8  # index of kDungeonRoomChests in zelda3's asset table


class Chest(NamedTuple):
    index: int
    room: int
    big: bool
    item: int


def load_chests(path: Path = ASSETS) -> List[Chest]:
    d = path.read_bytes()
    n, extra = struct.unpack_from("<II", d, 80)
    sizes = struct.unpack_from("<%dI" % n, d, 88)
    off = 88 + n * 4 + extra
    for i, size in enumerate(sizes):
        off = (off + 3) & ~3
        if i == CHEST_ASSET:
            raw = d[off:off + size]
            break
        off += size
    out = []
    for k in range(0, len(raw), 3):
        room = struct.unpack_from("<H", raw, k)[0]
        out.append(Chest(k // 3, room & 0x7FFF, bool(room & 0x8000), raw[k + 2]))
    return out
