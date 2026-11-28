"""Runs Archipelago's ALttP generator headless. Executed as a subprocess (python -m app.ap.worker)
because Archipelago keeps process-global state and logs to stdout.

stdin : {"seed": int, "players": [{"options": {...}}, ...]}
stdout: {"ok": true, "seed": int, "players": {"1": {"locations": {name: {...}}, "start": [names]}}}
"""
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
AP = ROOT / "vendor" / "archipelago"


def main():
    spec = json.load(sys.stdin)
    real_stdout, sys.stdout = sys.stdout, sys.stderr
    os.environ["SKIP_REQUIREMENTS_UPDATE"] = "1"
    sys.path.insert(0, str(AP))
    sys.path.insert(0, str(ROOT / "server"))
    os.chdir(AP)
    import logging
    logging.disable(logging.CRITICAL)
    try:
        result = generate(spec)
    except Exception as e:  # noqa: BLE001 - surfaced to the caller verbatim
        result = {"ok": False, "error": _short(e)}
    real_stdout.write(json.dumps(result))


def _short(e: Exception) -> str:
    text = str(e).strip()
    lines = [ln for ln in text.splitlines() if ln.strip()]
    return (lines[-1] if lines else type(e).__name__)[:400]


def generate(spec: dict) -> dict:
    import yaml
    from app.ap import options as opt
    from app.ap.tables import UNSHUFFLED_CHESTS, redirected_names, VANILLA_PRIZES, chest_rom_index
    from worlds.alttp import ALTTPWorld
    from worlds.alttp.Regions import location_table, lookup_name_to_id

    def exclusions(redirected):
        return sorted(n for n, d in location_table.items()
                      if (chest_rom_index(d[0]) is None or n in UNSHUFFLED_CHESTS) and n in lookup_name_to_id
                      and n not in redirected)

    redirected = [redirected_names(opt.clean(p["options"])) for p in spec["players"]]

    original_pre_fill = ALTTPWorld.pre_fill

    def pre_fill(self):
        for loc_name, item_name in VANILLA_PRIZES.items():
            self.get_location(loc_name).place_locked_item(self.create_item(item_name))
        original_pre_fill(self)

    ALTTPWorld.pre_fill = pre_fill

    # In standard mode Archipelago puts a random starting weapon (sword, bow, bombs, a rod...) with Link's Uncle.
    # "always a sword" puts a Progressive Sword there instead.
    from worlds.alttp import ItemPool
    sword_uncle = {i: opt.clean(p["options"])["uncle_sword"] == "always a sword" for i, p in enumerate(spec["players"], start=1)}
    original_pool = ItemPool.get_pool_core

    def get_pool_core(multiworld, player):
        result = original_pool(multiworld, player)
        pool, placed = result[0], result[1]
        if sword_uncle.get(player) and "Link's Uncle" not in placed and "Progressive Sword" in pool:
            pool.remove("Progressive Sword")
            placed["Link's Uncle"] = "Progressive Sword"
        return result

    ItemPool.get_pool_core = get_pool_core

    tmp = Path(tempfile.mkdtemp(prefix="balttp-ap-"))
    players = tmp / "players"
    players.mkdir()
    for i, p in enumerate(spec["players"], start=1):
        doc = {"name": "P%02d" % i, "game": "A Link to the Past",
               "A Link to the Past": opt.to_ap(opt.clean(p["options"]), exclusions(redirected[i - 1]))}
        (players / ("P%02d.yaml" % i)).write_text(yaml.safe_dump(doc))

    sys.argv = ["Generate.py", "--player_files_path", str(players), "--outputpath", str(tmp / "out"),
                "--skip_output", "--seed", str(spec["seed"])]
    import Generate
    import Main
    erargs, seed = Generate.main()
    mw = Main.main(erargs, seed)
    if not mw.can_beat_game():
        raise RuntimeError("Generated seed is not beatable")

    out = {}
    for pid in mw.player_ids:
        locs = {}
        for loc in mw.get_locations(pid):
            is_redirected = loc.name in redirected[pid - 1]
            if loc.item is None or loc.name in UNSHUFFLED_CHESTS or (chest_rom_index(loc.address) is None and not is_redirected):
                continue
            locs[loc.name] = {"addr": loc.address, "item": loc.item.name, "owner": loc.item.player,
                              "progression": bool(loc.item.advancement)}
        out[str(pid)] = {"locations": locs, "start": [i.name for i in mw.precollected_items[pid]],
                         "medallions": list(mw.worlds[pid].required_medallions)}
    mw.spoiler.create_playthrough(create_paths=False)
    return {"ok": True, "seed": seed, "players": out, "playthrough": _playthrough(mw, out)}


def _playthrough(mw, shuffled) -> list:
    """Spheres of chest locations (and what they hold), skipping locations the game does not randomize."""
    import re
    ref = re.compile(r"^(.*) \(P(\d+)\)$")
    spheres = []
    for sphere, entries in sorted(mw.spoiler.playthrough.items(), key=lambda kv: int(kv[0])):
        if not isinstance(entries, dict):
            continue
        rows = []
        for loc, item in entries.items():
            lm, im = ref.match(loc), ref.match(item)
            if not lm or not im:
                continue
            player = int(lm.group(2))
            if lm.group(1) in shuffled.get(str(player), {}).get("locations", {}):
                rows.append({"player": player, "loc": lm.group(1), "item": im.group(1), "owner": int(im.group(2))})
        if rows:
            spheres.append({"sphere": int(sphere), "entries": rows})
    return spheres


if __name__ == "__main__":
    main()
