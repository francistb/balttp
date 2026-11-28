# Next up

## Randomization depth (items only, no entrance shuffle)
- Never seen in play: Chest Game (second chest of a paid play holds the seeded item), the two Generous Guy gifts, the
  three torch and cage keys (Desert Palace torch, Tower of Hera basement cage, Ganon's Tower Bob's torch), the Magic Bat,
  and the other NPC, boss and tablet hooks. Only Cave 45, Graveyard Cave, the Digging Game and the red-rupee icon at a
  heart piece spot are confirmed. Test with an admin "Test room" (Tools tab: walk through walls, drop a heart piece).
  Known gap: the castle front door stays closed in that quick start.
- Ground pickup icons were only checked with the Hookshot; boots, rods, bottles, mails etc. not individually looked at.
  Swords and shields keep a recoloured heart piece.
- Left vanilla on purpose (Archipelago only randomizes them through options we keep off): shops (`shop_item_slots`),
  pots and bushes with items (`pot_shuffle`), and the 33 key drops (`key_drop_shuffle`). Doing them means hooking the
  shop buy flow, the secret-item spawner (`kOverworldSecrets` / dungeon secrets) and the key-drop sprite code.

## Seed options and game extras
- "Crystals needed to open Ganon's Tower" reaches the game and the generator, but the tower opening with fewer crystals
  has not been seen in play. Ganon's own crystal count has no check in the engine (only the silver arrows matter), so
  only the generator's default (7) applies; enforcing less means gating the silver-arrow damage in `Sprite_D6_Ganon`.
- Other win conditions (a goal other than Ganon) are not started.
- Game mode "Open" (start at Link's house or the Sanctuary, no need to rescue Zelda; the generator's `mode` option). The
  test-room quick start (`QuickStart` in `web/rando.c`) already skips the intro; Open would be that without the full
  kit, with the uncle's item given at the start and his location counted as checked. Needs a look at how Archipelago
  treats the uncle's location in Open.
- Medallion shuffle: the generator now pins Misery Mire to Ether and Turtle Rock to Quake because the engine only knows
  those. Offering Archipelago's random choice needs an engine patch that reads the required medallion per seed
  (the seed's `required_medallions` would have to reach the game) plus a lobby option.
- Death Link (lobby option, off by default): the browser reports Link dying, the server relays it to the players whose
  game is running (the "playing now" presence), their game kills Link once he is free. Needs a guard against deaths
  bouncing back and forth and a cooldown.
- Game progress (Games page) counts a player's goal when the game enters the Triforce room (module 0x19); that trigger
  has not been seen in play yet.
- Stats page: time spent online per player is not covered.

## Play experience
- Save backup: untested are the "two diverged copies" dialog, a real in-game save uploading, and the upload on closing
  the tab.
- Widescreen: other screen wipes (entering or leaving a dungeon) may still be 4:3. Side-door and up/down dungeon
  transitions and left/right overworld screen scrolls are handled; overworld up/down scrolls, mirror warps and mosaic
  transitions are not looked at.

## Admin page
- Not done: promoting or demoting admins, and editing a player's preferences.

## Deployment
- The TURN relay profile (`docker compose --profile turn`) is written but untested on a real network.
- No rate limiting on seed generation: an invited player can keep a small host busy. Back up `./data` now and then.
