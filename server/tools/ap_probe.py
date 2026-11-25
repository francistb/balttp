# Probe: run Archipelago ALttP generation headless with a zelda3-compatible profile.
# Run from the repo root with the Python 3.13 venv: .venv-ap/bin/python server/tools/ap_probe.py
import os, sys, collections
os.environ["SKIP_REQUIREMENTS_UPDATE"] = "1"
AP = os.path.abspath("vendor/archipelago"); sys.path.insert(0, AP); os.chdir(AP)
import logging; logging.disable(logging.CRITICAL)
from worlds.alttp.Regions import location_table, lookup_name_to_id
chest = {n for n, d in location_table.items() if isinstance(d[0], int) and 0xE96E <= d[0] < 0xE96E + 3 * 168}
others = sorted(n for n in location_table if n not in chest and n in lookup_name_to_id)
import yaml
players = "../../build/ap/players2"; os.makedirs(players, exist_ok=True)
for name in ("Ann", "Bob"):
    yaml.safe_dump({"name": name, "game": "A Link to the Past",
        "A Link to the Past": {"exclude_locations": others, "mode": "standard", "glitches_required": "none", "entrance_shuffle": "vanilla",
            "key_drop_shuffle": False, "shuffle_prizes": "off", "pot_shuffle": False, "enemy_shuffle": False,
            "boss_shuffle": "none", "shop_item_slots": 0, "goal": "ganon", "item_pool": "normal"}},
        open(f"{players}/{name}.yaml", "w"))
sys.argv = ["Generate.py", "--player_files_path", players, "--outputpath", "../../build/ap/out",
            "--skip_output", "--seed", "777", "--skip_prog_balancing"]
import Generate, Main
erargs, seed = Generate.main(); mw = Main.main(erargs, seed)
bad = collections.Counter(); ok = collections.Counter(); free = 0
for l in mw.get_locations():
    if not l.item: continue
    if l.address is None and l.item.code is None: continue  # event
    if l.game != "A Link to the Past": continue
    supported = l.name in chest
    (ok if supported else bad)[l.item.advancement] += 1
    if not supported and l.item.advancement and l.item.player == l.player and l.item.code is not None and l.address is not None:
        print("  progression in unsupported location:", l.player, l.name, "<-", l.item.name)
print("chest-mapped locations filled:", sum(ok.values()), "| unsupported locations with items:", sum(bad.values()), "| progression there:", bad[True])
print("beatable:", mw.can_beat_game())
