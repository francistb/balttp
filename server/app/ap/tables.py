import re
from typing import Dict, Optional

# Pseudo ids >= 0x80 are resolved inside the game (web/rando.c) against the current save.
PROG_SWORD, PROG_SHIELD, PROG_MAIL, PROG_GLOVE, PROG_BOW = 0x80, 0x81, 0x82, 0x83, 0x84
MAGIC_HALF, MAGIC_QUARTER = 0x85, 0x86
BOMB_CAP_5, BOMB_CAP_10, BOMB_CAP_50 = 0x87, 0x88, 0x89
ARROW_CAP_5, ARROW_CAP_10, ARROW_CAP_70 = 0x8A, 0x8B, 0x8C
RUPOOR = 0x8D

ITEM_IDS: Dict[str, int] = {
    "Bow": 0x0B, "Silver Bow": 0x3B, "Silver Arrows": 0x3B, "Progressive Bow": PROG_BOW,
    "Progressive Bow (Alt)": PROG_BOW, "Book of Mudora": 0x1D, "Hammer": 0x09, "Hookshot": 0x0A,
    "Magic Mirror": 0x1A, "Flute": 0x14, "Pegasus Boots": 0x4B, "Power Glove": 0x1B, "Cape": 0x19,
    "Mushroom": 0x29, "Shovel": 0x13, "Lamp": 0x12, "Magic Powder": 0x0D, "Moon Pearl": 0x1F,
    "Cane of Somaria": 0x15, "Fire Rod": 0x07, "Flippers": 0x1E, "Ice Rod": 0x08, "Titans Mitts": 0x1C,
    "Bombos": 0x0F, "Ether": 0x10, "Quake": 0x11, "Bottle": 0x16, "Bottle (Red Potion)": 0x2B,
    "Bottle (Green Potion)": 0x2C, "Bottle (Blue Potion)": 0x2D, "Bottle (Fairy)": 0x3D,
    "Bottle (Bee)": 0x3C, "Bottle (Good Bee)": 0x48,
    "Master Sword": 0x01, "Tempered Sword": 0x02, "Fighter Sword": 0x49, "Golden Sword": 0x03,
    "Progressive Sword": PROG_SWORD, "Progressive Glove": PROG_GLOVE, "Progressive Mail": PROG_MAIL,
    "Progressive Shield": PROG_SHIELD,
    "Single Arrow": 0x43, "Arrows (10)": 0x44, "Single Bomb": 0x27, "Bombs (3)": 0x28, "Bombs (10)": 0x31,
    "Arrow Upgrade (+5)": ARROW_CAP_5, "Arrow Upgrade (+10)": ARROW_CAP_10, "Arrow Upgrade (70)": ARROW_CAP_70,
    "Bomb Upgrade (+5)": BOMB_CAP_5, "Bomb Upgrade (+10)": BOMB_CAP_10, "Bomb Upgrade (50)": BOMB_CAP_50,
    "Blue Mail": 0x22, "Red Mail": 0x23, "Blue Boomerang": 0x0C, "Red Boomerang": 0x2A,
    "Blue Shield": 0x04, "Red Shield": 0x05, "Mirror Shield": 0x06, "Bug Catching Net": 0x21,
    "Cane of Byrna": 0x18, "Boss Heart Container": 0x3E, "Sanctuary Heart Container": 0x3F,
    "Piece of Heart": 0x17, "Rupee (1)": 0x34, "Rupees (5)": 0x35, "Rupees (20)": 0x36,
    "Rupees (50)": 0x41, "Rupees (100)": 0x40, "Rupees (300)": 0x46,
    "Magic Upgrade (1/2)": MAGIC_HALF, "Magic Upgrade (1/4)": MAGIC_QUARTER,
    "Red Potion": 0x2E, "Green Potion": 0x2F, "Blue Potion": 0x30, "Bee": 0x0E, "Small Heart": 0x42,
    # Archipelago-only fillers, mapped to the closest thing vanilla can hand out.
    "Rupoor": RUPOOR, "Bee Trap": 0x0E, "Faerie": 0x42, "Good Bee": 0x48, "Magic Jar": 0x45,
    "Apple": 0x42, "Nothing": 0x34, "Red Clock": 0x35, "Blue Clock": 0x35, "Green Clock": 0x35,
}

DUNGEON_ITEM = re.compile(r"^(Small Key|Big Key|Compass|Map) \((.+)\)$")
DUNGEON_ITEM_IDS = {"Small Key": 0x24, "Big Key": 0x32, "Compass": 0x25, "Map": 0x33}


def item_id(name: str) -> Optional[int]:
    """zelda3 item id for an Archipelago item name, or None if the engine cannot hand it out."""
    if name in ITEM_IDS:
        return ITEM_IDS[name]
    m = DUNGEON_ITEM.match(name)
    return DUNGEON_ITEM_IDS[m.group(1)] if m else None


# Vanilla boss prizes, derived from zelda3's kDungeonCrystalPendantBit joined with the prize bits
# Archipelago writes. The game cannot move prizes, so the generator must not either.
VANILLA_PRIZES = {
    "Eastern Palace - Prize": "Green Pendant", "Desert Palace - Prize": "Blue Pendant",
    "Tower of Hera - Prize": "Red Pendant", "Palace of Darkness - Prize": "Crystal 1",
    "Swamp Palace - Prize": "Crystal 2", "Skull Woods - Prize": "Crystal 3",
    "Thieves' Town - Prize": "Crystal 4", "Ice Palace - Prize": "Crystal 5",
    "Misery Mire - Prize": "Crystal 6", "Turtle Rock - Prize": "Crystal 7",
}

CHEST_TABLE_BASE = 0xE96E
CHEST_COUNT = 168


def chest_rom_index(address) -> Optional[int]:
    """Index in the original ROM chest table for an Archipelago location address, if it is a chest."""
    if isinstance(address, int) and CHEST_TABLE_BASE <= address < CHEST_TABLE_BASE + 3 * CHEST_COUNT \
            and (address - CHEST_TABLE_BASE) % 3 == 0:
        return (address - CHEST_TABLE_BASE) // 3
    return None


# One-off gifts the engine can redirect. Ids start at 300, clear of the chest table (zelda3 chest indices); they
# match the Rando_ChestOpened(id, ...) calls placed in zelda3's sprite code.
NPC_IDS = {
    "Mushroom": 300, "Bottle Merchant": 301, "Sahasrahla": 302, "Blacksmith": 303, "Sick Kid": 304, "Hobo": 305,
    "Library": 306, "Old Man": 307, "Master Sword Pedestal": 308, "Stumpy": 309, "Catfish": 310,
    "Link's Uncle": 311, "King Zora": 312, "Potion Shop": 313, "Magic Bat": 314, "Purple Chest": 315,
    "Chest Game": 330, "Mini Moldorm Cave - Generous Guy": 334, "Hype Cave - Generous Guy": 335,
}

# Items lying around or dug up that the engine can redirect.
GROUND_IDS = {
    "Ether Tablet": 316, "Bombos Tablet": 317, "Flute Spot": 318,
    "Desert Palace - Torch": 331, "Tower of Hera - Basement Cage": 332, "Ganons Tower - Bob's Torch": 333,
}

# Boss heart containers (the room of the fight picks the id in web/rando.c).
BOSS_IDS = {
    "Eastern Palace - Boss": 320, "Desert Palace - Boss": 321, "Tower of Hera - Boss": 322,
    "Palace of Darkness - Boss": 323, "Swamp Palace - Boss": 324, "Skull Woods - Boss": 325,
    "Thieves' Town - Boss": 326, "Ice Palace - Boss": 327, "Misery Mire - Boss": 328, "Turtle Rock - Boss": 329,
}

# Heart piece sprites (the screen or cave room picks the id in web/rando.c). Cave 45 / Graveyard Cave share room 283;
# which heart is which is inferred, not yet confirmed in the game.
HEART_IDS = {
    "Maze Race": 340, "Desert Ledge": 341, "Lake Hylia Island": 342, "Spectacle Rock": 343, "Floating Island": 344,
    "Bumper Cave Ledge": 345, "Pyramid": 346, "Zora's Ledge": 347, "Sunken Treasure": 348,
    "Lost Woods Hideout": 349, "Lumberjack Tree": 350, "Spectacle Rock Cave": 351, "Checkerboard Cave": 352,
    "Peg Cave": 353, "Digging Game": 354, "Cave 45": 355, "Graveyard Cave": 356,
}

REDIRECTED_IDS = {**NPC_IDS, **BOSS_IDS, **HEART_IDS, **GROUND_IDS}


def redirected_names(options) -> set:
    """Non-chest locations the engine redirects for a player, according to their lobby options."""
    names = set()
    if options.get("shuffle_npcs", "on") == "on":
        names |= set(NPC_IDS)
    if options.get("shuffle_bosses", "on") == "on":
        names |= set(BOSS_IDS)
    if options.get("shuffle_hearts", "on") == "on":
        names |= set(HEART_IDS)
    if options.get("shuffle_ground", "on") == "on":
        names |= set(GROUND_IDS)
    return names


# Chests the game keeps vanilla. The Sanctuary's dungeon id in the engine is ambiguous, so a generic
# key/map/compass found there could land in the wrong dungeon.
UNSHUFFLED_CHESTS = {"Sanctuary"}

DUNGEON_OF_PREFIX = {"Sewers": "Hyrule Castle", "Hyrule Castle": "Hyrule Castle", "Castle Tower": "Agahnims Tower"}


def dungeon_of_location(name: str) -> str:
    prefix = name.split(" - ")[0]
    return DUNGEON_OF_PREFIX.get(prefix, prefix).replace("'", "")
