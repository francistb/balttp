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

## Differences from the randomizer's base patch
Compared against part of z3randomizer (not Archipelago's fork, not all files). Done: flute/shovel and mushroom/powder are
both kept (A on the slot swaps), Light World restart without the mirror, ammo refill during the standard escape.
- Not seen in play: a real save and quit, the witch hand-over with both items, the one-off flute, mushroom and powder
  spots.
- Great fairies still make the vanilla trades (the Pyramid Fairy can give silver arrows and the golden sword).
- Swamp Palace water reset rules, bunny state after Agahnim without the Moon Pearl, and a death in a Dark World dungeon
  before Agahnim are not handled or checked.
- Not read: the patch's item, boots, event and flipper code.

## Seed options and game extras
- "Crystals needed to open Ganon's Tower" reaches the game and the generator, but the tower opening with fewer crystals
  has not been seen in play. Ganon's own crystal count has no check in the engine (only the silver arrows matter), so
  only the generator's default (7) applies; enforcing less means gating the silver-arrow damage in `Sprite_D6_Ganon`.
- Other win conditions (a goal other than Ganon) are not started.
- Game mode "Open" is in (lobby option; new files start at the spawn menu with Zelda rescued, the uncle waits in the secret
  passage). Seen working: seed generation, the menu, starting in the house, the uncle's sprite in the passage. Not seen:
  the uncle's gift itself (the change that keeps the story at "Zelda rescued" instead of resetting it) and a full game.
- Medallion shuffle (lobby option, off by default; vanilla is Ether for Misery Mire and Turtle Rock Quake): the seed's
  required medallions reach the game, the tracker shows "needs X" next to the two dungeons, and a medallion icon is drawn
  over the carved slab at each entrance (Archipelago swaps the ROM's symbol graphics; the engine's copy is not editable
  per seed, so the icon is a sprite on top). Checked in play: each medallion opens only the entrance that wants it, and
  the Bombos icon on both slabs. Not looked at: how the icon sits at the screen edges
  and in widescreen, and a full game with shuffled medallions.
- Death Link (lobby option) is in, tested with a scripted second player. Not tried: a real two-browser game, and a
  death while falling, in a cutscene or with a fairy in a bottle (the kill waits up to 15 seconds for Link to be free).
- Game progress (Games page) counts a player's goal when the game enters the Triforce room (module 0x19); that trigger
  has not been seen in play yet.
- Stats page: time spent online per player is not covered.

## Play experience
- Save backup: untested are the "two diverged copies" dialog, a real in-game save uploading, and the upload on closing
  the tab.
- Phone play: the fullscreen button (⛶) fills the screen and shows on-screen buttons (d-pad, A/B/X/Y, L/R, Select/Start,
  sent as the profile's keymap keys). Seen with scripted touches in a phone-sized pane only: not tried on a real phone
  (iPhone uses a CSS fill, no real fullscreen; landscape lock is Android-only), and the buttons are fixed in place.
- Widescreen: other screen wipes (entering or leaving a dungeon) may still be 4:3. Side-door and up/down dungeon
  transitions and left/right overworld screen scrolls are handled; overworld up/down scrolls, mirror warps and mosaic
  transitions are not looked at.

## Admin page
- Not done: editing a player's preferences. Promoting and demoting admins and marking a ROM verified are in (tested on the server; the buttons not clicked through).

## Deployment
- The TURN relay profile (`docker compose --profile turn`) is written but untested on a real network.
- No rate limiting on seed generation: an invited player can keep a small host busy. Back up `./data` now and then.
