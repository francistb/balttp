import { token } from './api.js';
import { aspectOf, mergedFeatures, mergedKeymap } from './keys.js';

// One WASM instance per page: leaving a game means reloading (see app.js), after flush().
export const engine = { running: false, Module: null, flush: async () => {} };

let muted = true;
const gains = [];

// SDL connects straight to ctx.destination; hand it a gain node instead so mute is just a volume change.
for (const name of ['AudioContext', 'webkitAudioContext']) {
  const Real = window[name];
  if (!Real) continue;
  window[name] = function (...args) {
    const ctx = new Real(...args);
    const gain = ctx.createGain();
    gain.gain.value = muted ? 0 : 1;
    gain.connect(ctx.destination);
    Object.defineProperty(ctx, 'destination', { value: gain });
    gains.push(gain);
    return ctx;
  };
  window[name].prototype = Real.prototype;
}

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  gains.forEach(g => { g.gain.value = muted ? 0 : 1; });
}

const loadScript = src => new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => fail(new Error('failed to load ' + src));
  document.body.appendChild(s);
});

const syncfs = (FS, populate) => new Promise((ok, fail) => FS.syncfs(populate, e => e ? fail(e) : ok()));

export function buildIni(prefs, sprite = false) {
  const f = mergedFeatures(prefs);
  const km = mergedKeymap(prefs);
  const aspect = aspectOf(prefs);
  const wide = aspect !== '4:3';
  const controls = ['up', 'down', 'left', 'right', 'select', 'start', 'a', 'b', 'x', 'y', 'l', 'r'].map(b => km[b]).join(', ');
  return `[General]
Autosave = 0
DisplayPerfInTitle = 0
ExtendedAspectRatio = ${aspect}
DisableFrameDelay = 0
[Graphics]
WindowSize = Auto
Fullscreen = 0
WindowScale = 3
NewRenderer = 1
${sprite ? 'LinkGraphics = /linksprite.zspr\n' : ''}EnhancedMode7 = 0
IgnoreAspectRatio = ${wide ? 0 : 1}
NoSpriteLimits = 1
OutputMethod = SDL
LinearFiltering = 0
[Sound]
EnableAudio = 1
AudioFreq = 44100
AudioChannels = 2
AudioSamples = 1024
EnableMSU = false
[Features]
ItemSwitchLR = ${f.item_switch_lr ? 1 : 0}
WideHud = ${wide && f.wide_hud ? 1 : 0}
TurnWhileDashing = ${f.turn_while_dashing ? 1 : 0}
BreakPotsWithSword = ${f.break_pots_with_sword ? 1 : 0}
[KeyMap]
Controls = ${controls}
`;
}

async function mountSaves(FS, slot, sync) {
  FS.mkdir('/persist'); FS.mkdir('/saves');
  FS.mount(window.Module.IDBFS, {}, '/persist');
  await syncfs(FS, true);
  const stored = `/persist/${slot}.sram`, live = '/saves/sram.dat';
  const read = p => { try { return FS.readFile(p); } catch { return null; } };
  const saved = read(stored);
  if (saved) FS.writeFile(live, saved);
  let last = saved ? saved.join() : '';
  const storeLocally = async data => {
    FS.writeFile(stored, data); FS.writeFile(live, data);
    last = data.join();
    try { await syncfs(FS, false); } catch (e) { console.warn('save sync failed', e); }
  };

  // Before the game reads its file: pick up a newer copy saved from another browser or device.
  let pushing = false, lastPush = 0, forceNext = false, off = false;
  let m = sync ? sync.meta() : null;
  if (sync) {
    const remote = await sync.pull();
    if (remote && remote.rev > m.rev && (!saved || !m.dirty || await sync.askWhich(remote))) {
      await storeLocally(remote.data);
      m = { rev: remote.rev, dirty: false };
      sync.setMeta(m);
    } else if (remote && remote.rev > m.rev) {
      m = { ...m, rev: remote.rev };   // kept this device's copy: it will replace the server's on the next upload
      sync.setMeta(m);
      forceNext = true;
    }
  }

  const upload = async (keepalive = false) => {
    if (!sync || off || pushing || !m.dirty) return;
    const cur = read(live);
    if (!cur) return;
    pushing = true;
    try {
      const r = await sync.push(cur, m.rev, forceNext, keepalive);
      m = { rev: r.rev, dirty: false };
      forceNext = false;
      sync.setMeta(m);
    } catch (e) {
      if (e.status === 409) {
        // Another device saved while this one was playing.
        const remote = await sync.pull();
        if (remote && !(await sync.askWhich(remote))) { m = { ...m, rev: remote.rev }; forceNext = true; sync.setMeta(m); }
        else off = true;   // keep playing here; reload to pick up the other copy
      } else console.warn('save backup failed', e);
    } finally { pushing = false; lastPush = Date.now(); }
  };

  const flush = async () => {
    const cur = read(live);
    if (cur) {
      const key = cur.join();
      if (key !== last) {
        last = key;
        FS.writeFile(stored, cur);
        try { await syncfs(FS, false); } catch (e) { console.warn('save sync failed', e); }
        if (sync) { m = { ...m, dirty: true }; sync.setMeta(m); }
      }
    }
    if (m?.dirty && Date.now() - lastPush > 8000) await upload();
  };
  setInterval(flush, 3000);
  engine.flush = async () => { await flush(); lastPush = 0; await upload(); };
  window.addEventListener('beforeunload', () => { upload(true); });
}

export async function startEngine({ canvas, slot, prefs, sprite = false, beforeMain, sync, onStatus = () => {} }) {
  if (engine.running) throw new Error('Engine already running');
  onStatus('Downloading assets…');
  const res = await fetch('/api/assets', { headers: { Authorization: 'Bearer ' + token() } });
  if (!res.ok) throw new Error(res.status === 403 ? 'Verify your ROM first' : 'Could not download assets (' + res.status + ')');
  const assets = new Uint8Array(await res.arrayBuffer());

  onStatus('Loading engine…');
  let ready;
  const readyPromise = new Promise(r => { ready = r; });
  window.Module = { noInitialRun: true, canvas, print: console.log, printErr: console.warn, onRuntimeInitialized: ready };
  await loadScript('zelda3.js');
  await readyPromise;

  const M = window.Module, FS = M.FS;
  engine.Module = M;
  FS.writeFile('/zelda3_assets.dat', assets);
  let haveSprite = false;
  if (sprite) {
    // A sprite that cannot be fetched or does not load would stop the game, so only use one that arrived whole.
    try {
      const res = await fetch('/api/me/sprite', { headers: { Authorization: 'Bearer ' + token() } });
      if (res.ok) { FS.writeFile('/linksprite.zspr', new Uint8Array(await res.arrayBuffer())); haveSprite = true; }
    } catch { /* play with the normal sprite */ }
  }
  FS.writeFile('/zelda3.ini', buildIni(prefs, haveSprite));
  await mountSaves(FS, slot, sync);
  if (beforeMain) await beforeMain();
  onStatus('');
  M.callMain(['--config', '/zelda3.ini']);
  engine.running = true;
  canvas.focus();
}

// A window into the game's save area (0xF340..0xF3FF): inventory, dungeon items, hearts, prizes.
export const MEM_BASE = 0xF340, MEM_LEN = 0xC0;
// Dungeon number (as the tracker numbers them) -> the room its boss fights in; the boss-defeated bit lives in that room's save word.
const BOSS_ROOM = { 2: 200, 3: 51, 4: 32, 5: 6, 6: 90, 7: 144, 8: 41, 9: 222, 10: 7, 11: 172, 12: 164, 13: 13 };
export function readMem() {
  const M = engine.Module;
  if (!M || !M._rando_peek) return null;
  const out = new Array(MEM_LEN + 14).fill(0);
  for (let i = 0; i < MEM_LEN; i++) out[i] = M._rando_peek(MEM_BASE + i);
  for (const [idx, room] of Object.entries(BOSS_ROOM)) out[MEM_LEN + +idx] = M._rando_peek(0xF000 + room * 2 + 1) & 0x08 ? 1 : 0;
  return out;
}

window.addEventListener('beforeunload', () => { engine.flush(); });
