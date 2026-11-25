# balttp

A Link to the Past multiworld randomizer that runs in the browser. Players install nothing: the game is
[zelda3](https://github.com/snesrev/zelda3) compiled to WebAssembly, and seeds come from
[Archipelago](https://github.com/ArchipelagoMW/Archipelago)'s ALttP generator, run on a small server you host.
Rooms, per-player options, a tracker, live video feeds between players, a TV page and a save backup so you can
continue on another device are built in. The server is invite-only.

This is a first version, built for playing with friends. [TODO.md](TODO.md) lists what is verified in play and what
is not yet.

## What you need

- **Python 3.13** and **Emscripten** (built and tested with 7.0.1; `brew install emscripten python@3.13` on macOS).
- A **US ALttP ROM** (`.sfc`), once, to extract the game's graphics and text. Only the extracted file stays on the
  server; the ROM itself is never uploaded or committed. Each player later proves they own the game by uploading a
  ROM whose checksum matches (US or JA 1.0); only the checksum is read.
- Docker, if you want to host it with Docker (below).

## Get the code

```bash
git clone --recurse-submodules https://github.com/francistb/balttp.git
cd balttp
```

Two projects are pulled in as git submodules under `vendor/`, pinned to the commits this was built against:

- `vendor/zelda3` (snesrev/zelda3, MIT) is **not modified**. Our changes to it live in `web/zelda3-rando.patch`
  and are applied to a copy in `build/z3` when you build.
- `vendor/archipelago` (ArchipelagoMW/Archipelago, MIT) is **not modified and has no patch**. The few changes we need
  are made at run time in `server/app/ap/worker.py`.

If you cloned without `--recurse-submodules`, run `git submodule update --init`.

## One-time setup

```bash
python3.13 -m venv .venv
.venv/bin/pip install -r server/requirements.txt

# graphics and text extracted once from your US ROM (written to server/data/, never committed)
./scripts_extract_assets.sh /path/to/US.sfc

# the game itself: zelda3 plus our patch, compiled to WebAssembly into client/zelda3.{js,wasm,data}
./scripts_build_web.sh
```

The built game (`client/zelda3.js`, `.wasm` and `.data`, about 2.3 MB) is **not committed**: build it yourself with
the step above (it contains no ROM data, but it is compiled from Nintendo-derived game logic, so it is kept out of the
public repo). Rebuild only if you change `web/` or the zelda3 patch. The chest table `server/app/ap/chest_map.json`
is committed; regenerate it with `.venv/bin/python server/tools/build_chestmap.py /path/to/JA_1.0.sfc` only if you
move to a different Archipelago version (it maps Archipelago's chest numbers to zelda3's).

### Changing zelda3

`./scripts_build_web.sh` rebuilds `build/z3` from `vendor/zelda3` plus the patch, then compiles. To work on the
game code: edit files in `build/z3`, compile with `BALTTP_KEEP_SRC=1 ./scripts_build_web.sh`, and when happy run
`./scripts_save_patch.sh` to turn your edits back into `web/zelda3-rando.patch`. The game-side randomizer code
(`web/rando.c`) is ordinary source and is edited in place.

## Run

```bash
cd server && ../.venv/bin/uvicorn app.main:app --port 8000
```

On first start the server prints a one-time invite code (also in `server/data/bootstrap-invite.txt`).
Open `http://localhost:8000/#/join/<code>`: the first profile becomes the admin. From the **Games** page
anyone can create single-use invite links (non-admins are capped at 5 open invites).

Profiles are passwordless: the browser keeps a secret token, and **Profile -> Copy sign-in link** signs you in
on another device. Over the internet you need HTTPS (the Gamepad API and WebRTC require a secure context).

Admins also get a **Test room** button on the Games page: a room with cheat tools (all items, walk through walls,
drop a heart piece) and a new file that skips the intro, for trying things out.

## Hosting with Docker (and a Cloudflare Tunnel)

A small always-on machine (a Raspberry Pi 4 with a 64-bit OS is enough) handles a party-sized room: the game runs in
the players' browsers, the server only serves files, relays messages and runs the seed generator (a few seconds per start).

The game build and the assets are not in the repo, so build them on your own machine (the two steps in *One-time setup*) and
copy them over; the server only serves them.

On the server:

```bash
curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker $USER   # once, then log in again
git clone --recurse-submodules https://github.com/francistb/balttp.git && cd balttp
mkdir -p data
# from your machine, in your balttp folder:
#   scp server/data/zelda3_assets.dat user@your-server:balttp/data/
#   scp client/zelda3.js client/zelda3.wasm client/zelda3.data user@your-server:balttp/client/
cp .env.example .env            # fill in TUNNEL_TOKEN (below)
docker compose up -d --build
docker compose logs balttp      # prints the first-run invite code; also in data/bootstrap-invite.txt
```

The image contains the game build but not the assets; those stay in `./data`. Tunnel: in Cloudflare Zero Trust, Networks > Tunnels,
create a tunnel, copy its token into `.env`, and add a public hostname (for example `alttp.example.com`) pointing to
`http://balttp:8000`. WebSockets work through it as is. Sign up with the first-run invite **before** sharing the URL:
that profile becomes the admin.

Players behind strict NATs may not see each other's video without a relay. Run one with
`docker compose --profile turn up -d` after setting `TURN_SECRET` and `TURN_URL` in `.env`. It needs UDP 3478 and
49160-49200 forwarded to the server and a DNS-only (not proxied) record, because the tunnel carries only HTTP.

Data lives in `./data` (database, saves, assets): back that folder up. Update with `git pull --recurse-submodules`,
then `docker compose up -d --build`. Set `BALTTP_PORT` to move the local-only port 8000. The TURN relay container has not been tried on a real network yet.

## What's in the site

- **Games** (`#/`): your rooms, resume or switch between them, create or join, invite friends.
- **Room** (`#/r/CODE`): lobby with per-player Archipelago options, then the game with a side panel:
  **Tracker** (inventory, dungeon items, prizes and chests, read from the game's memory), **Players**,
  **Log**, and **Spoiler** (host only, with .txt download). Other players' screens appear as small live
  video feeds under your own.
- **TV** (`#/tv/CODE/TOKEN`): the host copies a view-only link from the lobby; it shows every player's live
  screen, inventory and progress on a wall display without logging in.
- **Profile** (`#/profile`): name, ROM check, video sharing, gameplay toggles, keyboard and controller
  remapping. Preferences, including your lobby options, follow you into every room.

Only one game can run per page (the engine cannot be unloaded), so switching games reloads the page after
flushing your save.

**Adding players who are offline.** In the lobby the host can pick any existing player and add them to the game. They start from their saved options (the host can edit them with the Options button), see the game in their list, and just press Play when they get there.

**Continuing on another device.** The game's save file is backed up to the server a few seconds after it changes (and when you leave the room). Opening the room on another browser or device downloads the newest copy before the game starts. If two devices diverge, you are asked which one to keep.

**Stats and admin.** Each room has a Stats page (link in the side panel): checks over time, pace per area, items sent and received, who found what. Admins get an Admin page for players, games and invites.

## Video

Players send their canvas to each other over WebRTC (a small mesh; signalling uses the room WebSocket). STUN is
Google's by default. Players behind strict NATs need a TURN relay: run coturn and set `TURN_URL`
(comma-separated URLs) and `TURN_SECRET` (its `static-auth-secret`) before starting the server; short-lived
credentials are issued automatically. `STUN_URL` overrides the default STUN server.

## How it fits together

- `web/rando.c` hooks chest opens, ground pickups, NPC gifts and item delivery in zelda3; `web/zelda3-rando.patch`
  holds the matching edits inside zelda3's own code. Items without a vanilla id (progressive
  items, magic and capacity upgrades) are resolved against the save when given.
- `server/app/ap/worker.py` runs Archipelago headless in a subprocess with a zelda3-compatible profile:
  standard mode, vanilla entrances, no key drops, dungeon items kept in their own dungeon, and every location the game
  cannot redirect excluded (the game gives its vanilla item there). Vanilla boss prizes are pre-placed because the
  engine cannot move them. `generate.py` rejects any seed that puts a dungeon item outside its dungeon.
- `server/app/ap/tables.py` translates Archipelago item names to zelda3 ids; `options.py` is the per-player
  option set offered in the lobby.
- `server/app/`: `db.py` (SQLite), `profiles.py` (invites, auth, preferences), `rooms.py`, `realtime.py`
  (WebSocket hub), `main.py` (API).
- `client/js/`: ES modules, no build step. `engine.js` wraps the WASM, `gamepad.js` turns pad input into the
  keypresses the profile's keymap expects, `tracker.js` decodes the save area, `video.js` is the WebRTC mesh.

## Tests

```bash
cd server && ../.venv/bin/python tests/test_flow.py
```

## Limits

Chests are randomized (163 of 168; the Sanctuary stays vanilla), plus 19 NPC gifts and minigames (smith, library, Sahasrahla, Old Man,
Master Sword pedestal, Link's Uncle and others), the 10 boss heart containers, 17 of the 24 heart pieces (the other 6 are chests), the Ether and Bombos tablets, the Flute spot and three torch and cage keys, each group with a lobby
option. Link's Uncle always has a sword unless you choose "any weapon". Other ground items, pots, enemy drops and shops stay vanilla. Entrance, enemy, boss and shop shuffles are not possible in this engine. The `easy` item
pool is not offered because it leaves too little filler for the excluded locations.

## Credits and licenses

- [zelda3](https://github.com/snesrev/zelda3) by snesrev and contributors (MIT) is the game engine.
- [Archipelago](https://github.com/ArchipelagoMW/Archipelago) (MIT) provides the randomizer logic and generator.
- No Nintendo ROM, graphics or text is included in this repository, and neither is the compiled game. You supply the
  ROM and build the game; the extracted assets stay on your server.
- Notices for the software that ends up in a built copy are in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
- The balttp code itself is MIT licensed, see [LICENSE](LICENSE). The two projects above keep their own licenses.

