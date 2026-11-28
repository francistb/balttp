import json
import random
import secrets
import string
import threading
import time
from typing import Any, Dict, List, Optional

from . import items
from .ap import generate as ap_generate
from .ap import options as ap_options
from .ap.tables import dungeon_of_location
from .db import DB
from .profiles import Profiles

MAX_PLAYERS = 8
# Seed generation is CPU heavy; on a small host, run one at a time and let the others wait their turn.
GENERATION = threading.Semaphore(1)
LOG_LIMIT = 200
DUNGEON_ORDER = ["Hyrule Castle", "Eastern Palace", "Desert Palace", "Agahnims Tower", "Swamp Palace",
                 "Palace of Darkness", "Misery Mire", "Skull Woods", "Ice Palace", "Tower of Hera",
                 "Thieves Town", "Turtle Rock", "Ganons Tower"]
OTHER_GROUP = "Overworld & caves"


class RoomError(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status, self.msg = status, msg


EVENT_LIMIT = 2000


def group_of(loc_name: str) -> str:
    d = dungeon_of_location(loc_name)
    return d if d in DUNGEON_ORDER else OTHER_GROUP


class Rooms:
    def __init__(self, db: DB, profiles: Profiles):
        self.db, self.profiles = db, profiles
        self._lock = threading.Lock()
        self.rooms: Dict[str, dict] = {r["code"]: json.loads(r["doc"]) for r in db.all("SELECT code, doc FROM rooms")}
        self.snaps: Dict[tuple, list] = {}
        self.alive: Dict[tuple, float] = {}  # last time a player's running game reported in
        self.last_death: Dict[tuple, float] = {}

    def save(self, room: dict):
        self.db.run("INSERT OR REPLACE INTO rooms (code, doc, updated) VALUES (?,?,?)",
                    (room["code"], json.dumps(room), time.time()))

    def get(self, code: str) -> dict:
        room = self.rooms.get(code.upper())
        if not room:
            raise RoomError(404, "No such room")
        return room

    def player_of(self, room: dict, profile: dict) -> dict:
        for p in room["players"].values():
            if p["profile_id"] == profile["id"]:
                return p
        raise RoomError(403, "You are not in this room")

    def is_host(self, room: dict, profile: dict) -> bool:
        return room["players"][str(room["host"])]["profile_id"] == profile["id"]

    # -- membership -----------------------------------------------------------------------------
    def create(self, profile: dict, sandbox: bool = False, dark: bool = False) -> dict:
        while True:
            code = "".join(random.choices(string.ascii_uppercase, k=5))
            if code not in self.rooms:
                break
        room = {"code": code, "status": "lobby", "host": None, "players": {}, "seed": None, "log": [],
                "created": time.time(), "view_token": secrets.token_urlsafe(12), "sandbox": sandbox, "sandbox_dark": sandbox and dark}
        self.rooms[code] = room
        player = self._add_player(room, profile)
        room["host"] = player["id"]
        self.save(room)
        return room

    def join(self, code: str, profile: dict) -> dict:
        room = self.get(code)
        try:
            self.player_of(room, profile)
            return room
        except RoomError:
            pass
        if room["status"] != "lobby":
            raise RoomError(409, "Game already started")
        if len(room["players"]) >= MAX_PLAYERS:
            raise RoomError(409, "Room is full")
        self._add_player(room, profile)
        self.save(room)
        return room

    def _add_player(self, room: dict, profile: dict) -> dict:
        pid = max([int(k) for k in room["players"]] + [0]) + 1
        saved = json.loads(profile["prefs"]).get("lobby_options")
        player = {"id": pid, "name": profile["name"], "profile_id": profile["id"], "checks": [], "inbox": [],
                  "options": saved or ap_options.defaults()}
        room["players"][str(pid)] = player
        self.db.run("INSERT OR REPLACE INTO members (profile_id, code, pid) VALUES (?,?,?)", (profile["id"], room["code"], pid))
        return player

    def add_player(self, code: str, host: dict, target: Optional[dict]) -> dict:
        """The host puts someone in the room without them being online; they start from their saved options."""
        room = self.get(code)
        if not self.is_host(room, host):
            raise RoomError(403, "Only the host can add players")
        if room["status"] != "lobby":
            raise RoomError(409, "Game already started")
        if not target:
            raise RoomError(404, "No such player")
        if any(p["profile_id"] == target["id"] for p in room["players"].values()):
            raise RoomError(409, "Already in this room")
        if len(room["players"]) >= MAX_PLAYERS:
            raise RoomError(409, "Room is full")
        self._add_player(room, target)
        self._log(room, "%s added %s" % (room["players"][str(room["host"])]["name"], target["name"]))
        self.save(room)
        return room

    def remove_player(self, code: str, host: dict, pid: int) -> dict:
        room = self.get(code)
        if not self.is_host(room, host):
            raise RoomError(403, "Only the host can remove players")
        if room["status"] != "lobby":
            raise RoomError(409, "Game already started")
        player = room["players"].get(str(pid))
        if not player:
            raise RoomError(404, "No such player")
        if pid == room["host"]:
            raise RoomError(400, "The host cannot be removed")
        del room["players"][str(pid)]
        self.db.run("DELETE FROM members WHERE profile_id=? AND code=?", (player["profile_id"], room["code"]))
        self.save(room)
        return room

    def set_options(self, code: str, profile: dict, raw: dict, pid: Optional[int] = None) -> dict:
        room = self.get(code)
        player = self.player_of(room, profile)
        if pid is not None and pid != player["id"]:
            if not self.is_host(room, profile):
                raise RoomError(403, "Only the host can change another player's options")
            player = room["players"].get(str(pid))
            if not player:
                raise RoomError(404, "No such player")
        if room["status"] != "lobby":
            raise RoomError(409, "Game already started")
        try:
            player["options"] = ap_options.clean(raw)
        except ap_options.OptionError as e:
            raise RoomError(400, str(e))
        self.save(room)
        return player["options"]

    PLAYING_WINDOW = 20
    DEATH_COOLDOWN = 5

    def record_death(self, room: dict, pid: int):
        """A player with Death Link on died: returns (name, ids of the other players to kill), or None when it does not
        count (not started, Death Link off for them, or a repeat within a few seconds)."""
        player = room["players"].get(str(pid))
        if not player or room["status"] != "started" or player["options"].get("death_link") != "on":
            return None
        now = time.time()
        if now - self.last_death.get((room["code"], pid), 0) < self.DEATH_COOLDOWN:
            return None
        self.last_death[(room["code"], pid)] = now
        targets = [int(k) for k, p in room["players"].items()
                   if int(k) != pid and p["options"].get("death_link") == "on"
                   and now - self.alive.get((room["code"], int(k)), 0) <= self.PLAYING_WINDOW]
        self._log(room, "%s died%s" % (player["name"], " (Death Link)" if targets else ""))
        self.save(room)
        return player["name"], targets

    def playing(self, room: dict) -> List[str]:
        """Names of the players whose game is running right now (the browser reports in every few seconds)."""
        now = time.time()
        return [p["name"] for pid, p in room["players"].items()
                if now - self.alive.get((room["code"], int(pid)), 0) <= self.PLAYING_WINDOW]

    def games_for(self, profile: dict) -> List[dict]:
        out = []
        for m in self.db.all("SELECT code, pid FROM members WHERE profile_id=?", (profile["id"],)):
            room = self.rooms.get(m["code"])
            if not room:
                continue
            me = room["players"].get(str(m["pid"]))
            total = len(room["seed"]["locs"][str(m["pid"])]) if room["seed"] else 0
            out.append({
                "code": room["code"], "status": room["status"],
                "host": room["players"][str(room["host"])]["name"], "is_host": self.is_host(room, profile),
                "players": [p["name"] for p in room["players"].values()],
                "playing": self.playing(room) if room["status"] == "started" else [],
                "checks": len(me["checks"]) if me else 0, "total": total,
                "progress": {k: v for k, v in self.progress(room).items() if k != "players"},
                "last": room["log"][-1]["t"] if room["log"] else room["created"],
            })
        return sorted(out, key=lambda g: -g["last"])

    # -- game flow ------------------------------------------------------------------------------
    def start(self, code: str, profile: dict) -> dict:
        """Blocking: runs Archipelago generation. Call from a worker thread."""
        room = self.get(code)
        if not self.is_host(room, profile):
            raise RoomError(403, "Only the host can start")
        with self._lock:
            if room["status"] != "lobby":
                raise RoomError(409, "Already started")
            room["status"] = "generating"
        try:
            pids = sorted(int(k) for k in room["players"])
            with GENERATION:
                seed = ap_generate.generate(pids, [room["players"][str(p)]["options"] for p in pids])
        except ap_generate.GenerationError as e:
            room["status"] = "lobby"
            raise RoomError(422, str(e))
        except Exception:
            room["status"] = "lobby"
            raise
        room["seed"] = seed
        for pid, start_items in seed["start"].items():
            inbox = room["players"][pid]["inbox"]
            for it in start_items:
                inbox.append({"index": len(inbox), "item": it["item"], "name": it["name"], "from": "Start", "loc": -1})
        room["status"] = "started"
        room["started_at"] = time.time()
        room["events"] = []
        self._log(room, "Game started (seed %d)" % seed["value"])
        self.save(room)
        return room

    def record_check(self, room: dict, pid: int, loc: int):
        """Returns (recipient_player, inbox_entry) if the item belongs to someone else, else None."""
        player = room["players"][str(pid)]
        if loc in player["checks"] or room["status"] != "started":
            return None
        entry = room["seed"]["locs"][str(pid)].get(str(loc))
        if entry is None:
            return None
        player["checks"].append(loc)
        owner = room["players"][str(entry["owner"])]
        events = room.setdefault("events", [])
        events.append({"t": time.time(), "pid": pid, "loc": entry["loc"], "item": entry["name"], "owner": owner["id"]})
        del events[:-EVENT_LIMIT]
        text = "%s found %s" % (player["name"], entry["name"])
        delivered = None
        if owner["id"] != pid:
            text += " for %s" % owner["name"]
            delivered = {"index": len(owner["inbox"]), "item": entry["item"], "name": entry["name"],
                         "from": player["name"], "loc": loc}
            owner["inbox"].append(delivered)
        self._log(room, "%s (%s)" % (text, entry["loc"]))
        self.save(room)
        return owner, delivered

    def record_goal(self, room: dict, pid: int) -> bool:
        player = room["players"][str(pid)]
        if player.get("goal") or room["status"] != "started":
            return False
        player["goal"] = True
        self._log(room, "%s beat the game!" % player["name"])
        self.save(room)
        return True

    def progress(self, room: dict) -> dict:
        """Mandatory steps: the seed's playthrough locations plus each player's goal. Opening a chest the game does
        not depend on counts towards the chest total but not here."""
        if not room.get("seed"):
            return {"done": 0, "total": 0, "players": {}}
        needed: Dict[str, set] = {pid: set() for pid in room["players"]}
        for sphere in room["seed"].get("spoiler", {}).get("playthrough", []):
            for e in sphere["entries"]:
                needed.setdefault(str(e["player"]), set()).add(e["loc"])
        out = {}
        for pid, p in room["players"].items():
            checked = set(p["checks"])
            names = room["seed"]["locs"].get(pid, {})
            done = sum(1 for idx in checked if names.get(str(idx), {}).get("loc") in needed.get(pid, ()))
            out[pid] = {"done": done + (1 if p.get("goal") else 0), "total": len(needed.get(pid, ())) + 1}
        return {"done": sum(v["done"] for v in out.values()), "total": sum(v["total"] for v in out.values()), "players": out}

    def _log(self, room: dict, text: str):
        room["log"].append({"t": time.time(), "text": text})
        del room["log"][:-LOG_LIMIT]

    # -- views ----------------------------------------------------------------------------------
    def public(self, room: dict, online: set) -> dict:
        total = max((len(v) for v in room["seed"]["locs"].values()), default=0) if room["seed"] else 0
        players = []
        for p in room["players"].values():
            players.append({
                "id": p["id"], "name": p["name"], "checks": len(p["checks"]), "goal": bool(p.get("goal")), "online": p["id"] in online,
                "options": p["options"] if room["status"] == "lobby" else None,
                "received": [{"item": e.get("name") or items.name(e["item"]), "from": e["from"]} for e in p["inbox"]],
            })
        return {"code": room["code"], "status": room["status"], "host": room["host"], "total_locations": total,
                "progress": self.progress(room), "sandbox": bool(room.get("sandbox")), "sandbox_dark": bool(room.get("sandbox_dark")), "players": players, "log": room["log"][-50:]}

    def tracker(self, room: dict) -> dict:
        """Chests grouped by dungeon, per player. Contents are only shown once a chest has been opened."""
        if not room["seed"]:
            return {"players": {}}
        names = {int(k): p["name"] for k, p in room["players"].items()}
        out = {}
        for pid, locs in room["seed"]["locs"].items():
            checked = set(room["players"][pid]["checks"])
            groups: Dict[str, List[dict]] = {}
            for idx, e in locs.items():
                row = {"name": e["loc"], "checked": int(idx) in checked}
                if row["checked"]:
                    row["item"] = e["name"]
                    if e["owner"] != int(pid):
                        row["for"] = names[e["owner"]]
                groups.setdefault(group_of(e["loc"]), []).append(row)
            ordered = [g for g in DUNGEON_ORDER if g in groups] + ([OTHER_GROUP] if OTHER_GROUP in groups else [])
            hints = {}
            if room["players"][pid]["options"].get("shuffle_medallions") == "on":
                mm, tr = room["seed"].get("medallions", {}).get(pid, ["ether", "quake"])
                hints = {"Misery Mire": "needs " + mm.title(), "Turtle Rock": "needs " + tr.title()}
            out[pid] = [{"name": g, "total": len(groups[g]), "checked": sum(r["checked"] for r in groups[g]),
                         "locs": sorted(groups[g], key=lambda r: r["name"]), **({"hint": hints[g]} if g in hints else {})}
                        for g in ordered]
        return {"players": out}

    def stats(self, room: dict) -> dict:
        """Timeline of a game: checks over time, per-dungeon pace, and who sent what to whom."""
        names = {int(k): p["name"] for k, p in room["players"].items()}
        events = room.get("events", [])
        start = room.get("started_at") or (events[0]["t"] if events else room["created"])
        end = events[-1]["t"] if events else start
        totals: Dict[int, Dict[str, int]] = {}
        for pid, locs in (room["seed"]["locs"] if room["seed"] else {}).items():
            for e in locs.values():
                totals.setdefault(int(pid), {}).setdefault(group_of(e["loc"]), 0)
                totals[int(pid)][group_of(e["loc"])] += 1
        players = []
        for pid, name in names.items():
            mine = [e for e in events if e["pid"] == pid]
            groups: Dict[str, dict] = {}
            for e in mine:
                g = groups.setdefault(group_of(e["loc"]), {"first": e["t"], "last": e["t"], "count": 0})
                g["last"] = e["t"]
                g["count"] += 1
            players.append({
                "id": pid, "name": name, "checks": len(mine), "total": sum(totals.get(pid, {}).values()),
                "series": [[round(e["t"] - start, 1), i + 1] for i, e in enumerate(mine)],
                "groups": [{"name": n, "first": round(g["first"] - start, 1), "last": round(g["last"] - start, 1),
                            "count": g["count"], "total": totals.get(pid, {}).get(n, 0)} for n, g in groups.items()],
                "sent": sum(1 for e in mine if e["owner"] != pid),
                "received": sum(1 for e in events if e["owner"] == pid and e["pid"] != pid),
            })
        flow: Dict[str, int] = {}
        for e in events:
            if e["owner"] != e["pid"]:
                key = "%d>%d" % (e["pid"], e["owner"])
                flow[key] = flow.get(key, 0) + 1
        return {
            "code": room["code"], "status": room["status"], "started": start, "duration": round(end - start, 1),
            "players": players,
            "flow": [{"from": int(k.split(">")[0]), "to": int(k.split(">")[1]), "count": n} for k, n in flow.items()],
            "found": [{"t": round(e["t"] - start, 1), "player": names[e["pid"]], "loc": e["loc"], "item": e["item"],
                       "for": names[e["owner"]]} for e in events][-300:],
        }

    # -- admin ----------------------------------------------------------------------------------
    def list_all(self) -> List[dict]:
        out = []
        for room in sorted(self.rooms.values(), key=lambda r: -r["created"]):
            host = room["players"].get(str(room["host"]))
            out.append({"code": room["code"], "status": room["status"], "created": room["created"],
                        "host": host["name"] if host else "?", "sandbox": bool(room.get("sandbox")),
                        "players": [p["name"] for p in room["players"].values()],
                        "checks": sum(len(p["checks"]) for p in room["players"].values())})
        return out

    # -- save backups ---------------------------------------------------------------------------
    SAVE_BYTES = 8192

    def get_save(self, code: str, profile: dict) -> Optional[dict]:
        room = self.get(code)
        player = self.player_of(room, profile)
        return self.db.one("SELECT rev, data, updated FROM saves WHERE code=? AND pid=?", (room["code"], player["id"]))

    def put_save(self, code: str, profile: dict, data: bytes, base: int, force: bool) -> dict:
        """Stores the game's save file. `base` is the revision the client last saw; a different one means another device
        saved in between (409) unless the client chose to overwrite it."""
        room = self.get(code)
        player = self.player_of(room, profile)
        if room["status"] != "started":
            raise RoomError(409, "The game has not started")
        if len(data) != self.SAVE_BYTES:
            raise RoomError(400, "Not a save file")
        with self._lock:
            cur = self.db.one("SELECT rev FROM saves WHERE code=? AND pid=?", (room["code"], player["id"]))
            rev = cur["rev"] if cur else 0
            if cur and base != rev and not force:
                raise RoomError(409, "Another device saved newer progress (revision %d)" % rev)
            now = time.time()
            self.db.run("INSERT OR REPLACE INTO saves (code, pid, rev, data, updated) VALUES (?,?,?,?,?)",
                        (room["code"], player["id"], rev + 1, data, now))
        return {"rev": rev + 1, "updated": now}

    def detach_profile(self, profile_id: int):
        """A removed account keeps its place in finished games by name, but nobody can claim its id later."""
        for room in self.rooms.values():
            changed = False
            for p in room["players"].values():
                if p["profile_id"] == profile_id:
                    p["profile_id"] = -1
                    changed = True
            if changed:
                self.save(room)

    def delete(self, code: str):
        room = self.get(code)
        with self._lock:
            self.rooms.pop(room["code"], None)
        self.db.run("DELETE FROM rooms WHERE code=?", (room["code"],))
        self.db.run("DELETE FROM members WHERE code=?", (room["code"],))
        self.db.run("DELETE FROM saves WHERE code=?", (room["code"],))
        self.snaps = {k: v for k, v in self.snaps.items() if k[0] != room["code"]}

    def spoiler(self, room: dict, profile: dict) -> dict:
        if not self.is_host(room, profile):
            raise RoomError(403, "Only the host can read the spoiler")
        if not room["seed"]:
            raise RoomError(409, "No seed yet")
        names = {int(k): p["name"] for k, p in room["players"].items()}
        players = []
        for pid, locs in room["seed"]["locs"].items():
            rows = [{"loc": e["loc"], "item": e["name"], "for": names[e["owner"]]} for e in locs.values()]
            players.append({"id": int(pid), "name": names[int(pid)], "locations": sorted(rows, key=lambda r: r["loc"]),
                            "options": room["players"][pid]["options"],
                            "start": [s["name"] for s in room["seed"]["start"].get(pid, [])]})
        spheres = [{"sphere": s["sphere"], "entries": [{"player": names[e["player"]], "loc": e["loc"], "item": e["item"],
                                                        "for": names[e["owner"]]} for e in s["entries"]]}
                   for s in room["seed"]["spoiler"]["playthrough"]]
        return {"code": room["code"], "seed": room["seed"]["value"], "players": players, "playthrough": spheres}
