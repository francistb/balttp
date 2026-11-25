import { SNES_BUTTONS, mergedKeymap, mergedPad, nameToEvent } from './keys.js';

// The game reads the keyboard, so pad input is turned into the keypresses the profile's keymap expects.
let raf = 0;
let held = new Set();
let getPrefs = () => ({});

function dispatch(type, name) {
  const ev = nameToEvent(name);
  if (!ev) return;
  document.dispatchEvent(new KeyboardEvent(type, { ...ev, bubbles: true, cancelable: true }));
}

function sync(want) {
  const km = mergedKeymap(getPrefs());
  for (const b of want) if (!held.has(b)) dispatch('keydown', km[b]);
  for (const b of held) if (!want.has(b)) dispatch('keyup', km[b]);
  held = want;
}

const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []);

export function connectedPads() { return pads().map(p => p.id); }

export function startGamepad(prefsGetter) {
  getPrefs = prefsGetter;
  if (raf) return;
  const tick = () => {
    const want = new Set();
    const map = mergedPad(getPrefs());
    for (const p of pads()) {
      for (const b of SNES_BUTTONS) if (p.buttons[map[b]]?.pressed) want.add(b);
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      if (ax < -0.5) want.add('left');
      if (ax > 0.5) want.add('right');
      if (ay < -0.5) want.add('up');
      if (ay > 0.5) want.add('down');
    }
    sync(want);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

export function stopGamepad() {
  cancelAnimationFrame(raf);
  raf = 0;
  sync(new Set());
}

// Resolves with the index of the next button pressed on any pad, or null on timeout.
export function captureButton(timeoutMs = 8000) {
  return new Promise(resolve => {
    const start = performance.now();
    const base = new Set();
    for (const p of pads()) p.buttons.forEach((b, i) => { if (b.pressed) base.add(i); });
    const poll = () => {
      for (const p of pads()) {
        for (let i = 0; i < p.buttons.length; i++) if (p.buttons[i].pressed && !base.has(i)) return resolve(i);
      }
      if (performance.now() - start > timeoutMs) return resolve(null);
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}
