# Best-effort names for zelda3 item ids (derived from the game's own give-item table).
NAMES = {
    0x00: "Fighter's Sword", 0x01: "Master Sword", 0x02: "Tempered Sword", 0x03: "Golden Sword",
    0x04: "Fighter's Shield", 0x05: "Fire Shield", 0x06: "Mirror Shield", 0x07: "Fire Rod",
    0x08: "Ice Rod", 0x09: "Hammer", 0x0A: "Hookshot", 0x0B: "Bow", 0x0C: "Boomerang",
    0x0D: "Magic Powder", 0x0E: "Bee", 0x0F: "Bombos", 0x10: "Ether", 0x11: "Quake",
    0x12: "Lamp", 0x13: "Shovel", 0x14: "Flute", 0x15: "Cane of Somaria", 0x16: "Bottle",
    0x17: "Piece of Heart", 0x18: "Cane of Byrna", 0x19: "Magic Cape", 0x1A: "Magic Mirror",
    0x1B: "Power Glove", 0x1C: "Titan's Mitt", 0x1D: "Book of Mudora", 0x1E: "Flippers",
    0x1F: "Moon Pearl", 0x21: "Bug Net", 0x22: "Blue Mail", 0x23: "Red Mail",
    0x24: "Small Key", 0x25: "Compass", 0x26: "Heart Container", 0x27: "Bomb",
    0x28: "3 Bombs", 0x29: "Mushroom", 0x2A: "Red Boomerang", 0x31: "10 Bombs",
    0x32: "Big Key", 0x33: "Map", 0x34: "1 Rupee", 0x35: "5 Rupees", 0x36: "20 Rupees",
    0x40: "100 Rupees", 0x41: "50 Rupees", 0x44: "10 Arrows", 0x46: "300 Rupees",
}

# Per-dungeon items stay where they are: their counters are tied to the dungeon you are in.
DUNGEON_ITEMS = {0x24, 0x25, 0x32, 0x33}


def name(item: int) -> str:
    return NAMES.get(item, "Item 0x%02X" % item)
