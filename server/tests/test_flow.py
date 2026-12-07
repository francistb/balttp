"""End-to-end server test with real Archipelago generation. Run from server/: ../.venv/bin/python tests/test_flow.py"""
import itertools
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
ROOT = pathlib.Path(__file__).resolve().parents[2]
from app import db as dbmod  # noqa: E402

TEST_DB = ROOT / "build" / "test.db"
for suffix in ("", "-wal", "-shm"):
    pathlib.Path(str(TEST_DB) + suffix).unlink(missing_ok=True)
dbmod.DB_PATH = TEST_DB
from fastapi.testclient import TestClient  # noqa: E402
from app import main  # noqa: E402
from app.ap import generate as G, options as O  # noqa: E402

main.rom.identify = lambda data: "US" if data.startswith(b"ROM") else None
from app.ap.tables import REDIRECTED_IDS  # noqa: E402
ALL = 163 + len(REDIRECTED_IDS)  # chests plus NPC gifts and boss hearts (shuffled by default)
c = TestClient(main.app)


def H(tok):
    return {"Authorization": "Bearer " + tok}


def signup(invite, name):
    r = c.post("/api/profiles", json={"invite": invite, "name": name})
    return r


def accounts():
    boot = main.profiles.bootstrap_invite()
    assert boot, "bootstrap invite expected on an empty database"
    assert c.post("/api/profiles", json={"invite": "nope", "name": "Ann"}).status_code == 403
    assert signup(boot, "x").status_code == 400
    ann = signup(boot, "Ann"); assert ann.status_code == 200, ann.text
    ann = ann.json(); assert ann["profile"]["admin"] is True
    assert signup(boot, "Zed").status_code == 403, "invite is single use"
    assert c.get("/api/me").status_code == 401
    inv = c.post("/api/invites", headers=H(ann["token"])).json()["code"]
    bob = signup(inv, "Bob").json(); assert bob["profile"]["admin"] is False
    cat = signup(c.post("/api/invites", headers=H(ann["token"])).json()["code"], "cat").json()
    assert signup(c.post("/api/invites", headers=H(ann["token"])).json()["code"], "CAT").status_code == 409
    # non-admins are capped on open invites
    for _ in range(5):
        assert c.post("/api/invites", headers=H(bob["token"])).status_code == 200
    assert c.post("/api/invites", headers=H(bob["token"])).status_code == 429
    return ann["token"], bob["token"], cat["token"]


def prefs_and_rom(ann, bob):
    r = c.put("/api/me", headers=H(ann), json={"prefs": {"muted": False, "keymap": {"a": "x", "bogus": "q"}, "pad": {"a": 1, "b": 99},
                                                         "features": {"item_switch_lr": True, "evil": True}, "aspect": "18:9", "junk": 1}})
    p = r.json()["prefs"]
    assert p == {"muted": False, "keymap": {"a": "x"}, "pad": {"a": 1}, "features": {"item_switch_lr": True}, "aspect": "18:9"}, p
    assert c.get("/api/assets", headers=H(bob)).status_code == 403
    assert c.post("/api/verify-rom", headers=H(bob), files={"file": ("x.sfc", b"junk")}).status_code == 400
    assert c.post("/api/verify-rom", headers=H(bob), files={"file": ("x.sfc", b"ROM...")}).status_code == 200
    assert c.get("/api/assets", headers=H(bob)).status_code in (200, 503)
    r = c.put("/api/me", headers=H(ann), json={"prefs": {"beep": "quarter", "menu_speed": "instant"}})
    assert r.json()["prefs"]["beep"] == "quarter" and r.json()["prefs"]["menu_speed"] == "instant", r.json()
    r = c.put("/api/me", headers=H(ann), json={"prefs": {"beep": "loud", "menu_speed": "warp"}})
    assert r.json()["prefs"]["beep"] == "quarter", "an invalid value must not replace a good one"
    zspr = bytearray(27 + 0x7000 + 200)
    zspr[:4] = b"ZSPR"
    zspr[9:13] = (27).to_bytes(4, "little"); zspr[13:15] = (0x7000).to_bytes(2, "little")
    zspr[15:19] = (27 + 0x7000).to_bytes(4, "little"); zspr[19:21] = (124).to_bytes(2, "little")
    assert c.get("/api/me/sprite", headers=H(ann)).status_code == 404 and c.get("/api/me", headers=H(ann)).json()["sprite"] is False
    assert c.put("/api/me/sprite", headers=H(ann), content=b"not a sprite").status_code == 400
    assert c.put("/api/me/sprite", headers=H(ann), content=bytes(zspr[:5000])).status_code == 400, "truncated sprite"
    assert c.put("/api/me/sprite", content=bytes(zspr)).status_code == 401
    assert c.put("/api/me/sprite", headers=H(ann), content=bytes(zspr)).status_code == 200
    assert c.get("/api/me/sprite", headers=H(ann)).content == bytes(zspr) and c.get("/api/me", headers=H(ann)).json()["sprite"] is True
    assert c.get("/api/me/sprite", headers=H(bob)).status_code == 404, "sprites are per player"
    assert c.delete("/api/me/sprite", headers=H(ann)).status_code == 200 and c.get("/api/me", headers=H(ann)).json()["sprite"] is False
    print("prefs and rom gate ok")


def room_flow(ann, bob, cat):
    code = c.post("/api/rooms", headers=H(ann)).json()["code"]
    assert c.post(f"/api/rooms/{code}/join", headers=H(bob)).status_code == 200
    assert c.post(f"/api/rooms/{code}/join", headers=H(bob)).status_code == 200  # idempotent
    assert c.post(f"/api/rooms/{code}/join", headers=H(cat)).status_code == 200
    assert c.post(f"/api/rooms/{code}/options", headers=H(bob), json={"options": {"item_pool": "nope"}}).status_code == 400
    assert c.post(f"/api/rooms/{code}/options", headers=H(bob), json={"options": {"item_pool": "hard", "death_link": "on"}}).status_code == 200
    assert c.post(f"/api/rooms/{code}/options", headers=H(ann), json={"options": {"death_link": "on"}}).status_code == 200
    assert c.post(f"/api/rooms/{code}/options", headers=H(cat), json={"options": {"start_inventory": {"Lamp": 1}, "shuffle_medallions": "on"}}).status_code == 200
    assert c.get("/api/me", headers=H(bob)).json()["prefs"]["lobby_options"]["item_pool"] == "hard"  # remembered
    assert c.post(f"/api/rooms/{code}/start", headers=H(bob)).status_code == 403
    st = c.get(f"/api/rooms/{code}", headers=H(ann)).json()
    assert st["you"] == 1 and st["is_host"] and len(st["players"]) == 3 and st["view_token"]
    assert c.get(f"/api/rooms/{code}").status_code == 403
    assert c.get(f"/api/rooms/{code}?v=wrong").status_code == 403
    assert c.get(f"/api/rooms/{code}?v={st['view_token']}").status_code == 200
    assert c.get(f"/api/rooms/{code}/spoiler", headers=H(ann)).status_code == 409

    def connect(tok):
        ws = c.websocket_connect(f"/ws/{code}"); w = ws.__enter__(); w.send_json({"type": "auth", "token": tok}); return ws, w

    (ca, wa), (cb, wb) = connect(ann), connect(bob)
    welcome_a = wa.receive_json(); assert welcome_a["type"] == "welcome" and welcome_a["you"] == "p1" and welcome_a["ice"]
    assert wa.receive_json()["id"] == "p2"  # Bob joined
    welcome_b = wb.receive_json(); assert welcome_b["you"] == "p2" and len(welcome_b["peers"]) == 2
    bad = c.websocket_connect(f"/ws/{code}")
    try:
        with bad as w:
            w.send_json({"type": "auth", "token": "nope"}); w.receive_json()
        raise AssertionError("bad token should be rejected")
    except Exception as e:
        assert "AssertionError" not in type(e).__name__

    wa.send_json({"type": "signal", "to": "p2", "data": {"sdp": "x"}})
    sig = wb.receive_json(); assert sig == {"type": "signal", "from": "p1", "data": {"sdp": "x"}}, sig
    wa.send_json({"type": "snapshot", "mem": [1, 2, 3]})
    snap = wb.receive_json(); assert snap == {"type": "snapshot", "pid": 1, "mem": [1, 2, 3]}, snap

    st = c.post(f"/api/rooms/{code}/start", headers=H(ann)); assert st.status_code == 200, st.text
    msgs_a, msgs_b = [], []
    while not any(m["type"] == "seed" for m in msgs_a): msgs_a.append(wa.receive_json())
    while not any(m["type"] == "seed" for m in msgs_b): msgs_b.append(wb.receive_json())
    sa = next(m for m in msgs_a if m["type"] == "seed")
    assert len(sa["locations"]) == ALL and all(0 <= int(k) < 168 or int(k) in REDIRECTED_IDS.values() for k in sa["locations"])
    foreign = [int(k) for k, v in sa["locations"].items() if v["owner"] == 2]
    loc = foreign[0]; want = sa["locations"][str(loc)]
    wa.send_json({"type": "playing"})
    wa.send_json({"type": "check", "loc": loc}); wa.send_json({"type": "check", "loc": loc})
    got = None
    while got is None:
        m = wb.receive_json()
        if m["type"] == "items": got = m["items"]
    assert len(got) == 1 and got[0]["item"] == want["item"] and got[0]["from"] == "Ann", got
    wb.send_json({"type": "hello", "have": 0})
    while True:
        m = wb.receive_json()
        if m["type"] == "items": assert len(m["items"]) == 1; break
    live = c.get("/api/me/games", headers=H(ann)).json()[0]
    assert live["playing"] == ["Ann"], live["playing"]
    wb.send_json({"type": "playing"})
    wa.send_json({"type": "death"}); wa.send_json({"type": "death"})  # the second one is inside the cooldown
    dm = None
    while dm is None:
        m = wb.receive_json()
        if m["type"] == "death": dm = m
    assert dm == {"type": "death", "from": "Ann"}, dm
    log = c.get(f"/api/rooms/{code}", headers=H(ann)).json()["log"]
    assert sum(1 for e in log if e["text"] == "Ann died (Death Link)") == 1, log
    ca.__exit__(None, None, None); cb.__exit__(None, None, None)

    pub = c.get(f"/api/rooms/{code}", headers=H(cat)).json()
    cat_pub = next(p for p in pub["players"] if p["name"] == "cat")
    assert [r["item"] for r in cat_pub["received"]] == ["Lamp"], cat_pub["received"]
    assert pub["total_locations"] == ALL and not {ann, bob, cat} & set(json.dumps(pub).replace('"', " ").split())

    tr = c.get(f"/api/rooms/{code}/tracker", headers=H(ann)).json()["players"]["1"]
    assert tr[0]["name"] == "Hyrule Castle" and sum(g["total"] for g in tr) == ALL
    assert sum(g["checked"] for g in tr) == 1
    tr_all = c.get(f"/api/rooms/{code}/tracker", headers=H(ann)).json()["players"]
    assert not any("hint" in g for g in tr_all["1"]), "no medallion hint when they are not shuffled"
    hints = {g["name"]: g["hint"] for g in tr_all["3"] if "hint" in g}
    assert set(hints) == {"Misery Mire", "Turtle Rock"} and all(h in ("needs Ether", "needs Bombos", "needs Quake") for h in hints.values()), hints
    hidden = [r for g in tr for r in g["locs"] if not r["checked"]]
    assert hidden and all("item" not in r for r in hidden), "unopened chests must not reveal contents"

    assert c.get(f"/api/rooms/{code}/spoiler", headers=H(bob)).status_code == 403
    sp = c.get(f"/api/rooms/{code}/spoiler", headers=H(ann)).json()
    assert len(sp["players"]) == 3 and sp["playthrough"] and sp["playthrough"][0]["entries"][0]["player"] in ("Ann", "Bob", "cat")
    games = c.get("/api/me/games", headers=H(ann)).json()
    assert games[0]["playing"] == [], "leaving the room stops counting as playing"
    assert games[0]["code"] == code and games[0]["checks"] == 1 and games[0]["total"] == ALL and games[0]["is_host"]
    pr = games[0]["progress"]
    need = sum(len(s["entries"]) for s in sp["playthrough"]) + 3
    assert pr["total"] == need and 0 <= pr["done"] <= 1, pr
    room = main.rooms.get(code)
    assert main.rooms.record_goal(room, 1) and not main.rooms.record_goal(room, 1)
    assert c.get("/api/me/games", headers=H(ann)).json()[0]["progress"]["done"] == pr["done"] + 1
    pub2 = c.get(f"/api/rooms/{code}", headers=H(ann)).json()
    assert pub2["progress"]["players"]["1"]["done"] >= 1 and next(p for p in pub2["players"] if p["name"] == "Ann")["goal"]
    st = c.get(f"/api/rooms/{code}/stats", headers=H(ann)).json()
    assert st["status"] == "started" and sum(p["checks"] for p in st["players"]) == 1 and len(st["found"]) == 1
    assert next(p for p in st["players"] if p["name"] == "Ann")["sent"] == 1 and st["flow"] and st["flow"][0]["count"] == 1
    assert c.get(f"/api/rooms/{code}/stats").status_code == 403
    assert c.get(f"/api/rooms/{code}/stats", headers=H(bob)).status_code == 200
    blob = bytes(range(256)) * 32
    assert c.get(f"/api/rooms/{code}/save", headers=H(ann)).status_code == 404
    assert c.put(f"/api/rooms/{code}/save", headers=H(ann), content=b"short").status_code == 400
    assert c.put(f"/api/rooms/{code}/save", content=blob).status_code == 401
    r1 = c.put(f"/api/rooms/{code}/save?base=0", headers=H(ann), content=blob); assert r1.status_code == 200 and r1.json()["rev"] == 1
    got = c.get(f"/api/rooms/{code}/save", headers=H(ann)); assert got.content == blob and got.headers["x-save-rev"] == "1"
    assert c.put(f"/api/rooms/{code}/save?base=0", headers=H(ann), content=blob[::-1]).status_code == 409, "stale base must conflict"
    assert c.put(f"/api/rooms/{code}/save?base=1", headers=H(ann), content=blob[::-1]).json()["rev"] == 2
    assert c.put(f"/api/rooms/{code}/save?base=0&force=true", headers=H(ann), content=blob).json()["rev"] == 3
    assert c.get(f"/api/rooms/{code}/save", headers=H(bob)).status_code == 404, "each player has their own backup"
    assert c.get(f"/api/rooms/{code}/save", headers=H(cat)).status_code == 404
    print("room flow ok:", pub["log"][-1]["text"], "| spheres:", len(sp["playthrough"]))

    # a bad item name must fail cleanly and leave the room startable
    code2 = c.post("/api/rooms", headers=H(ann)).json()["code"]
    c.post(f"/api/rooms/{code2}/options", headers=H(ann), json={"options": {"local_items": ["Not An Item"]}})
    res = c.post(f"/api/rooms/{code2}/start", headers=H(ann))
    assert res.status_code == 422, (res.status_code, res.text)
    assert c.get(f"/api/rooms/{code2}", headers=H(ann)).json()["status"] == "lobby"
    print("bad option fails cleanly:", res.json()["detail"][:70])


def translation_sweep():
    combos = list(itertools.product(["normal", "hard", "expert"], ["lamp", "none"], ["none", "minor_glitches"]))
    for n, (pool, dark, logic) in enumerate(combos):
        opts = {"item_pool": pool, "dark_room_logic": dark, "glitches_required": logic}
        res = G.run_worker(1000 + n, [O.clean(opts), O.clean(opts)])
        seed = G.build_seed([1, 2], res)  # raises on untranslatable progression or misplaced dungeon items
        names = {e["name"] for p in seed["locs"].values() for e in p.values()}
        print(f"  {pool:7} {dark:5} {logic:14} ok, {len(names)} distinct items")
    for n, (pool, dark, logic) in enumerate([("normal", "lamp", "none"), ("expert", "none", "minor_glitches")]):
        opts = {"item_pool": pool, "dark_room_logic": dark, "glitches_required": logic, "mode": "open"}
        res = G.run_worker(2000 + n, [O.clean(opts), O.clean(opts)])
        seed = G.build_seed([1, 2], res)
        assert any(e["loc"] == "Link's Uncle" for e in seed["locs"]["1"].values()), "the uncle's location is still there in open mode"
        print(f"  open    {pool:7} {dark:5} {logic:14} ok")
    res = G.run_worker(3000, [O.clean({}), O.clean({"shuffle_medallions": "on"})])
    seed = G.build_seed([1, 2], res)
    assert seed["medallions"]["1"] == ["ether", "quake"], seed["medallions"]
    assert all(m in ("ether", "bombos", "quake") for m in seed["medallions"]["2"]), seed["medallions"]
    print("  medallions", seed["medallions"], "ok")


def picker_flow(ann, bob, cat):
    names = {p["name"] for p in c.get("/api/players", headers=H(ann)).json()}
    assert {"Ann", "Bob", "cat"} <= names and c.get("/api/players").status_code == 401
    ids = {p["name"]: p["id"] for p in c.get("/api/players", headers=H(ann)).json()}
    # Bob's saved lobby options become his defaults in any room the host adds him to
    warm = c.post("/api/rooms", headers=H(bob)).json()["code"]
    c.post(f"/api/rooms/{warm}/options", headers=H(bob), json={"options": {"item_pool": "hard", "dark_room_logic": "none"}})
    code = c.post("/api/rooms", headers=H(ann)).json()["code"]
    assert c.post(f"/api/rooms/{code}/players", headers=H(bob), json={"profile_id": ids["cat"]}).status_code == 403
    r = c.post(f"/api/rooms/{code}/players", headers=H(ann), json={"profile_id": ids["Bob"]})
    assert r.status_code == 200 and [p["name"] for p in r.json()["players"]] == ["Ann", "Bob"], r.text
    bob_row = next(p for p in r.json()["players"] if p["name"] == "Bob")
    assert bob_row["options"]["item_pool"] == "hard" and bob_row["options"]["dark_room_logic"] == "none" and not bob_row["online"]
    assert c.post(f"/api/rooms/{code}/players", headers=H(ann), json={"profile_id": ids["Bob"]}).status_code == 409
    assert c.post(f"/api/rooms/{code}/players", headers=H(ann), json={"profile_id": 9999}).status_code == 404
    assert any(g["code"] == code for g in c.get("/api/me/games", headers=H(bob)).json()), "added players see the game"
    bob_pid = bob_row["id"]
    ok = c.post(f"/api/rooms/{code}/options", headers=H(ann), json={"options": {"item_pool": "expert"}, "player": bob_pid})
    assert ok.status_code == 200 and ok.json()["item_pool"] == "expert"
    assert c.get("/api/me", headers=H(bob)).json()["prefs"]["lobby_options"]["item_pool"] == "hard", "host edits leave the player's saved defaults alone"
    assert c.post(f"/api/rooms/{code}/options", headers=H(bob), json={"options": {}, "player": 1}).status_code == 403
    assert c.delete(f"/api/rooms/{code}/players/1", headers=H(ann)).status_code == 400
    assert c.delete(f"/api/rooms/{code}/players/{bob_pid}", headers=H(bob)).status_code == 403
    assert c.delete(f"/api/rooms/{code}/players/{bob_pid}", headers=H(ann)).status_code == 200
    assert not any(g["code"] == code for g in c.get("/api/me/games", headers=H(bob)).json())
    print("player picker ok")


def admin_flow(ann, bob, cat):
    for path in ("profiles", "rooms", "invites"):
        assert c.get(f"/api/admin/{path}", headers=H(bob)).status_code == 403
        assert c.get(f"/api/admin/{path}").status_code == 401
    rows = c.get("/api/admin/profiles", headers=H(ann)).json()
    ids = {r["name"]: r["id"] for r in rows}
    assert rows[0]["is_admin"] and {"Ann", "Bob", "cat"} <= set(ids)
    assert c.put(f"/api/admin/profiles/{ids['Bob']}", headers=H(ann), json={"name": "Robert"}).status_code == 200
    assert c.put(f"/api/admin/profiles/{ids['Bob']}", headers=H(ann), json={"name": "cat"}).status_code == 409
    assert c.get("/api/me", headers=H(bob)).json()["name"] == "Robert"
    assert c.post(f"/api/admin/profiles/{ids['Ann']}/reset-rom", headers=H(ann)).status_code == 200
    assert c.get("/api/me", headers=H(ann)).json()["rom_ok"] is False
    assert c.post(f"/api/admin/profiles/{ids['Ann']}/verify-rom", headers=H(bob)).status_code == 403
    assert c.post(f"/api/admin/profiles/{ids['Ann']}/verify-rom", headers=H(ann)).status_code == 200
    assert c.get("/api/me", headers=H(ann)).json()["rom_ok"] is True
    assert c.put(f"/api/admin/profiles/{ids['Bob']}/admin", headers=H(bob), json={"admin": True}).status_code == 403
    assert c.put(f"/api/admin/profiles/{ids['Ann']}/admin", headers=H(ann), json={"admin": False}).status_code == 400, "only admin"
    assert c.put(f"/api/admin/profiles/{ids['Bob']}/admin", headers=H(ann), json={"admin": True}).status_code == 200
    assert c.get("/api/me", headers=H(bob)).json()["admin"] is True
    assert c.put(f"/api/admin/profiles/{ids['Bob']}/admin", headers=H(ann), json={"admin": False}).status_code == 200
    assert c.get("/api/me", headers=H(bob)).json()["admin"] is False
    assert c.delete(f"/api/admin/profiles/{ids['Ann']}", headers=H(ann)).status_code == 400, "cannot remove yourself"
    rooms_list = c.get("/api/admin/rooms", headers=H(ann)).json()
    assert rooms_list and {"code", "status", "host", "players", "checks"} <= set(rooms_list[0])
    admin_view = c.get(f"/api/rooms/{rooms_list[-1]['code']}/stats", headers=H(ann))
    assert admin_view.status_code == 200
    invs = c.get("/api/admin/invites", headers=H(ann)).json()
    open_invite = next(i for i in invs if i["used_by"] is None)
    assert c.delete(f"/api/admin/invites/{open_invite['code']}", headers=H(ann)).status_code == 200
    assert c.delete(f"/api/admin/invites/{open_invite['code']}", headers=H(ann)).status_code == 404
    assert signup(open_invite["code"], "Late").status_code == 403, "a revoked invite no longer works"
    assert c.delete(f"/api/admin/profiles/{ids['cat']}", headers=H(ann)).status_code == 200
    assert c.get("/api/me", headers=H(cat)).status_code == 401
    victim = rooms_list[0]["code"]
    assert c.delete(f"/api/admin/rooms/{victim}", headers=H(ann)).status_code == 200
    assert victim not in {r["code"] for r in c.get("/api/admin/rooms", headers=H(ann)).json()}
    print("admin flow ok")


if __name__ == "__main__":
    a, b, k = accounts()
    print("accounts and invites ok")
    prefs_and_rom(a, b)
    room_flow(a, b, k)
    picker_flow(a, b, k)
    admin_flow(a, b, k)
    print("translation sweep:")
    translation_sweep()
    print("ALL OK")
