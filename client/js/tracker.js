import { icon } from './icons.js';
import { iconVersion, romIcon } from './romicons.js';
import { esc } from './ui.js';

// Decodes a snapshot of the game's save area (0xF340..0xF3FF) into inventory and dungeon status.
const B = 0xF340;
const b = (m, a) => m[a - B] || 0;
const w = (m, a) => b(m, a) | (b(m, a + 1) << 8);
const pick = (names, v) => names[Math.min(v, names.length) - 1];
const have = (m, a) => ({ on: b(m, a) > 0 });

// Same order and 5-column shape as the in-game item menu.
const MENU = [
  ['bow', 'Bow', m => { const v = b(m, 0xF340); return { on: v > 0, tier: v >= 3 ? 'silver' : '', name: v >= 3 ? 'Silver Bow' : 'Bow' }; }],
  ['boomerang', 'Boomerang', m => { const v = b(m, 0xF341); return { on: v > 0, tier: v === 2 ? 'red' : 'blue', name: v >= 2 ? 'Magical Boomerang' : 'Boomerang' }; }],
  ['hookshot', 'Hookshot', m => have(m, 0xF342)],
  ['bombs', 'Bombs', m => ({ on: b(m, 0xF343) > 0, text: b(m, 0xF343) || '' })],
  ['powder', 'Powder', m => { const v = b(m, 0xF344), own = b(m, 0xF38C), powder = v >= 2 || !!(own & 16); return { on: v > 0, tier: powder ? 'powder' : 'mushroom', name: powder ? (own & 8 ? 'Magic Powder and Mushroom' : 'Magic Powder') : 'Mushroom' }; }],
  ['firerod', 'Fire Rod', m => have(m, 0xF345)],
  ['icerod', 'Ice Rod', m => have(m, 0xF346)],
  ['bombos', 'Bombos', m => have(m, 0xF347)],
  ['ether', 'Ether', m => have(m, 0xF348)],
  ['quake', 'Quake', m => have(m, 0xF349)],
  ['lamp', 'Lamp', m => have(m, 0xF34A)],
  ['hammer', 'Hammer', m => have(m, 0xF34B)],
  ['flute', 'Flute', m => { const v = b(m, 0xF34C), own = b(m, 0xF38C), flute = v >= 2 || !!(own & 2); return { on: v > 0, tier: flute ? 'flute' : 'shovel', name: flute ? (own & 1 ? 'Ocarina and Shovel' : 'Ocarina') : 'Shovel' }; }],
  ['net', 'Bug Net', m => have(m, 0xF34D)],
  ['book', 'Book of Mudora', m => have(m, 0xF34E)],
  ['bottle', 'Bottles', m => { const n = [0xF35C, 0xF35D, 0xF35E, 0xF35F].filter(a => b(m, a) >= 2).length; return { on: n > 0, text: n > 1 ? '×' + n : '' }; }],
  ['somaria', 'Cane of Somaria', m => have(m, 0xF350)],
  ['byrna', 'Cane of Byrna', m => have(m, 0xF351)],
  ['cape', 'Magic Cape', m => have(m, 0xF352)],
  ['mirror', 'Magic Mirror', m => ({ on: b(m, 0xF353) >= 2 })],
];

const GEAR = [
  ['sword', 'Sword', m => { const v = b(m, 0xF359); return { on: v > 0, tier: pick(['fighter', 'master', 'tempered', 'golden'], v), name: pick(["Fighter's Sword", 'Master Sword', 'Tempered Sword', 'Golden Sword'], v) || 'Sword' }; }],
  ['shield', 'Shield', m => { const v = b(m, 0xF35A); return { on: v > 0, tier: pick(['fighter', 'fire', 'mirror'], v), name: pick(["Fighter's Shield", 'Fire Shield', 'Mirror Shield'], v) || 'Shield' }; }],
  ['mail', 'Mail', m => { const v = b(m, 0xF35B); return { on: true, tier: ['green', 'blue', 'red'][Math.min(v, 2)], name: ['Green Mail', 'Blue Mail', 'Red Mail'][Math.min(v, 2)] }; }],
  ['gloves', 'Gloves', m => { const v = b(m, 0xF354); return { on: v > 0, tier: v >= 2 ? 'mitts' : 'power', name: v >= 2 ? "Titan's Mitt" : 'Power Glove' }; }],
  ['boots', 'Pegasus Boots', m => have(m, 0xF355)],
  ['flippers', 'Flippers', m => have(m, 0xF356)],
  ['pearl', 'Moon Pearl', m => have(m, 0xF357)],
];

const BOSS_AT = 0xC0;
const PENDANT_COLOR = { 0x04: '#58b368', 0x02: '#4a8bf0', 0x01: '#d8453a' };
const PENDANTS = [[0x04, '#58b368', 'Pendant of Courage'], [0x02, '#4a8bf0', 'Pendant of Power'], [0x01, '#d8453a', 'Pendant of Wisdom']];
const CRYSTALS = [[0x02, 1], [0x10, 2], [0x40, 3], [0x20, 4], [0x04, 5], [0x01, 6], [0x08, 7]];

// idx is the dungeon number the game uses; prize is the pendant ('p') or crystal ('c') bit it awards.
const DUNGEONS = {
  'Hyrule Castle': { idx: 1 }, 'Eastern Palace': { idx: 2, prize: ['p', 0x04] }, 'Desert Palace': { idx: 3, prize: ['p', 0x02] },
  'Agahnims Tower': { idx: 4 }, 'Swamp Palace': { idx: 5, prize: ['c', 0x10] }, 'Palace of Darkness': { idx: 6, prize: ['c', 0x02] },
  'Misery Mire': { idx: 7, prize: ['c', 0x01] }, 'Skull Woods': { idx: 8, prize: ['c', 0x40] }, 'Ice Palace': { idx: 9, prize: ['c', 0x04] },
  'Tower of Hera': { idx: 10, prize: ['p', 0x01] }, 'Thieves Town': { idx: 11, prize: ['c', 0x20] },
  'Turtle Rock': { idx: 12, prize: ['c', 0x08] }, 'Ganons Tower': { idx: 13 },
};

export function summarize(mem) {
  if (!mem) return null;
  return {
    hearts: b(mem, 0xF36C) / 8, health: b(mem, 0xF36D) / 8, rupees: w(mem, 0xF360), arrows: b(mem, 0xF377),
    bombs: b(mem, 0xF343), magic: b(mem, 0xF37B) === 2 ? '¼' : b(mem, 0xF37B) === 1 ? '½' : '1',
  };
}

// Which HUD tile table each tile uses, and which state of it to draw.
const ROM_TABLE = {
  bow: 'bow', boomerang: 'boomerang', hookshot: 'hookshot', bombs: 'bombs', powder: 'mushroom', firerod: 'firerod',
  icerod: 'icerod', bombos: 'bombos', ether: 'ether', quake: 'quake', lamp: 'torch', hammer: 'hammer', flute: 'flute',
  net: 'bugnet', book: 'book', bottle: 'bottles', somaria: 'somaria', byrna: 'byrna', cape: 'cape', mirror: 'mirror',
  sword: 'sword', shield: 'shield', mail: 'armor', gloves: 'gloves', boots: 'boots', flippers: 'flippers', pearl: 'moonpearl',
};

function romState(id, m) {
  switch (id) {
    case 'bow': return b(m, 0xF340) || 1;
    case 'boomerang': return Math.min(b(m, 0xF341) || 1, 2);
    case 'powder': return b(m, 0xF344) || 1;
    case 'flute': return b(m, 0xF34C) || 2;
    case 'mirror': return b(m, 0xF353) || 2;
    case 'gloves': return b(m, 0xF354) || 1;
    case 'sword': return b(m, 0xF359) || 1;
    case 'shield': return b(m, 0xF35A) || 1;
    case 'mail': return b(m, 0xF35B);
    case 'bottle': return [0xF35C, 0xF35D, 0xF35E, 0xF35F].map(a => b(m, a)).find(v => v >= 2) || 2;
    default: return 1;
  }
}

const slot = ([id, label, get], mem) => {
  const s = get(mem);
  const art = romIcon(ROM_TABLE[id], romState(id, mem));
  return `<div class="slot ${s.on ? 'on' : 'off'} ${art ? 'rom' : ''}" title="${esc(s.name || label)}">${art ? `<img src="${art}" alt="">` : icon(id, s.tier)}${s.text ? `<i class="cnt">${esc(s.text)}</i>` : ''}</div>`;
};

function inventoryHtml(mem) {
  const s = summarize(mem);
  const pendants = PENDANTS.map(([bit, color, name]) => `<i class="orb ${b(mem, 0xF374) & bit ? 'on' : ''}" style="--c:${color}" title="${name}"></i>`).join('');
  const crystals = CRYSTALS.map(([bit, n]) => `<i class="orb crystal ${b(mem, 0xF37A) & bit ? 'on' : ''}" title="Crystal ${n}">${n}</i>`).join('');
  return `
    <div class="menu">${MENU.map(t => slot(t, mem)).join('')}</div>
    <div class="gear">${GEAR.map(t => slot(t, mem)).join('')}</div>
    <div class="prizes"><span>${pendants}</span><span>${crystals}</span></div>
    <div class="stats"><span>❤ <b>${s.health}/${s.hearts}</b></span><span>Rupees <b>${s.rupees}</b></span><span>Arrows <b>${s.arrows}</b></span><span>Magic <b>${s.magic}</b></span></div>`;
}

const SHORT = {
  'Hyrule Castle': 'HC', 'Eastern Palace': 'EP', 'Desert Palace': 'DP', 'Agahnims Tower': 'AT', 'Swamp Palace': 'SP',
  'Palace of Darkness': 'PD', 'Misery Mire': 'MM', 'Skull Woods': 'SW', 'Ice Palace': 'IP', 'Tower of Hera': 'TH',
  'Thieves Town': 'TT', 'Turtle Rock': 'TR', 'Ganons Tower': 'GT', 'Overworld & caves': 'OW',
};

// Small version for the TV wall: all items in one dense grid, dungeons reduced to checked/total chests.
function compactHtml(mem, groups) {
  const prizes = PENDANTS.map(([bit, color, name]) => `<i class="orb ${b(mem, 0xF374) & bit ? 'on' : ''}" style="--c:${color}" title="${name}"></i>`).join('')
    + CRYSTALS.map(([bit, n]) => `<i class="orb crystal ${b(mem, 0xF37A) & bit ? 'on' : ''}" title="Crystal ${n}">${n}</i>`).join('');
  const chests = (groups || []).map(g => `<span class="chip ${g.checked === g.total ? 'done' : ''}" title="${esc(g.name)}"><b>${esc(SHORT[g.name] || g.name)}</b> ${g.checked}/${g.total}</span>`).join('');
  return `<div class="grid-c">${[...MENU, ...GEAR].map(t => slot(t, mem)).join('')}${prizes}</div>
    <div class="chips">${chests}</div>`;
}

function pips(mem, name) {
  const d = DUNGEONS[name];
  if (!mem || !d) return '';
  const bit = 0x8000 >> d.idx;
  const out = [['Map', 'dmap', '', w(mem, 0xF368) & bit], ['Compass', 'compass', '', w(mem, 0xF364) & bit], ['Big Key', 'bigkey', '', w(mem, 0xF366) & bit]];
  if (d.prize || d.idx >= 2) out.push(['Boss defeated', 'boss', mem[BOSS_AT + d.idx], mem[BOSS_AT + d.idx]]);
  if (d.prize) {
    const [kind, bitmask] = d.prize;
    out.push([kind === 'p' ? 'Pendant collected' : 'Crystal collected', kind === 'p' ? 'pendant' : 'crystal', kind === 'p' ? PENDANT_COLOR[bitmask] : '', b(mem, kind === 'p' ? 0xF374 : 0xF37A) & bitmask]);
  }
  return out.map(([n, id, tier, on]) => `<span class="pip ${on ? 'on' : ''}" title="${n}">${icon(id, tier)}</span>`).join('');
}

function groupsHtml(mem, groups, open) {
  return groups.map(g => `
    <details class="dung" data-g="${esc(g.name)}" ${open.has(g.name) ? 'open' : ''}>
      <summary><span class="name">${esc(g.name)}${g.hint ? ` <span class="muted">· ${esc(g.hint)}</span>` : ''}</span>${pips(mem, g.name)}<span class="count ${g.checked === g.total ? 'done' : ''}">${g.checked}/${g.total}</span></summary>
      <div class="locs">${g.locs.map(l => l.checked
        ? `<div class="done">✓ ${esc(l.name)} — ${esc(l.item)}${l.for ? ' → ' + esc(l.for) : ''}</div>`
        : `<div class="todo">○ ${esc(l.name)}</div>`).join('')}</div>
    </details>`).join('');
}

// A tracker that survives re-rendering: remembers which dungeons are expanded.
// wide: inventory and dungeon list side by side (the main tracker under the game).
export function createTracker(container, { wide = false, compact = false } = {}) {
  const open = new Set();
  let last = '';
  container.addEventListener('toggle', e => {
    const g = e.target.dataset?.g;
    if (g === undefined) return;
    e.target.open ? open.add(g) : open.delete(g);
  }, true);
  return {
    update({ mem, groups }) {
      const key = JSON.stringify([mem, groups, iconVersion()]);
      if (key === last) return;
      last = key;
      if (compact) {
        container.innerHTML = `<div class="trk compact">${mem ? compactHtml(mem, groups) : '<p class="muted">Waiting for the game to start…</p>'}</div>`;
        return;
      }
      container.innerHTML = `<div class="trk ${wide ? 'wide' : ''}">
        <div class="trk-inv">${mem ? inventoryHtml(mem) : '<p class="muted">Waiting for the game to start…</p>'}</div>
        <div class="trk-dung">${groupsHtml(mem, groups || [], open)}</div></div>`;
    },
  };
}

export const progressOf = summarize;
