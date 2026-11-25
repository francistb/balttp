import json
import os
import time
import hmac
import hashlib
import base64
from typing import Dict, List, Optional

from fastapi import WebSocket


class Conn:
    def __init__(self, ws: WebSocket, ident: str, kind: str, pid: Optional[int], name: str):
        self.ws, self.id, self.kind, self.pid, self.name = ws, ident, kind, pid, name


class Hub:
    """Live connections per room: players ('p<pid>') and read-only viewers such as the TV page ('v<n>')."""

    def __init__(self):
        self.rooms: Dict[str, Dict[str, Conn]] = {}
        self._viewer_n = 0

    def add(self, code: str, ws: WebSocket, kind: str, pid: Optional[int], name: str) -> Conn:
        if kind == "p":
            ident = "p%d" % pid
        else:
            self._viewer_n += 1
            ident = "v%d" % self._viewer_n
        conn = Conn(ws, ident, kind, pid, name)
        self.rooms.setdefault(code, {})[ident] = conn
        return conn

    def remove(self, code: str, conn: Conn):
        room = self.rooms.get(code, {})
        if room.get(conn.id) is conn:
            del room[conn.id]

    def peers(self, code: str) -> List[dict]:
        return [{"id": c.id, "kind": c.kind, "name": c.name} for c in self.rooms.get(code, {}).values()]

    def online_pids(self, code: str) -> set:
        return {c.pid for c in self.rooms.get(code, {}).values() if c.kind == "p"}

    def player_conn(self, code: str, pid: int) -> Optional[Conn]:
        return self.rooms.get(code, {}).get("p%d" % pid)

    async def send(self, conn: Conn, msg: dict):
        try:
            await conn.ws.send_text(json.dumps(msg))
        except Exception:  # noqa: BLE001 - a dead socket is cleaned up by its own receive loop
            pass

    async def broadcast(self, code: str, msg: dict, skip: Optional[str] = None):
        for conn in list(self.rooms.get(code, {}).values()):
            if conn.id != skip:
                await self.send(conn, msg)

    async def to(self, code: str, ident: str, msg: dict):
        conn = self.rooms.get(code, {}).get(ident)
        if conn:
            await self.send(conn, msg)


def ice_servers() -> List[dict]:
    """STUN always; TURN with short-lived credentials when TURN_URL and TURN_SECRET are configured."""
    servers = [{"urls": [os.environ.get("STUN_URL", "stun:stun.l.google.com:19302")]}]
    url, secret = os.environ.get("TURN_URL"), os.environ.get("TURN_SECRET")
    if url and secret:
        user = str(int(time.time()) + 6 * 3600)
        cred = base64.b64encode(hmac.new(secret.encode(), user.encode(), hashlib.sha1).digest()).decode()
        servers.append({"urls": url.split(","), "username": user, "credential": cred})
    return servers
