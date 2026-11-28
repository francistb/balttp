import json
import random
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

from . import options as opt
from .tables import DUNGEON_ITEM, REDIRECTED_IDS, dungeon_of_location, item_id

SERVER_DIR = Path(__file__).resolve().parents[2]
CHEST_MAP: Dict[int, int] = {int(k): v for k, v in json.loads((Path(__file__).parent / "chest_map.json").read_text()).items()}
TIMEOUT_S = 180
FALLBACK_ITEM = 0x35  # 5 rupees


class GenerationError(Exception):
    pass


def run_worker(seed: int, player_options: List[Dict[str, Any]]) -> dict:
    spec = {"seed": seed, "players": [{"options": o} for o in player_options]}
    try:
        proc = subprocess.run([sys.executable, "-m", "app.ap.worker"], input=json.dumps(spec), text=True,
                              capture_output=True, cwd=SERVER_DIR, timeout=TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise GenerationError("Seed generation timed out")
    try:
        result = json.loads(proc.stdout)
    except ValueError:
        raise GenerationError("Seed generation failed: " + (proc.stderr.strip().splitlines() or ["no output"])[-1][:300])
    if not result.get("ok"):
        raise GenerationError(result.get("error", "Seed generation failed"))
    return result


def _translate(name: str, progression: bool) -> int:
    code = item_id(name)
    if code is not None:
        return code
    if progression:
        raise GenerationError("Cannot deliver progression item %r in this engine" % name)
    return FALLBACK_ITEM


def build_seed(pids: List[int], result: dict) -> dict:
    """Turns Archipelago's placements into per-player zelda3 chest overrides.

    AP player i (1-based) is our pids[i-1]. Returns {"value", "locs": {pid: {chest: entry}}, "start": {pid: [...]}}.
    """
    locs: Dict[str, Dict[str, dict]] = {}
    start: Dict[str, List[dict]] = {}
    medallions: Dict[str, List[str]] = {}
    for ap_pid, data in result["players"].items():
        pid = pids[int(ap_pid) - 1]
        mine: Dict[str, dict] = {}
        for name, entry in data["locations"].items():
            z3_idx = REDIRECTED_IDS.get(name)
            if z3_idx is None:
                z3_idx = CHEST_MAP.get((entry["addr"] - 0xE96E) // 3)
            if z3_idx is None:
                continue
            m = DUNGEON_ITEM.match(entry["item"])
            if m and m.group(2) != dungeon_of_location(name):
                raise GenerationError("Dungeon item %r landed outside its dungeon (%s)" % (entry["item"], name))
            mine[str(z3_idx)] = {
                "item": _translate(entry["item"], entry["progression"]), "name": entry["item"],
                "owner": pids[entry["owner"] - 1], "loc": name,
            }
        locs[str(pid)] = mine
        start[str(pid)] = [{"item": item_id(n), "name": n} for n in data["start"] if item_id(n) is not None]
        medallions[str(pid)] = [m.lower() for m in data.get("medallions", ["Ether", "Quake"])]
    spoiler = {"playthrough": [
        {"sphere": s["sphere"], "entries": [{"player": pids[e["player"] - 1], "loc": e["loc"], "item": e["item"],
                                            "owner": pids[e["owner"] - 1]} for e in s["entries"]]}
        for s in result.get("playthrough", [])]}
    return {"value": result["seed"], "locs": locs, "start": start, "medallions": medallions, "spoiler": spoiler}


def generate(pids: List[int], player_options: List[Dict[str, Any]]) -> dict:
    seed = random.SystemRandom().getrandbits(32)
    cleaned = [opt.clean(o) for o in player_options]
    return build_seed(pids, run_worker(seed, cleaned))
