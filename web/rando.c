#include <emscripten.h>
#include <string.h>
#include "src/types.h"
#include "src/variables.h"
#include "src/player.h"
#include "src/ending.h"
#include "snes/ppu.h"
#include "src/zelda_rtl.h"
#include "src/messaging.h"
#include "src/select_file.h"
#include "src/load_gfx.h"

enum { kMaxLocations = 512, kQueueSize = 64, kForeignPlaceholder = 0x35 };

// Pseudo item ids (>= 0x80) are resolved against the current save when the item is given.
// Keep in sync with server/app/ap/tables.py.
enum {
  kProgSword = 0x80, kProgShield, kProgMail, kProgGlove, kProgBow, kMagicHalf, kMagicQuarter,
  kBombCap5, kBombCap10, kBombCap50, kArrowCap5, kArrowCap10, kArrowCap70, kRupoor,
};

enum {
  kSramSword = 0xF359, kSramShield = 0xF35A, kSramMail = 0xF35B, kSramGlove = 0xF354, kSramBow = 0xF340,
  kSramRupeeGoal = 0xF360, kSramBombCap = 0xF370, kSramArrowCap = 0xF371, kSramMagic = 0xF36E,
  kSramMagicUpgrade = 0xF37B,
};

int Rando_Seeded(int loc);

static bool g_enabled;
static uint8 g_item[kMaxLocations];
static uint8 g_foreign[kMaxLocations];
static uint8 g_queue[kQueueSize];
static int g_queue_idx[kQueueSize];
static int g_queue_len;

// How many entries of the player's inbox this save file has already been given. Kept inside the save area (0xF4F0) so it is
// saved and lost together with the items themselves: an item received but never saved is handed out again next time.
#define RECEIVED_COUNT (*(uint16 *)(g_ram + 0xF4F0))

EM_JS(void, js_location_checked, (int loc), {
  if (Module.onLocationChecked) Module.onLocationChecked(loc);
});

EM_JS(void, js_goal_reached, (void), {
  if (Module.onGoal) Module.onGoal();
});

static int g_goal_sent;

EMSCRIPTEN_KEEPALIVE void rando_reset(int enabled) {
  g_goal_sent = 0;
  g_enabled = enabled;
  memset(g_item, 0xff, sizeof(g_item));
  memset(g_foreign, 0, sizeof(g_foreign));
  g_queue_len = 0;
}

EMSCRIPTEN_KEEPALIVE void rando_set_location(int loc, int item, int foreign) {
  if (loc < 0 || loc >= kMaxLocations) return;
  g_item[loc] = item;
  g_foreign[loc] = foreign;
}

EMSCRIPTEN_KEEPALIVE int rando_give(int item) {
  if (g_queue_len >= kQueueSize) return 0;
  g_queue_idx[g_queue_len] = -1;
  g_queue[g_queue_len++] = item;
  return 1;
}

// Hands out inbox entry `idx` unless this save already has it or it is already waiting. Returns 0 only if the queue is full.
EMSCRIPTEN_KEEPALIVE int rando_give_idx(int item, int idx) {
  if (idx < RECEIVED_COUNT) return 1;
  for (int i = 0; i < g_queue_len; i++)
    if (g_queue_idx[i] == idx) return 1;
  if (g_queue_len >= kQueueSize) return 0;
  g_queue_idx[g_queue_len] = idx;
  g_queue[g_queue_len++] = item;
  return 1;
}

EMSCRIPTEN_KEEPALIVE int rando_received(void) { return RECEIVED_COUNT; }

// Saves made before the counter existed have none (0xF4F2 not set): the page passes in what it had tracked itself.
EMSCRIPTEN_KEEPALIVE void rando_set_received(int n) {
  RECEIVED_COUNT = n;
  g_ram[0xF4F2] = 0xB7;
}
EMSCRIPTEN_KEEPALIVE int rando_queue_len(void) { return g_queue_len; }

// Read-only window into game memory, for tests and the tracker.
EMSCRIPTEN_KEEPALIVE int rando_peek(int addr) {
  return addr >= 0 && addr < 0x20000 ? g_ram[addr] : -1;
}

EMSCRIPTEN_KEEPALIVE void rando_poke(int addr, int value) {
  if (addr >= 0 && addr < 0x20000) g_ram[addr] = value;
}

// Read-only views of the game's video memory and palette. The page uses them to draw item icons
// from the player's own running game, so no game art ever leaves the browser.
EMSCRIPTEN_KEEPALIVE uint16 *rando_vram(void) { return g_zenv.ppu->vram; }
EMSCRIPTEN_KEEPALIVE uint16 *rando_cgram(void) { return g_zenv.ppu->cgram; }
EMSCRIPTEN_KEEPALIVE int rando_bg3_chr(void) { return g_zenv.ppu->bgLayer[2].tileAdr; }

static void RaiseCapacity(int addr, int amount, int max) {
  int v = g_ram[addr] + amount;
  g_ram[addr] = v > max ? max : v;
}

// Turns a pseudo id into a vanilla id the game's own item code understands. Items without a
// vanilla equivalent are applied directly to the save, and a lookalike id is returned for the
// pickup animation.
static uint8 Resolve(uint8 id) {
  switch (id) {
  case kProgSword: {
    uint8 l = g_ram[kSramSword];  // 0xFF means no sword yet
    return l == 0 || l == 0xff ? 0x49 : l >= 4 ? 3 : l;
  }
  case kProgShield: { uint8 l = g_ram[kSramShield]; return l == 0 ? 4 : l == 1 ? 5 : 6; }
  case kProgMail: return g_ram[kSramMail] == 0 ? 0x22 : 0x23;
  case kProgGlove: return g_ram[kSramGlove] == 0 ? 0x1b : 0x1c;
  case kProgBow: return g_ram[kSramBow] == 0 ? 0x0b : 0x3b;
  case kMagicHalf:
  case kMagicQuarter: {
    uint8 want = id == kMagicHalf ? 1 : 2;
    if (g_ram[kSramMagicUpgrade] < want) g_ram[kSramMagicUpgrade] = want;
    g_ram[kSramMagic] = 0x80;
    return 0x45;
  }
  case kBombCap5: RaiseCapacity(kSramBombCap, 5, 40); return 0x27;
  case kBombCap10: RaiseCapacity(kSramBombCap, 10, 40); return 0x27;
  case kBombCap50: g_ram[kSramBombCap] = 40; return 0x27;
  case kArrowCap5: RaiseCapacity(kSramArrowCap, 5, 40); return 0x43;
  case kArrowCap10: RaiseCapacity(kSramArrowCap, 10, 40); return 0x43;
  case kArrowCap70: g_ram[kSramArrowCap] = 40; return 0x43;
  case kRupoor: {
    // the proxy rupee below adds 1, so take 11 for a net loss of 10
    uint16 r = *(uint16 *)&g_ram[kSramRupeeGoal];
    *(uint16 *)&g_ram[kSramRupeeGoal] = r > 11 ? r - 11 : 0;
    return 0x34;
  }
  }
  return id;
}

uint8 Rando_ChestOpened(int loc, uint8 orig) {
  if (loc < 0 || loc >= kMaxLocations) return orig;
  js_location_checked(loc);
  if (!g_enabled) return orig;
  if (g_foreign[loc]) return kForeignPlaceholder;
  return g_item[loc] != 0xff ? Resolve(g_item[loc]) : orig;
}

// Boss heart containers: the boss room identifies the dungeon (ids match NPC_IDS' neighbours in tables.py).
static const struct { uint16 room; int loc; } kBossRooms[] = {
  {200, 320}, {51, 321}, {7, 322}, {90, 323}, {6, 324}, {41, 325}, {172, 326}, {222, 327}, {144, 328}, {164, 329},
};

uint8 Rando_BossDrop(uint8 orig) {
  for (unsigned i = 0; i < sizeof(kBossRooms) / sizeof(kBossRooms[0]); i++)
    if (kBossRooms[i].room == dungeon_room_index) return Rando_ChestOpened(kBossRooms[i].loc, orig);
  return orig;
}

// Heart piece sprites: the overworld screen or cave room says which location this is (ids match HEART_IDS in
// server/app/ap/tables.py). Returns -1 when the seed does not redirect it, so the game keeps its own behavior.
// Cave 45 and the Graveyard Cave share room 283; the sprite's layer bit (x high byte) tells the two hearts apart:
// the upper one is Cave 45, the lower one the Graveyard Cave (confirmed for Cave 45 by playing it).
static const struct { uint8 screen; int loc; } kHeartScreens[] = {
  {40, 340}, {48, 341}, {53, 342}, {3, 343}, {5, 344}, {74, 345}, {91, 346}, {129, 347}, {59, 348}, {104, 354},
};
static const struct { uint16 room; int loc; } kHeartRooms[] = {
  {225, 349}, {226, 350}, {234, 351}, {294, 352}, {295, 353},
};

int Rando_HeartPieceLoc(int x_hi) {
  if (!g_enabled) return -1;
  int loc = -1;
  if (!player_is_indoors) {
    for (unsigned i = 0; i < sizeof(kHeartScreens) / sizeof(kHeartScreens[0]); i++)
      if (kHeartScreens[i].screen == (overworld_screen_index & 0xff)) loc = kHeartScreens[i].loc;
  } else {
    for (unsigned i = 0; i < sizeof(kHeartRooms) / sizeof(kHeartRooms[0]); i++)
      if (kHeartRooms[i].room == dungeon_room_index) loc = kHeartRooms[i].loc;
    if (dungeon_room_index == 283) loc = (x_hi & 1) ? 356 : 355;
  }
  return loc >= 0 && g_item[loc] != 0xff ? loc : -1;
}

// Digging game: with the heart piece spot randomized, the prize appears on the Nth dig instead of by chance.
// Returns 1 when it is due now, 2 when the seed controls it but it is not due yet, 0 for vanilla behavior.
enum { kDigPrizeAt = 25 };
int Rando_DigPrize(int digs, int given) {
  if (!g_enabled || g_item[354] == 0xff) return 0;
  return !given && digs >= kDigPrizeAt ? 1 : 2;
}

// The two "Generous Guy" gift rooms (Mini Moldorm Cave 0x123, Hype Cave 0x11e).
int Rando_GiftLoc(void) {
  return dungeon_room_index == 0x123 ? 334 : dungeon_room_index == 0x11e ? 335 : -1;
}

// The torch and cage keys are "bonk keys": the Desert Palace torch (room 0x73), the Tower of Hera basement cage (0x87)
// and Ganon's Tower "Bob's torch" (0x8c). -1 when the room has none or the seed does not redirect it.
int Rando_KeyDropLoc(void) {
  int loc = dungeon_room_index == 0x73 ? 331 : dungeon_room_index == 0x87 ? 332 : dungeon_room_index == 0x8c ? 333 : -1;
  return Rando_Seeded(loc) ? loc : -1;
}

int Rando_Seeded(int loc) { return g_enabled && loc >= 0 && loc < kMaxLocations && g_item[loc] != 0xff; }

// The Ether and Bombos tablets hand their medallion over through the generic milestone item pickup.
uint8 Rando_Milestone(uint8 item) {
  if (item == 0x10) return Rando_ChestOpened(316, item);
  if (item == 0x0f) return Rando_ChestOpened(317, item);
  return item;
}

// Ground-pickup art for the item a seeded spot holds. Returns a sprite type (0xd8-0xea), -1 to keep the original art,
// or -2 for "an item that has no pickup sprite" (drawn as a recoloured heart piece).
int Rando_GroundIcon(int loc) {
  if (!Rando_Seeded(loc)) return -1;
  if (g_foreign[loc]) return -2;
  switch (g_item[loc]) {
    case 0x17: case 0x3e: return -1;                    // the real thing
    case 0x34: return 0xd9;                             // rupees: green, blue, red
    case 0x35: return 0xda;
    case 0x36: case 0x40: case 0x41: case 0x46: return 0xdb;
    case 0x42: return 0xd8;                             // small heart
    case 0x27: return 0xdc;                             // bombs
    case 0x28: return 0xdd;
    case 0x31: return 0xde;
    case 0x45: return 0xdf;                             // magic jar
    case 0x43: return 0xe1;                             // arrows
    case 0x44: return 0xe2;
    case 0x3d: return 0xe3;                             // fairy
    case 0x24: return 0xe4;                             // small key
    case 0x32: return 0xe5;                             // big key
    case 0x29: return 0xe7;                             // mushroom
    default: return -2;
  }
}

// The item whose art stands in for a spot's item when no pickup sprite exists for it. Other players' items get the
// Book of Mudora as a "gift" marker instead of their real art, so a spot does not pass for a teammate's item.
int Rando_GroundArtItem(int loc) {
  if (!Rando_Seeded(loc)) return -1;
  if (g_foreign[loc]) return 0x1d;
  return Resolve(g_item[loc]);
}

int Rando_BossLoc(void) {
  for (unsigned i = 0; i < sizeof(kBossRooms) / sizeof(kBossRooms[0]); i++)
    if (kBossRooms[i].room == dungeon_room_index) return kBossRooms[i].loc;
  return -1;
}

static bool LinkIsFree(void) {
  return (main_module_index == 7 || main_module_index == 9) && submodule_index == 0 &&
         link_player_handler_state == kPlayerState_Ground && item_receipt_method == 0 &&
         link_auxiliary_state == 0 && link_incapacitated_timer == 0;
}

// Ganon's Tower opens once this many crystals are collected (7 in the original game).
static int g_gt_crystals = 7;
EMSCRIPTEN_KEEPALIVE void rando_set_gt_crystals(int n) { g_gt_crystals = n < 0 ? 0 : n > 7 ? 7 : n; }

EMSCRIPTEN_KEEPALIVE int rando_gt_crystals(void) { return g_gt_crystals; }

int Rando_GtCrystalsMet(void) {
  int have = 0;
  for (int bit = 0; bit < 7; bit++) have += (link_has_crystals >> bit) & 1;
  return have >= g_gt_crystals;
}

void Rando_SpawnTestHeart(void);
EMSCRIPTEN_KEEPALIVE void rando_spawn_heart(void) { Rando_SpawnTestHeart(); }

// Test rooms: a brand-new file starts as if the intro was done (Zelda rescued, so the game offers the Sanctuary as a
// starting point) and with a full kit.
static int g_quickstart;
EMSCRIPTEN_KEEPALIVE void rando_quickstart(int on) { g_quickstart = on; }

// Personal settings. Beep: how many times slower the low-health beep is (0 = off). Menu: item menu scroll steps per frame
// (the menu is 29 steps tall, so 29 is instant).
static int g_beep_mult = 1, g_menu_steps = 1;
EMSCRIPTEN_KEEPALIVE void rando_set_beep(int mult) { g_beep_mult = mult < 0 ? 1 : mult; }
EMSCRIPTEN_KEEPALIVE void rando_set_menu(int steps) { g_menu_steps = steps < 1 ? 1 : steps; }
int Rando_BeepFrames(void) { return 32 * g_beep_mult; }
int Rando_MenuSteps(void) { return g_menu_steps; }

static void QuickStart(void) {
  static const struct { uint16 addr; uint8 value; } kKit[] = {
    {0xF340, 3}, {0xF341, 2}, {0xF342, 1}, {0xF343, 20}, {0xF344, 2}, {0xF345, 1}, {0xF346, 1}, {0xF347, 1},
    {0xF348, 1}, {0xF349, 1}, {0xF34A, 1}, {0xF34B, 1}, {0xF34C, 3}, {0xF34D, 1}, {0xF34E, 1}, {0xF34F, 1},
    {0xF350, 1}, {0xF351, 1}, {0xF352, 1}, {0xF353, 2}, {0xF354, 2}, {0xF355, 1}, {0xF356, 1}, {0xF357, 1},
    {0xF359, 3}, {0xF35A, 3}, {0xF35B, 2}, {0xF35C, 2}, {0xF35D, 2}, {0xF36C, 0xA0}, {0xF36D, 0xA0},
    {0xF36E, 0x80}, {0xF370, 50}, {0xF371, 70}, {0xF377, 70}, {0xF343, 30}, {0xF360, 0xE7}, {0xF361, 0x03},
  };
  if (main_module_index != 5 || sram_progress_indicator != 0) return;
  for (unsigned i = 0; i < sizeof(kKit) / sizeof(kKit[0]); i++) g_ram[kKit[i].addr] = kKit[i].value;
  g_ram[0xF379] |= 0x06;  // ability flags: the dash (boots) and swimming/lifting are tied to these, not to the items
  sram_progress_indicator = 2;
  // Story flags the intro would have set: the uncle already gave the sword (so he is gone from the passage), the dying
  // priest is gone, and the telepathy scene is over.
  sram_progress_flags |= 0x13;
  if (g_quickstart == 2) {  // start in the Dark World (Agahnim beaten), next to the digging game
    sram_progress_indicator = 3;
    savegame_is_darkworld = 0x40;  // the game toggles this with ^0x40 and ORs it into the screen number: it must be exactly 0x40
    save_ow_event_info[0x1b] |= 0x20;  // Agahnim 1 beaten: opens the warp on the castle tower and the castle's event overlay
  }
}

EM_JS(void, js_death, (void), {
  if (Module.onDeath) Module.onDeath();
});

// Death Link. A death is Link reaching the game over module. A kill asked for by another player waits until Link is
// free, then does exactly what lethal damage does; that death is not reported back, or two players would keep killing
// each other.
static int g_kill_wait, g_dl_quiet;
EMSCRIPTEN_KEEPALIVE void rando_death_link(void) { g_kill_wait = 900; }

static void DeathLinkTick(void) {
  static uint8 prev_module;
  if (g_dl_quiet > 0) g_dl_quiet--;
  if (main_module_index == 18 && prev_module != 18) {
    if (g_dl_quiet > 0) g_dl_quiet = 0;
    else js_death();
    g_kill_wait = 0;
  }
  prev_module = main_module_index;
  if (g_kill_wait > 0) {
    g_kill_wait--;
    if ((main_module_index == 7 || main_module_index == 9) && submodule_index == 0 && LinkIsFree() && link_health_current != 0) {
      mapbak_TM = TM_copy;
      mapbak_TS = TS_copy;
      saved_module_for_menu = main_module_index;
      main_module_index = 18;
      submodule_index = 1;
      countdown_for_blink = 0;
      link_hearts_filler = 0;
      link_health_current = 0;
      g_dl_quiet = 1000;
      g_kill_wait = 0;
    }
  }
}

// Open mode: the intro is skipped and Zelda is already rescued, so a new file starts with the game offering Link's house
// or the Sanctuary. The uncle is still in the secret passage with his item (his scene in the house is gone), and giving
// it must not put the story back to "uncle met" (see Uncle_InPassage).
// Medallions that open Misery Mire (0) and Turtle Rock (1): 1 Bombos, 2 Ether, 3 Quake. Vanilla is Ether and Quake.
static int g_medallion[2] = {2, 3};
EMSCRIPTEN_KEEPALIVE void rando_set_medallions(int mire, int turtle) { g_medallion[0] = mire; g_medallion[1] = turtle; }
int Rando_MedallionNeeded(int dungeon) { return g_medallion[dungeon]; }

static int g_open;
EMSCRIPTEN_KEEPALIVE void rando_set_open(int on) { g_open = on; }

static void OpenStart(void) {
  if (main_module_index != 5 || sram_progress_indicator != 0) return;
  sram_progress_indicator = 2;
  sram_progress_flags |= 0x12;  // the uncle's scene in the house is over, and the priest is gone
}

// The intro animation plays unseen (the main loop skips drawing) until the title screen is up.
int Rando_FastForward(void) { return main_module_index == 0 && submodule_index < 8; }

// There is one save per player and room, so Start on the title screen skips the file select and the naming screen: it
// loads the first used file, or creates one named after the player.
static uint16 g_name[6] = {0xa9, 0xa9, 0xa9, 0xa9, 0xa9, 0xa9};
static int g_name_len;
// Called once per character of the player's name, after rando_set_name(0) cleared it.
EMSCRIPTEN_KEEPALIVE void rando_set_name(int c) {
  if (!c) { g_name_len = 0; for (int i = 0; i < 6; i++) g_name[i] = 0xa9; g_name[0] = 0; return; }
  if (g_name_len >= 6) return;
  int code = -1;
  if (c == 'I' || c == 'l') code = 0x5f;  // the font draws these as their own narrow glyph
  else if (c == 'i') code = 0x60;
  else if (c >= 'A' && c <= 'Z') code = c - 'A';
  else if (c >= 'a' && c <= 'z') code = 0x1a + c - 'a';
  else if (c >= '0' && c <= '9') code = 0x76 + c - '0';
  else if (c == ' ' && g_name_len) code = 0xa9;
  if (code < 0) return;
  if (code != 0xa9) code = (code & 0xf0) * 2 + (code & 0xf);  // the naming screen stores glyph tile numbers
  if (!g_name_len) for (int i = 0; i < 6; i++) g_name[i] = 0xa9;
  g_name[g_name_len++] = code;
}

static void AutoStartFile(void) {
  int slot = 0;
  while (slot < 3 && WORD(g_zenv.sram[slot * 0x500 + 0x3e5]) != 0x55aa) slot++;
  if (slot == 3) {
    slot = 0;
    uint8 *sram = g_zenv.sram;
    for (int i = 0; i < 6; i++) WORD(sram[kSrmOffs_Name + i * 2]) = g_name[i];
    WORD(sram[0x3e5]) = 0x55aa;
    WORD(sram[0x20c]) = 0xf000;
    WORD(sram[0x20e]) = 0xf000;
    WORD(sram[kSrmOffs_DiedCounter]) = 0xffff;
    sram[0x340 + 44] = sram[0x340 + 45] = 0x18;  // starting hearts
    sram[0x340 + 57] = 0xf8;
    Intro_FixCksum(sram);
    ZeldaWriteSram();
  }
  srm_var1 = slot * 2 + 2;
  WORD(g_ram[0]) = slot * 0x500;
  music_control = 0xf1;
  CopySaveToWRAM();
}

// The flute and the shovel share one inventory slot, as do the mushroom and the powder, and the seed logic expects to keep
// both. What is owned is remembered in an otherwise unused save byte, and A on the slot swaps between the two. The same
// byte marks the one-off spots that vanilla only closed off because you held the item.
#define OWNED g_ram[0xF38C]
enum { kOwnShovel = 1, kOwnFlute = 2, kOwnFluteActive = 4, kOwnShroom = 8, kOwnPowder = 16,
       kTakenFlute = 32, kTakenShroom = 64, kTakenPowder = 128 };

static void NoteHeld(void) {
  if (link_item_flute) OWNED |= link_item_flute == 1 ? kOwnShovel : link_item_flute == 2 ? kOwnFlute : kOwnFlute | kOwnFluteActive;
  if (link_item_mushroom) OWNED |= link_item_mushroom == 1 ? kOwnShroom : kOwnPowder;
}

// Called as an item lands. A mushroom arriving while the powder is held leaves the slot as it was, so go by the item.
void Rando_NoteItem(int item) {
  if (item == 0x13) OWNED |= kOwnShovel;
  if (item == 0x14) {
    OWNED |= kOwnFlute;
    if (OWNED & kOwnFluteActive) link_item_flute = 3;
  }
  if (item == 0x29) OWNED |= kOwnShroom;
  if (item == 0x0d) OWNED |= kOwnPowder;
}

int Rando_SwapItem(int hud_item) {
  NoteHeld();
  if (hud_item == 5 && (OWNED & kOwnShroom) && (OWNED & kOwnPowder)) {
    link_item_mushroom = link_item_mushroom == 1 ? 2 : 1;
    return 1;
  }
  if (hud_item == 13 && (OWNED & kOwnShovel) && (OWNED & kOwnFlute)) {
    link_item_flute = link_item_flute != 1 ? 1 : (OWNED & kOwnFluteActive) ? 3 : 2;
    return 1;
  }
  return 0;
}

void Rando_ShroomGiven(void) {
  OWNED &= ~kOwnShroom;
  if (OWNED & kOwnPowder) link_item_mushroom = 2;
}

static int TakenBit(int loc) { return loc == 318 ? kTakenFlute : loc == 300 ? kTakenShroom : kTakenPowder; }
void Rando_TakeSpot(int loc) { OWNED |= TakenBit(loc); }
int Rando_SpotTaken(int loc) { return (OWNED & TakenBit(loc)) != 0; }

// Standard mode: a starting weapon that runs on ammo must not run dry before the escape is over, or there is no way out.
static void EscapeRefill(void) {
  if (g_open || !g_enabled || sram_progress_indicator != 1) return;
  uint8 weapon = g_item[311];
  if ((weapon == 0x0b || weapon == 0x3b || weapon == kProgBow) && g_ram[0xF377] < 10) g_ram[0xF377] = 30;
  if ((weapon == 0x31 || weapon == kBombCap5 || weapon == kBombCap10) && g_ram[0xF343] < 3) g_ram[0xF343] = 10;
  if ((weapon == 0x07 || weapon == 0x15 || weapon == 0x18) && g_ram[0xF36E] < 0x20) g_ram[0xF36E] = 0x80;
}

void Rando_Tick(void) {
  // Module 0x19 is the Triforce room, entered when Link touches the Triforce after Ganon; 0x1A is the credits.
  if (!g_goal_sent && g_enabled && (main_module_index == 0x19 || main_module_index == 0x1a)) {
    g_goal_sent = 1;
    js_goal_reached();
  }
  if (main_module_index == 0 && submodule_index == 8) subsubmodule_index = 0xff;  // hold the title screen: no attract mode
  if (main_module_index == 1 && submodule_index == 1) AutoStartFile();
  if (g_enabled) DeathLinkTick();
  if (g_quickstart) QuickStart();
  if (g_open && !g_quickstart) OpenStart();
  if (main_module_index >= 7 && main_module_index < 20) {
    NoteHeld();
    EscapeRefill();
  }
  if (g_queue_len == 0 || !LinkIsFree()) return;
  int idx = g_queue_idx[0];
  uint8 item = Resolve(g_queue[0]);
  memmove(g_queue, g_queue + 1, --g_queue_len);
  memmove(g_queue_idx, g_queue_idx + 1, g_queue_len * sizeof(int));
  if (idx >= 0 && idx < RECEIVED_COUNT) return;  // this save got it already (loaded after the item was queued)
  if (idx >= 0) {
    RECEIVED_COUNT = idx + 1;
    g_ram[0xF4F2] = 0xB7;
  }
  item_receipt_method = 0;
  Link_ReceiveItem(item, 0);
}
