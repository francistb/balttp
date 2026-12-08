import { HUD_TILES } from './hudtiles.js';

// Item icons drawn from the player's own running game: the HUD's tile maps (hudtiles.js, numbers only) are
// decoded using the game's video memory and palette. The result lives in this browser only.
const STORE = 'balttp.romicons.v2';
let icons = {};
let version = 0;

try {
  icons = JSON.parse(localStorage.getItem(STORE) || '{}');
  if (Object.keys(icons).length) version = 1;
} catch { icons = {}; }

export const hasRomIcons = () => Object.keys(icons).length > 0;
export const iconVersion = () => version;

export function romIcon(table, state) {
  const states = HUD_TILES[table];
  if (!states) return null;
  const min = table === 'armor' ? 0 : 1;
  const i = Math.min(Math.max(state, min), states.length - 1);
  return icons[`${table}:${i}`] || null;
}

// Decodes every item icon from the live PPU state. Returns false if the HUD graphics are not loaded yet.
export function captureRomIcons(M) {
  if (!M._rando_vram || !M.HEAPU16) return false;
  const vram = M.HEAPU16, vb = M._rando_vram() >> 1, cb = M._rando_cgram() >> 1, chr = M._rando_bg3_chr();
  // The HUD palettes are loaded once gameplay starts; before that the palette is black and the art would be blank.
  let colored = 0;
  for (let i = 1; i < 32; i++) if (M.HEAPU16[cb + i]) colored++;
  if (colored < 12) return false;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d');
  const out = {};
  let opaque = 0;

  for (const [table, states] of Object.entries(HUD_TILES)) {
    states.forEach((words, si) => {
      if (si === 0 && table !== 'armor') return; // state 0 is the empty item box
      const img = ctx.createImageData(16, 16);
      words.forEach((word, ti) => {
        const tile = word & 0x3ff, pal = (word >> 10) & 7, hflip = word & 0x4000, vflip = word & 0x8000;
        const ox = (ti & 1) * 8, oy = (ti >> 1) * 8;
        for (let y = 0; y < 8; y++) {
          const row = vram[vb + ((chr + tile * 8 + y) & 0x7fff)];
          const lo = row & 0xff, hi = row >> 8;
          for (let x = 0; x < 8; x++) {
            const bit = 7 - x;
            const c = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
            if (!c) continue;
            const col = M.HEAPU16[cb + pal * 4 + c];
            const px = ox + (hflip ? 7 - x : x), py = oy + (vflip ? 7 - y : y);
            const o = (py * 16 + px) * 4;
            img.data[o] = (col & 31) * 255 / 31;
            img.data[o + 1] = ((col >> 5) & 31) * 255 / 31;
            img.data[o + 2] = ((col >> 10) & 31) * 255 / 31;
            img.data[o + 3] = 255;
            opaque++;
          }
        }
      });
      ctx.putImageData(img, 0, 0);
      out[`${table}:${si}`] = canvas.toDataURL();
    });
  }
  if (opaque < 1500) return false;
  icons = out;
  version++;
  try { localStorage.setItem(STORE, JSON.stringify(out)); } catch { /* too big or private mode: fine, session only */ }
  return true;
}
