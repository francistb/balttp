# Next up

## Randomization depth (items only, no entrance shuffle)
Done so far (each behind its own lobby option, all on by default): 19 NPC gifts and minigames (smith, library, Sahasrahla,
Old Man, Master Sword pedestal, Link's Uncle, King Zora, Potion Shop, Magic Bat, Purple Chest, Chest Game, the two Generous
Guys...), 10 boss heart containers, 17 heart pieces (the other 6 are chests, already randomized), the Ether and Bombos
tablets, the Flute spot and the three torch and cage keys. Link's
Uncle has its own option: "always a sword" (default) or Archipelago's own pick of a starting weapon (a bow, bombs or a
rod can end up there).
- Confirmed in the game: Cave 45, Graveyard Cave, Digging Game (drops on the 25th dig), and the red-rupee icon at a
  heart piece spot. Everything else listed above is untested in play. Test with an admin "Test room" (hub button): new
  file there starts with a full kit and offers Sanctuary / Mountain Cave as starting points (no intro), the Tools tab has
  walk-through-walls and "Drop a heart piece next to me". Known gap: the castle front door stays closed in that quick start.
- Ground pickup icons: done. A redirected heart piece / boss drop spot draws the item the seed put there: the few with a
  pickup sprite (rupees, bombs, arrows, keys, small heart, magic jar, fairy, mushroom) use it, every other item uses its
  art from the item-received animation (seen with the Hookshot). Other players' items show the Book of Mudora as a "gift"
  marker. Swords and shields keep a recoloured heart piece (their art lives in Link's own gear tiles). Only checked with
  the Hookshot; boots, rods, bottles, mails etc. not individually looked at.
- Hooked but never seen in play (all new): Chest Game (as in Archipelago, the second chest of a paid play holds the seeded
  item, once; the original heart piece prize is taken out of the random pool), the two Generous Guy gifts, and the three torch and cage keys (Desert Palace torch, Tower
  of Hera basement cage, Ganon's Tower Bob's torch; "bonk keys" in the game, drawn as the item they hold). That is every non-shop, non-key-drop location Archipelago has by
  default. The Magic Bat is hooked too and also never seen.
- Categories Archipelago only randomizes through options we keep off (so they stay vanilla on purpose): shops (37 slots,
  `shop_item_slots`), pots and bushes with items (`pot_shuffle`), and the 33 key drops carried by guards, rats and
  pots in dungeons (`key_drop_shuffle`). Doing them means hooking the shop buy flow, the secret-item spawner
  (`kOverworldSecrets` / dungeon secrets) and the key-drop sprite code.
- Fixed on the way: King Zora's flippers and the Catfish's medallion share one sprite; the hook now tells them apart
  (before, the flippers would have handed out the Catfish's item).
- How it works: each is a `Rando_ChestOpened(id, vanilla_item)` call in zelda3's code plus an entry in
  `server/app/ap/tables.py` (`NPC_IDS`, `BOSS_IDS`, `HEART_IDS`, `GROUND_IDS`), a lobby option in `options.py`, and for
  sprites that share code (hearts, bosses, milestone items) a lookup in `web/rando.c`.

## Seed options and game extras
- Done: lobby option "Crystals needed to open Ganon's Tower" (0-7, default 7). The value reaches the game and the generator, but the tower opening with fewer crystals has not been seen in the game yet.
- Ganon's own crystal count: the engine has no such check (Ganon only needs the silver arrows), so only the generator's default (7) applies. Enforcing a lower number means gating the silver-arrow damage on Ganon in `Sprite_D6_Ganon`.
- Other win conditions (e.g. a goal other than Ganon) are not started.
- Done: game stats page (`#/stats/CODE`, linked from the room's side panel): checks over time per player, pace per area, items sent and received between players, who found what, game length. Needs games started after this change (older ones have no event history). Not covered: time spent online per player.

## Play experience
- Done: save backup to the server so a game can continue on another device (`client/js/savesync.js`, `/api/rooms/CODE/save`), and items received from other players are counted inside the game's own save so an unsaved item is handed out again. Untested: the "two diverged copies" dialog, a real in-game save uploading, and the upload on closing the tab.
- Widescreen: the HUD is spread to the edges in play, messages, potions, game over and the death iris. Other screen wipes (entering or leaving a dungeon) may still be 4:3.
- Done: the lobby player picker (host adds offline players with their saved options).

## Admin page
- Done: `#/admin` for admins (players: rename, reset ROM check, remove; games: open, stats, delete; invites: list, create, revoke) on `/api/admin/*`, covered by `server/tests/test_flow.py`. Removing a player keeps their name in finished games. Not done: promoting or demoting admins, and editing a player's preferences.

## Deployment leftovers
- Docker image builds and generates seeds on arm64; the tunnel container and TURN profile are written but untested.
- README section for Pi setup (copy `data/zelda3_assets.dat`, `.env` with `TUNNEL_TOKEN`, `docker compose up -d`).
