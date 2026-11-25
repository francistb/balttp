import secrets
import time

TTL = 15 * 60
MAX_OPEN = 200
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


class Pairing:
    """Short codes that let a TV (anything with a browser and no keyboard) get a room's view link."""

    def __init__(self):
        self._codes: dict[str, dict] = {}

    def _expire(self):
        now = time.time()
        for c in [c for c, v in self._codes.items() if v["exp"] < now]:
            del self._codes[c]

    def create(self) -> str:
        self._expire()
        if len(self._codes) >= MAX_OPEN:
            raise ValueError("Too many pairing requests, try again in a few minutes")
        code = "".join(secrets.choice(ALPHABET) for _ in range(6))
        self._codes[code] = {"exp": time.time() + TTL, "room": None}
        return code

    def claim(self, code: str, room: str, token: str) -> bool:
        self._expire()
        entry = self._codes.get(code.strip().upper().replace("-", "").replace(" ", ""))
        if not entry:
            return False
        entry["room"] = {"code": room, "view_token": token}
        return True

    def poll(self, code: str):
        self._expire()
        entry = self._codes.get(code.strip().upper())
        if not entry:
            return None
        if entry["room"]:
            del self._codes[code.strip().upper()]
            return {"status": "paired", **entry["room"]}
        return {"status": "waiting"}
