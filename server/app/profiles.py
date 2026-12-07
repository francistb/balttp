import hashlib
import json
import re
import secrets
import time
from typing import Any, Dict, List, Optional

from .ap import options as ap_options
from .db import DB

INVITE_TTL_S = 7 * 24 * 3600
MAX_OPEN_INVITES = 5
NAME_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9 _.'-]{1,23}")
SNES_BUTTONS = ["up", "down", "left", "right", "select", "start", "a", "b", "x", "y", "l", "r"]
FEATURES = ["item_switch_lr", "wide_hud", "turn_while_dashing", "break_pots_with_sword"]
ASPECTS = ["16:9", "16:10", "18:9", "4:3"]
BEEPS = ["normal", "half", "quarter", "off"]
MENU_SPEEDS = ["normal", "double", "instant"]


class ProfileError(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(msg)
        self.status, self.msg = status, msg


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def clean_prefs(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Keeps only known preference keys with sane values."""
    out: Dict[str, Any] = {}
    if isinstance(raw.get("muted"), bool):
        out["muted"] = raw["muted"]
    if isinstance(raw.get("lobby_options"), dict):
        try:
            out["lobby_options"] = ap_options.clean(raw["lobby_options"])
        except ap_options.OptionError:
            pass
    km = raw.get("keymap")
    if isinstance(km, dict):
        out["keymap"] = {k: v[:16] for k, v in km.items() if k in SNES_BUTTONS and isinstance(v, str) and v}
    pad = raw.get("pad")
    if isinstance(pad, dict):
        out["pad"] = {k: v for k, v in pad.items() if k in SNES_BUTTONS and isinstance(v, int) and 0 <= v < 32}
    feats = raw.get("features")
    if isinstance(feats, dict):
        out["features"] = {k: bool(v) for k, v in feats.items() if k in FEATURES}
    if raw.get("aspect") in ASPECTS:
        out["aspect"] = raw["aspect"]
    if raw.get("beep") in BEEPS:
        out["beep"] = raw["beep"]
    if raw.get("menu_speed") in MENU_SPEEDS:
        out["menu_speed"] = raw["menu_speed"]
    video = raw.get("video")
    if isinstance(video, dict):
        out["video"] = {k: bool(v) for k, v in video.items() if k in ("share", "show")}
    return out


class Profiles:
    def __init__(self, db: DB):
        self.db = db

    def public(self, row: Dict[str, Any]) -> Dict[str, Any]:
        return {"id": row["id"], "name": row["name"], "admin": bool(row["is_admin"]),
                "rom_ok": bool(row["rom_ok"]), "prefs": json.loads(row["prefs"])}

    def bootstrap_invite(self) -> Optional[str]:
        """With no profiles yet, make sure one invite exists so the first admin can sign up."""
        if self.db.one("SELECT 1 AS x FROM profiles LIMIT 1"):
            return None
        row = self.db.one("SELECT code FROM invites WHERE used_by IS NULL AND created_by IS NULL AND expires > ?", (time.time(),))
        if row:
            return row["code"]
        return self._new_invite(None, ttl=INVITE_TTL_S)

    def _new_invite(self, created_by: Optional[int], ttl: int = INVITE_TTL_S) -> str:
        code = secrets.token_urlsafe(9)
        now = time.time()
        self.db.run("INSERT INTO invites (code, created_by, created, expires) VALUES (?,?,?,?)", (code, created_by, now, now + ttl))
        return code

    def create_invite(self, profile: Dict[str, Any]) -> str:
        if not profile["is_admin"]:
            open_n = self.db.one("SELECT COUNT(*) AS n FROM invites WHERE created_by=? AND used_by IS NULL AND expires>?",
                                 (profile["id"], time.time()))["n"]
            if open_n >= MAX_OPEN_INVITES:
                raise ProfileError(429, "Too many open invites")
        return self._new_invite(profile["id"])

    def list_invites(self, profile: Dict[str, Any]) -> List[Dict[str, Any]]:
        return self.db.all("SELECT code, created, expires, used_by FROM invites WHERE created_by=? ORDER BY created DESC LIMIT 30",
                           (profile["id"],))

    def create(self, invite: str, name: str) -> Dict[str, Any]:
        name = name.strip()
        if not NAME_RE.fullmatch(name):
            raise ProfileError(400, "Name must be 2-24 letters, numbers, spaces or . _ ' -")
        with self.db.lock:
            inv = self.db.one("SELECT * FROM invites WHERE code=?", (invite,))
            if not inv or inv["used_by"] is not None or inv["expires"] < time.time():
                raise ProfileError(403, "Invalid or expired invite")
            if self.db.one("SELECT 1 AS x FROM profiles WHERE name=?", (name,)):
                raise ProfileError(409, "Name already taken")
            first = self.db.one("SELECT 1 AS x FROM profiles LIMIT 1") is None
            token = secrets.token_urlsafe(32)
            cur = self.db.run("INSERT INTO profiles (name, token_hash, is_admin, prefs, created) VALUES (?,?,?,?,?)",
                              (name, hash_token(token), int(first), "{}", time.time()))
            self.db.run("UPDATE invites SET used_by=? WHERE code=?", (cur.lastrowid, invite))
        return {"token": token, "profile": self.public(self.db.one("SELECT * FROM profiles WHERE id=?", (cur.lastrowid,)))}

    def by_token(self, token: str) -> Optional[Dict[str, Any]]:
        return self.db.one("SELECT * FROM profiles WHERE token_hash=?", (hash_token(token),)) if token else None

    def get(self, pid: int) -> Optional[Dict[str, Any]]:
        return self.db.one("SELECT * FROM profiles WHERE id=?", (pid,))

    def update(self, profile: Dict[str, Any], name: Optional[str], prefs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        if name is not None and name.strip() != profile["name"]:
            name = name.strip()
            if not NAME_RE.fullmatch(name):
                raise ProfileError(400, "Name must be 2-24 letters, numbers, spaces or . _ ' -")
            if self.db.one("SELECT 1 AS x FROM profiles WHERE name=? AND id<>?", (name, profile["id"])):
                raise ProfileError(409, "Name already taken")
            self.db.run("UPDATE profiles SET name=? WHERE id=?", (name, profile["id"]))
        if prefs is not None:
            merged = {**json.loads(profile["prefs"]), **clean_prefs(prefs)}
            self.db.run("UPDATE profiles SET prefs=? WHERE id=?", (json.dumps(merged), profile["id"]))
        return self.get(profile["id"])

    def set_rom_ok(self, profile_id: int):
        self.db.run("UPDATE profiles SET rom_ok=1 WHERE id=?", (profile_id,))

    # -- admin ----------------------------------------------------------------------------------
    def list_all(self) -> List[Dict[str, Any]]:
        rows = self.db.all("""SELECT p.id, p.name, p.is_admin, p.rom_ok, p.created,
                                     (SELECT COUNT(*) FROM members m WHERE m.profile_id = p.id) AS rooms
                              FROM profiles p ORDER BY p.created""")
        return [{**r, "is_admin": bool(r["is_admin"]), "rom_ok": bool(r["rom_ok"])} for r in rows]

    def reset_rom(self, profile_id: int):
        self.db.run("UPDATE profiles SET rom_ok=0 WHERE id=?", (profile_id,))

    def set_admin(self, profile_id: int, admin: bool):
        target = self.get(profile_id)
        if not target:
            raise ProfileError(404, "No such player")
        if not admin and target["is_admin"] and self.db.one("SELECT COUNT(*) AS n FROM profiles WHERE is_admin=1")["n"] <= 1:
            raise ProfileError(400, "That is the only admin")
        self.db.run("UPDATE profiles SET is_admin=? WHERE id=?", (1 if admin else 0, profile_id))

    def delete(self, actor: Dict[str, Any], profile_id: int):
        target = self.get(profile_id)
        if not target:
            raise ProfileError(404, "No such player")
        if target["id"] == actor["id"]:
            raise ProfileError(400, "You cannot remove yourself")
        if target["is_admin"] and self.db.one("SELECT COUNT(*) AS n FROM profiles WHERE is_admin=1")["n"] <= 1:
            raise ProfileError(400, "That is the only admin")
        self.db.run("DELETE FROM members WHERE profile_id=?", (profile_id,))
        self.db.run("DELETE FROM profiles WHERE id=?", (profile_id,))
        self.db.run("UPDATE invites SET created_by=NULL WHERE created_by=?", (profile_id,))

    def list_all_invites(self) -> List[Dict[str, Any]]:
        return self.db.all("""SELECT i.code, i.created, i.expires, c.name AS created_by, u.name AS used_by
                              FROM invites i LEFT JOIN profiles c ON c.id = i.created_by LEFT JOIN profiles u ON u.id = i.used_by
                              ORDER BY i.created DESC LIMIT 100""")

    def revoke_invite(self, code: str):
        cur = self.db.run("DELETE FROM invites WHERE code=? AND used_by IS NULL", (code,))
        if cur.rowcount == 0:
            raise ProfileError(404, "No such unused invite")
