import hashlib
from typing import Optional

# Accepted as proof of ownership. Only the US ROM can feed asset extraction;
# the JA 1.0 ROM is the one randomizer players usually already have.
ACCEPTED_SHA1 = {
    "6D4F10A8B10E10DBE624CB23CF03B88BB8252973": "US",
    "E7E852F0159CE612E3911164878A9B08B3CB9060": "JA 1.0",
}
MAX_ROM_BYTES = 8 * 1024 * 1024


def normalize(rom: bytes) -> bytes:
    # Same SMC-header handling as zelda3's assets/util.py
    if len(rom) & 0xFFFFF == 0x200:
        return rom[0x200:]
    return rom


def identify(rom: bytes) -> Optional[str]:
    return ACCEPTED_SHA1.get(hashlib.sha1(normalize(rom)).hexdigest().upper())
