import asyncio
import json
import time
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import rom
from .ap import options as ap_options
from .ap.tables import ITEM_IDS
from .db import DATA_DIR, DB
from .pairing import Pairing
from .profiles import ProfileError, Profiles
from .realtime import Hub, ice_servers
from .rooms import RoomError, Rooms

ROOT = Path(__file__).resolve().parents[2]
ASSETS = DATA_DIR / "zelda3_assets.dat"
SPRITES = DATA_DIR / "sprites"
MAX_SPRITE_BYTES = 128 * 1024
CLIENT = ROOT / "client"

app = FastAPI(title="balttp")
db = DB()
profiles = Profiles(db)
rooms = Rooms(db, profiles)
hub = Hub()

_bootstrap = profiles.bootstrap_invite()
if _bootstrap:
    (db.path.parent / "bootstrap-invite.txt").write_text(_bootstrap)
    print("\n  First run: sign up with invite code  %s  (also in %s)\n" % (_bootstrap, db.path.parent / "bootstrap-invite.txt"))


# ---- auth ----------------------------------------------------------------------------------------
def bearer(authorization: Optional[str]) -> Optional[str]:
    return authorization[7:] if authorization and authorization.startswith("Bearer ") else None


def current_profile(authorization: Optional[str] = Header(None)) -> dict:
    profile = profiles.by_token(bearer(authorization) or "")
    if not profile:
        raise HTTPException(401, "Sign in required")
    return profile


def guard(fn, *args):
    try:
        return fn(*args)
    except (RoomError, ProfileError) as e:
        raise HTTPException(e.status, e.msg)


class SignupBody(BaseModel):
    invite: str
    name: str


class MeBody(BaseModel):
    name: Optional[str] = None
    prefs: Optional[dict] = None


class OptionsBody(BaseModel):
    options: dict
    player: Optional[int] = None


# ---- profiles ------------------------------------------------------------------------------------
@app.post("/api/profiles")
def signup(body: SignupBody):
    return guard(profiles.create, body.invite.strip(), body.name)


def with_sprite(public: dict) -> dict:
    return {**public, "sprite": (SPRITES / ("%d.zspr" % public["id"])).exists()}


@app.get("/api/me")
def me(profile: dict = Depends(current_profile)):
    return with_sprite(profiles.public(profile))


@app.put("/api/me")
def update_me(body: MeBody, profile: dict = Depends(current_profile)):
    return with_sprite(profiles.public(guard(profiles.update, profile, body.name, body.prefs)))


def valid_zspr(data: bytes) -> bool:
    """A Link sprite in the .zspr format, with the 0x7000 bytes of pixels the game expects."""
    if len(data) < 27 or data[:4] != b"ZSPR":
        return False
    pixel_offs, pixel_len = int.from_bytes(data[9:13], "little"), int.from_bytes(data[13:15], "little")
    pal_offs, pal_len = int.from_bytes(data[15:19], "little"), int.from_bytes(data[19:21], "little")
    return pixel_len == 0x7000 and pixel_offs + pixel_len <= len(data) and pal_offs + pal_len <= len(data)


@app.put("/api/me/sprite")
async def put_sprite(request: Request, profile: dict = Depends(current_profile)):
    data = await request.body()
    if len(data) > MAX_SPRITE_BYTES or not valid_zspr(data):
        raise HTTPException(400, "That is not a Link sprite (.zspr)")
    SPRITES.mkdir(parents=True, exist_ok=True)
    (SPRITES / ("%d.zspr" % profile["id"])).write_bytes(data)
    return {"ok": True}


@app.get("/api/me/sprite")
def get_sprite(profile: dict = Depends(current_profile)):
    path = SPRITES / ("%d.zspr" % profile["id"])
    if not path.exists():
        raise HTTPException(404, "No custom sprite")
    return FileResponse(path, media_type="application/octet-stream")


@app.delete("/api/me/sprite")
def delete_sprite(profile: dict = Depends(current_profile)):
    (SPRITES / ("%d.zspr" % profile["id"])).unlink(missing_ok=True)
    return {"ok": True}


@app.post("/api/invites")
def new_invite(profile: dict = Depends(current_profile)):
    return {"code": guard(profiles.create_invite, profile)}


@app.get("/api/invites")
def my_invites(profile: dict = Depends(current_profile)):
    return profiles.list_invites(profile)


@app.get("/api/me/games")
def my_games(profile: dict = Depends(current_profile)):
    return rooms.games_for(profile)


# ---- ROM check and assets ------------------------------------------------------------------------
@app.post("/api/verify-rom")
async def verify_rom(file: UploadFile = File(...), profile: dict = Depends(current_profile)):
    data = await file.read(rom.MAX_ROM_BYTES + 1)
    kind = None if len(data) > rom.MAX_ROM_BYTES else rom.identify(data)
    if kind is None:
        raise HTTPException(400, "Not a supported ALttP ROM (US or JA 1.0)")
    profiles.set_rom_ok(profile["id"])
    return {"ok": True, "kind": kind}


@app.get("/api/assets")
def get_assets(profile: dict = Depends(current_profile)):
    if not profile["rom_ok"]:
        raise HTTPException(403, "ROM not verified")
    if not ASSETS.exists():
        raise HTTPException(503, "Server assets not extracted yet")
    return FileResponse(ASSETS, media_type="application/octet-stream")


@app.get("/api/options-schema")
def options_schema():
    return {"choices": ap_options.SCHEMA, "lists": ap_options.LIST_OPTIONS, "start_inventory": ap_options.START_INVENTORY,
            "item_names": sorted(ITEM_IDS)}


# ---- admin ---------------------------------------------------------------------------------------
def admin_profile(profile: dict = Depends(current_profile)) -> dict:
    if not profile["is_admin"]:
        raise HTTPException(403, "Admins only")
    return profile


class RenameBody(BaseModel):
    name: str


@app.get("/api/admin/profiles")
def admin_profiles(_: dict = Depends(admin_profile)):
    return profiles.list_all()


@app.put("/api/admin/profiles/{pid}")
def admin_rename(pid: int, body: RenameBody, _: dict = Depends(admin_profile)):
    target = profiles.get(pid)
    if not target:
        raise HTTPException(404, "No such player")
    guard(profiles.update, target, body.name, None)
    return {"ok": True}


@app.post("/api/admin/profiles/{pid}/reset-rom")
def admin_reset_rom(pid: int, _: dict = Depends(admin_profile)):
    if not profiles.get(pid):
        raise HTTPException(404, "No such player")
    profiles.reset_rom(pid)
    return {"ok": True}


@app.post("/api/admin/profiles/{pid}/verify-rom")
def admin_verify_rom(pid: int, _: dict = Depends(admin_profile)):
    if not profiles.get(pid):
        raise HTTPException(404, "No such player")
    profiles.set_rom_ok(pid)
    return {"ok": True}


class AdminBody(BaseModel):
    admin: bool


@app.put("/api/admin/profiles/{pid}/admin")
def admin_set_admin(pid: int, body: AdminBody, _: dict = Depends(admin_profile)):
    guard(profiles.set_admin, pid, body.admin)
    return {"ok": True}


@app.delete("/api/admin/profiles/{pid}")
def admin_remove_profile(pid: int, admin: dict = Depends(admin_profile)):
    guard(profiles.delete, admin, pid)
    rooms.detach_profile(pid)
    (SPRITES / ("%d.zspr" % pid)).unlink(missing_ok=True)
    return {"ok": True}


@app.get("/api/admin/rooms")
def admin_rooms(_: dict = Depends(admin_profile)):
    return rooms.list_all()


@app.delete("/api/admin/rooms/{code}")
async def admin_delete_room(code: str, _: dict = Depends(admin_profile)):
    guard(rooms.delete, code)
    return {"ok": True}


@app.get("/api/admin/invites")
def admin_invites(_: dict = Depends(admin_profile)):
    return profiles.list_all_invites()


@app.delete("/api/admin/invites/{code}")
def admin_revoke_invite(code: str, _: dict = Depends(admin_profile)):
    guard(profiles.revoke_invite, code)
    return {"ok": True}


# ---- rooms ---------------------------------------------------------------------------------------
def room_for_view(code: str, v: Optional[str], authorization: Optional[str]):
    """A room, for a member (bearer token) or anyone holding the room's view token (TV page)."""
    room = guard(rooms.get, code)
    profile = profiles.by_token(bearer(authorization) or "")
    if profile:
        try:
            rooms.player_of(room, profile)
            return room, profile
        except RoomError:
            pass
    if profile and profile["is_admin"]:
        return room, None
    if v and v == room["view_token"]:
        return room, None
    raise HTTPException(403, "Not allowed to view this room")


class CreateRoomBody(BaseModel):
    sandbox: bool = False
    dark: bool = False  # test room that starts in the Dark World


@app.post("/api/rooms")
def create_room(body: CreateRoomBody = CreateRoomBody(), profile: dict = Depends(current_profile)):
    if body.sandbox and not profile["is_admin"]:
        raise HTTPException(403, "Only an admin can create a test room")
    return {"code": rooms.create(profile, sandbox=body.sandbox, dark=body.dark)["code"]}


@app.post("/api/rooms/{code}/join")
def join_room(code: str, profile: dict = Depends(current_profile)):
    return {"code": guard(rooms.join, code, profile)["code"]}


@app.get("/api/players")
def all_players(_: dict = Depends(current_profile)):
    """Names for the host's player picker. Invite-only site, so the roster is not secret."""
    return [{"id": p["id"], "name": p["name"]} for p in profiles.list_all()]


class AddPlayerBody(BaseModel):
    profile_id: int


@app.post("/api/rooms/{code}/players")
async def add_player(code: str, body: AddPlayerBody, profile: dict = Depends(current_profile)):
    room = guard(rooms.add_player, code, profile, profiles.get(body.profile_id))
    await hub.broadcast(room["code"], {"type": "refresh"})
    return rooms.public(room, hub.online_pids(room["code"]))


@app.delete("/api/rooms/{code}/players/{pid}")
async def remove_player(code: str, pid: int, profile: dict = Depends(current_profile)):
    room = guard(rooms.remove_player, code, profile, pid)
    await hub.broadcast(room["code"], {"type": "refresh"})
    return rooms.public(room, hub.online_pids(room["code"]))


@app.post("/api/rooms/{code}/options")
def set_options(code: str, body: OptionsBody, profile: dict = Depends(current_profile)):
    cleaned = guard(rooms.set_options, code, profile, body.options, body.player)
    if body.player is None or rooms.player_of(rooms.get(code), profile)["id"] == body.player:
        profiles.update(profile, None, {"lobby_options": cleaned})
    return cleaned


@app.post("/api/rooms/{code}/start")
async def start_room(code: str, profile: dict = Depends(current_profile)):
    try:
        room = await asyncio.to_thread(rooms.start, code, profile)
    except RoomError as e:
        raise HTTPException(e.status, e.msg)
    for pid, conn in [(c.pid, c) for c in hub.rooms.get(room["code"], {}).values() if c.kind == "p"]:
        await send_seed(conn, room)
    await hub.broadcast(room["code"], {"type": "refresh"})
    return rooms.public(room, hub.online_pids(room["code"]))


pairing = Pairing()


class PairBody(BaseModel):
    code: str


@app.post("/api/tv/pair")
def tv_pair_start():
    try:
        return {"code": pairing.create()}
    except ValueError as e:
        raise HTTPException(429, str(e))


@app.get("/api/tv/pair/{code}")
def tv_pair_poll(code: str):
    status = pairing.poll(code)
    if status is None:
        raise HTTPException(404, "Pairing code expired")
    return status


@app.post("/api/rooms/{code}/tv")
def tv_pair_claim(code: str, body: PairBody, profile: dict = Depends(current_profile)):
    room = guard(rooms.get, code)
    if not rooms.is_host(room, profile):
        raise HTTPException(403, "Only the host can pair a TV")
    if not pairing.claim(body.code, room["code"], room["view_token"]):
        raise HTTPException(404, "Unknown or expired TV code")
    return {"ok": True}


# ---- save backup: lets a player continue the same game from another browser or device ------------
@app.get("/api/rooms/{code}/save")
def get_save(code: str, profile: dict = Depends(current_profile)):
    row = guard(rooms.get_save, code, profile)
    if not row:
        raise HTTPException(404, "No backup yet")
    return Response(row["data"], media_type="application/octet-stream",
                    headers={"X-Save-Rev": str(row["rev"]), "X-Save-Updated": str(row["updated"])})


@app.put("/api/rooms/{code}/save")
async def put_save(code: str, request: Request, base: int = 0, force: bool = False, profile: dict = Depends(current_profile)):
    data = await request.body()
    return guard(rooms.put_save, code, profile, data, base, force)


@app.get("/api/rooms/{code}/stats")
def room_stats(code: str, v: Optional[str] = None, authorization: Optional[str] = Header(None)):
    room, _ = room_for_view(code, v, authorization)
    return rooms.stats(room)


@app.get("/api/rooms/{code}")
def room_state(code: str, v: Optional[str] = None, authorization: Optional[str] = Header(None)):
    room, profile = room_for_view(code, v, authorization)
    out = rooms.public(room, hub.online_pids(room["code"]))
    if profile:
        out["you"] = rooms.player_of(room, profile)["id"]
        out["is_host"] = rooms.is_host(room, profile)
        out["view_token"] = room["view_token"]
    return out


@app.get("/api/rooms/{code}/tracker")
def room_tracker(code: str, v: Optional[str] = None, authorization: Optional[str] = Header(None)):
    room, _ = room_for_view(code, v, authorization)
    return rooms.tracker(room)


@app.get("/api/rooms/{code}/spoiler")
def room_spoiler(code: str, profile: dict = Depends(current_profile)):
    return guard(rooms.spoiler, guard(rooms.get, code), profile)


# ---- realtime ------------------------------------------------------------------------------------
def game_settings(player: dict, medallions: Optional[list] = None) -> dict:
    """Per-player rules the game itself has to enforce."""
    opts = ap_options.clean(player.get("options") or {})
    mm, tr = medallions or ["ether", "quake"]
    return {"crystals_gt": int(opts["crystals_gt"]), "mode": opts["mode"], "misery_mire_medallion": mm, "turtle_rock_medallion": tr}


async def send_seed(conn, room: dict):
    if room["status"] == "started":
        await hub.send(conn, {"type": "seed", "you": conn.pid,
                              "locations": room["seed"]["locs"][str(conn.pid)],
                              "settings": game_settings(room["players"][str(conn.pid)], room["seed"].get("medallions", {}).get(str(conn.pid)))})


@app.websocket("/ws/{code}")
async def room_socket(ws: WebSocket, code: str):
    await ws.accept()
    code = code.upper()
    try:
        auth = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
        room = rooms.get(code)
        if auth.get("token"):
            profile = profiles.by_token(auth["token"])
            player = rooms.player_of(room, profile) if profile else None
            if not player:
                raise RoomError(403, "no access")
            conn = hub.add(code, ws, "p", player["id"], player["name"])
        elif auth.get("view") and auth["view"] == room["view_token"]:
            conn = hub.add(code, ws, "v", None, "TV")
        else:
            raise RoomError(403, "no access")
    except Exception:  # noqa: BLE001 - any failure here means we never authenticated
        await ws.close(code=4403)
        return

    try:
        snaps = {str(pid): mem for (c, pid), mem in rooms.snaps.items() if c == code}
        await hub.send(conn, {"type": "welcome", "you": conn.id, "peers": hub.peers(code),
                              "ice": ice_servers(), "snapshots": snaps})
        await hub.broadcast(code, {"type": "peer", "id": conn.id, "kind": conn.kind, "name": conn.name, "online": True},
                            skip=conn.id)
        if conn.kind == "p":
            await send_seed(conn, room)
        while True:
            msg = json.loads(await ws.receive_text())
            kind = msg.get("type")
            if kind == "signal" and isinstance(msg.get("to"), str):
                await hub.to(code, msg["to"], {"type": "signal", "from": conn.id, "data": msg.get("data")})
            elif conn.kind != "p":
                continue
            elif kind == "hello":
                inbox = room["players"][str(conn.pid)]["inbox"]
                have = max(0, int(msg.get("have", 0)))
                await hub.send(conn, {"type": "items", "items": inbox[have:]})
            elif kind == "check":
                res = rooms.record_check(room, conn.pid, int(msg["loc"]))
                if res:
                    owner, delivered = res
                    if delivered:
                        target = hub.player_conn(code, owner["id"])
                        if target:
                            await hub.send(target, {"type": "items", "items": [delivered]})
                    await hub.broadcast(code, {"type": "refresh"})
            elif kind == "goal":
                if rooms.record_goal(room, conn.pid):
                    await hub.broadcast(code, {"type": "refresh"})
            elif kind == "death":
                res = rooms.record_death(room, conn.pid)
                if res:
                    name, targets = res
                    for tpid in targets:
                        target = hub.player_conn(code, tpid)
                        if target:
                            await hub.send(target, {"type": "death", "from": name})
                    await hub.broadcast(code, {"type": "refresh"})
            elif kind == "playing":
                rooms.alive[(code, conn.pid)] = time.time()
            elif kind == "snapshot" and isinstance(msg.get("mem"), list) and len(msg["mem"]) <= 512:
                rooms.alive[(code, conn.pid)] = time.time()
                rooms.snaps[(code, conn.pid)] = msg["mem"]
                await hub.broadcast(code, {"type": "snapshot", "pid": conn.pid, "mem": msg["mem"]}, skip=conn.id)
    except (WebSocketDisconnect, ValueError):
        pass
    finally:
        if conn.kind == "p":
            rooms.alive.pop((code, conn.pid), None)
        hub.remove(code, conn)
        await hub.broadcast(code, {"type": "peer", "id": conn.id, "kind": conn.kind, "name": conn.name, "online": False})


@app.middleware("http")
async def revalidate_client_files(request, call_next):
    response = await call_next(request)
    # Without this the browser may keep serving an old game build from its heuristic cache.
    if not request.url.path.startswith(("/api", "/ws")):
        response.headers["Cache-Control"] = "no-cache"
    return response


if not (CLIENT / "zelda3.wasm").exists():
    print("\n  The game is not built yet (client/zelda3.wasm is missing): run ./scripts_build_web.sh\n")

@app.get("/", include_in_schema=False)
def index_page():
    # Cloudflare tells browsers to keep the stylesheet for hours; a version that changes with it gets around that. (Not the
    # scripts: other modules import app.js without a query, and a second copy would be a second app state.)
    version = int(max((f.stat().st_mtime for f in (CLIENT / "css").glob("*.css")), default=0))
    html = (CLIENT / "index.html").read_text().replace('css/app.css"', 'css/app.css?v=%d"' % version)
    return Response(html, media_type="text/html")


if CLIENT.exists():
    app.mount("/", StaticFiles(directory=CLIENT, html=True), name="client")
