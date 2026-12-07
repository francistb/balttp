import { mergedKeymap, nameToEvent } from './keys.js';

// On-screen controls for phones: each touch becomes the keypress the profile's keymap expects, like the gamepad.
const held = new Set();

function press(button, down, getPrefs) {
  if (down === held.has(button)) return;
  const ev = nameToEvent(mergedKeymap(getPrefs())[button]);
  if (!ev) return;
  down ? held.add(button) : held.delete(button);
  document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { ...ev, bubbles: true, cancelable: true }));
}

const FACE = [['x', 'X', 'x'], ['y', 'Y', 'y'], ['a', 'A', 'a'], ['b', 'B', 'b']];

export function createTouchControls(stage, getPrefs) {
  const el = document.createElement('div');
  el.className = 'touch';
  el.innerHTML = `
    <div class="t-shoulder t-left"><button data-b="l">L</button></div>
    <div class="t-shoulder t-right"><button data-b="r">R</button></div>
    <div class="t-dpad" id="t-dpad"><span class="t-ring"></span></div>
    <div class="t-face">${FACE.map(([b, label, pos]) => `<button data-b="${b}" class="t-${pos}">${label}</button>`).join('')}</div>
    <div class="t-mid"><button data-b="select">Select</button><button data-b="start">Start</button></div>`;
  stage.appendChild(el);

  const dpad = el.querySelector('#t-dpad');
  const dirs = (e) => {
    const r = dpad.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    return { left: dx < -0.3, right: dx > 0.3, up: dy < -0.3, down: dy > 0.3 };
  };
  const setDirs = d => { for (const k of ['up', 'down', 'left', 'right']) press(k, !!d?.[k], getPrefs); };
  const padHandler = e => { e.preventDefault(); setDirs(e.type === 'pointerup' || e.type === 'pointercancel' ? null : dirs(e)); };
  let padId = null;
  dpad.addEventListener('pointerdown', e => { padId = e.pointerId; try { dpad.setPointerCapture(e.pointerId); } catch {} padHandler(e); });
  for (const t of ['pointermove', 'pointerup', 'pointercancel']) dpad.addEventListener(t, e => { if (e.pointerId === padId) padHandler(e); });

  el.querySelectorAll('button[data-b]').forEach(btn => {
    const b = btn.dataset.b;
    btn.addEventListener('pointerdown', e => { e.preventDefault(); try { btn.setPointerCapture(e.pointerId); } catch {} btn.classList.add('on'); press(b, true, getPrefs); });
    for (const t of ['pointerup', 'pointercancel']) btn.addEventListener(t, () => { btn.classList.remove('on'); press(b, false, getPrefs); });
  });
  el.addEventListener('contextmenu', e => e.preventDefault());

  return () => {
    for (const b of [...held]) press(b, false, getPrefs);
    el.remove();
  };
}
