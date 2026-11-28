"""Per-player options exposed in the lobby. Only options the zelda3 engine can honour are offered:
anything that changes how the game itself behaves (entrances, enemies, goal, start mode) is fixed."""
from typing import Any, Dict, List

SCHEMA: Dict[str, dict] = {
    # "easy" is left out: it swaps filler for useful items, leaving too little filler for the
    # locations we exclude (those can only hold filler), so Archipelago cannot fill the seed.
    "mode": {"label": "Game mode (open: Zelda is already rescued, start at Link's house or the Sanctuary)", "choices": ["standard", "open"], "default": "standard"},
    "item_pool": {"label": "Item pool", "choices": ["normal", "hard", "expert"], "default": "normal"},
    "glitches_required": {"label": "Logic", "choices": ["none", "minor_glitches"], "default": "none"},
    "dark_room_logic": {"label": "Dark room logic", "choices": ["lamp", "torches", "none"], "default": "lamp"},
    "crystals_gt": {"label": "Crystals needed to open Ganon's Tower", "choices": ["0", "1", "2", "3", "4", "5", "6", "7"], "default": "7"},
    "shuffle_medallions": {"label": "Shuffle the medallions that open Misery Mire and Turtle Rock (the tracker shows which)", "choices": ["off", "on"], "default": "off"},
    "uncle_sword": {"label": "Link's Uncle", "choices": ["always a sword", "any weapon"], "default": "always a sword"},
    "shuffle_ground": {"label": "Shuffle the tablets, the flute spot and the torch and cage keys", "choices": ["on", "off"], "default": "on"},
    "shuffle_hearts": {"label": "Shuffle heart pieces (17 of 24; the rest are in chests)", "choices": ["on", "off"], "default": "on"},
    "shuffle_bosses": {"label": "Shuffle boss heart containers", "choices": ["on", "off"], "default": "on"},
    "shuffle_npcs": {"label": "Shuffle NPC gifts (smith, library, Sahasrahla, ...)", "choices": ["on", "off"], "default": "on"},
    # Not an Archipelago option: it never reaches the generator, the server relays the deaths between the players.
    "death_link": {"label": "Death Link (when one player with it on dies, so do the others with it on)", "choices": ["off", "on"], "default": "off"},
}
LIST_OPTIONS = {"local_items": "Keep these items in my world", "non_local_items": "Send these items to other worlds"}
START_INVENTORY = "start_inventory"
MAX_LIST = 20


class OptionError(ValueError):
    pass


def defaults() -> Dict[str, Any]:
    return {k: v["default"] for k, v in SCHEMA.items()}


def clean(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Validates user supplied options, dropping anything unknown. Item names are checked by Archipelago."""
    out: Dict[str, Any] = defaults()
    for key, spec in SCHEMA.items():
        if key in raw:
            if raw[key] not in spec["choices"]:
                raise OptionError("Invalid value for %s" % spec["label"])
            out[key] = raw[key]
    for key in LIST_OPTIONS:
        names = _names(raw.get(key, []))
        if names:
            out[key] = names
    inv = raw.get(START_INVENTORY) or {}
    if not isinstance(inv, dict) or len(inv) > MAX_LIST:
        raise OptionError("Invalid start inventory")
    cleaned = {}
    for name, count in inv.items():
        if not isinstance(name, str) or not isinstance(count, int) or not 1 <= count <= 10:
            raise OptionError("Invalid start inventory entry")
        cleaned[name.strip()[:64]] = count
    if cleaned:
        out[START_INVENTORY] = cleaned
    return out


def _names(v: Any) -> List[str]:
    if not isinstance(v, list) or len(v) > MAX_LIST or not all(isinstance(x, str) for x in v):
        raise OptionError("Invalid item list")
    return [x.strip()[:64] for x in v if x.strip()]


def to_ap(options: Dict[str, Any], exclude: List[str]) -> Dict[str, Any]:
    """Archipelago game-section options for one player, on top of the fixed zelda3-compatible profile."""
    section: Dict[str, Any] = {
        "mode": options["mode"], "entrance_shuffle": "vanilla", "key_drop_shuffle": False, "shuffle_prizes": "off",
        "pot_shuffle": False, "enemy_shuffle": False, "boss_shuffle": "none", "shop_item_slots": 0,
        "goal": "ganon", "exclude_locations": exclude,
        # Vanilla is Ether for Misery Mire and Quake for Turtle Rock; shuffled, Archipelago picks (the engine opens the
        # entrances with whichever the seed asks for, see Rando_TryOpenEntrance in web/rando.c).
        "misery_mire_medallion": "random" if options["shuffle_medallions"] == "on" else "ether",
        "turtle_rock_medallion": "random" if options["shuffle_medallions"] == "on" else "quake",
        "item_pool": options["item_pool"], "glitches_required": options["glitches_required"],
        "dark_room_logic": options["dark_room_logic"],
        # The game enforces this one (web/rando.c). Ganon's own crystal count stays at Archipelago's default: the
        # engine has no such check, so that rule only makes the logic stricter than the game.
        "crystals_needed_for_gt": int(options["crystals_gt"]),
    }
    # The engine hands out generic keys/maps/compasses for the dungeon Link is standing in, so each must be
    # placed in its own dungeon. ("own_dungeons" in Archipelago means *any* dungeon of your world.)
    for key in ("small_key_shuffle", "big_key_shuffle", "compass_shuffle", "map_shuffle"):
        section[key] = "original_dungeon"
    for key in (*LIST_OPTIONS, START_INVENTORY):
        if key in options:
            section[key] = options[key]
    return section
