// Test-room helpers: write straight into the running game's memory. Only offered in rooms created as test rooms.
const poke = (M, addr, v) => M._rando_poke(addr, v);

export function giveEverything(M) {
  const set = {
    0xF340: 3, 0xF341: 2, 0xF342: 1, 0xF343: 20, 0xF344: 2, 0xF345: 1, 0xF346: 1, 0xF347: 1, 0xF348: 1, 0xF349: 1,
    0xF34A: 1, 0xF34B: 1, 0xF34C: 3, 0xF34D: 1, 0xF34E: 1, 0xF34F: 1, 0xF350: 1, 0xF351: 1, 0xF352: 1, 0xF353: 2,
    0xF354: 2, 0xF355: 1, 0xF356: 1, 0xF357: 1, 0xF359: 3, 0xF35A: 3, 0xF35B: 2, 0xF35C: 2, 0xF35D: 2,
    0xF36C: 0xA0, 0xF36D: 0xA0, 0xF36E: 0x80, 0xF370: 50, 0xF371: 70, 0xF377: 70, 0xF37B: 1,
  };
  for (const [a, v] of Object.entries(set)) poke(M, +a, v);
  poke(M, 0xF379, M._rando_peek(0xF379) | 0x06); // ability flags: the dash is tied to these, not to the boots item
  poke(M, 0xF360, 999 & 0xff); poke(M, 0xF361, 999 >> 8);
}

export const toggleWalls = M => { const on = M._rando_peek(0x37F) ^ 1; poke(M, 0x37F, on); return !!on; };
export const refillHealth = M => { poke(M, 0xF372, 0xA0); poke(M, 0xF373, 0x80); };

export const spawnHeart = M => M._rando_spawn_heart?.();
