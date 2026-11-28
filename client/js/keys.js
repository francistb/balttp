// Key names use SDL's spelling because they go straight into zelda3.ini's Controls line.
export const SNES_BUTTONS = ['up', 'down', 'left', 'right', 'select', 'start', 'a', 'b', 'x', 'y', 'l', 'r'];
export const BUTTON_LABELS = { up: 'Up', down: 'Down', left: 'Left', right: 'Right', select: 'Select', start: 'Start', a: 'A', b: 'B', x: 'X', y: 'Y', l: 'L', r: 'R' };
export const DEFAULT_KEYMAP = { up: 'Up', down: 'Down', left: 'Left', right: 'Right', select: 'Right Shift', start: 'Return', a: 'x', b: 'z', x: 's', y: 'a', l: 'c', r: 'v' };
export const DEFAULT_PAD = { a: 1, b: 0, x: 3, y: 2, l: 4, r: 5, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15 };

const NAMED = {
  ArrowUp: ['Up', 38], ArrowDown: ['Down', 40], ArrowLeft: ['Left', 37], ArrowRight: ['Right', 39],
  Enter: ['Return', 13], ' ': ['Space', 32], Tab: ['Tab', 9], Backspace: ['Backspace', 8],
};

export function eventToName(e) {
  if (e.key === 'Shift') return e.location === 2 ? 'Right Shift' : 'Left Shift';
  if (NAMED[e.key]) return NAMED[e.key][0];
  if (/^[a-z0-9]$/i.test(e.key)) return e.key.toLowerCase();
  return null;
}

// Fields for a synthetic KeyboardEvent that the game's SDL layer will treat like a real keypress.
export function nameToEvent(name) {
  for (const [key, [n, code]] of Object.entries(NAMED)) if (n === name) return { key, code: key === ' ' ? 'Space' : key, keyCode: code, which: code };
  if (name === 'Right Shift') return { key: 'Shift', code: 'ShiftRight', keyCode: 16, which: 16, location: 2 };
  if (name === 'Left Shift') return { key: 'Shift', code: 'ShiftLeft', keyCode: 16, which: 16, location: 1 };
  if (/^[a-z]$/.test(name)) return { key: name, code: 'Key' + name.toUpperCase(), keyCode: name.toUpperCase().charCodeAt(0), which: name.toUpperCase().charCodeAt(0) };
  if (/^[0-9]$/.test(name)) return { key: name, code: 'Digit' + name, keyCode: name.charCodeAt(0), which: name.charCodeAt(0) };
  return null;
}

// 'ratio' is the shape of the picture the game draws; zelda3 calls 4:3 its normal (non-widescreen) mode.
export const ASPECTS = { '16:9': 16 / 9, '16:10': 16 / 10, '18:9': 2, '4:3': 4 / 3 };
export const DEFAULT_ASPECT = '16:9';
export const aspectOf = prefs => (prefs?.aspect in ASPECTS ? prefs.aspect : DEFAULT_ASPECT);

export const mergedKeymap = prefs => ({ ...DEFAULT_KEYMAP, ...(prefs?.keymap || {}) });
export const FEATURE_DEFAULTS = { item_switch_lr: true, wide_hud: true };
export const mergedFeatures = prefs => ({ ...FEATURE_DEFAULTS, ...(prefs?.features || {}) });
export const mergedPad = prefs => ({ ...DEFAULT_PAD, ...(prefs?.pad || {}) });

export const BEEPS = { normal: 1, half: 2, quarter: 4, off: 0 };
export const MENU_SPEEDS = { normal: 1, double: 2, instant: 29 };
export const beepOf = prefs => (prefs?.beep in BEEPS ? prefs.beep : 'normal');
export const menuSpeedOf = prefs => (prefs?.menu_speed in MENU_SPEEDS ? prefs.menu_speed : 'normal');
