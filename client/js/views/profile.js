import { api } from '../api.js';
import { app, savePrefs, toastErr } from '../app.js';
import { captureButton, connectedPads } from '../gamepad.js';
import { ASPECTS, BEEPS, BUTTON_LABELS, MENU_SPEEDS, SNES_BUTTONS, aspectOf, beepOf, eventToName, menuSpeedOf, mergedFeatures, mergedKeymap, mergedPad } from '../keys.js';
import { $, $$, copyText, esc, toast } from '../ui.js';
import { setToken, token } from '../api.js';

const FEATURES = [
  ['item_switch_lr', 'Switch items with L/R'],
  ['wide_hud', 'Spread the HUD to the screen edges (widescreen)'],
  ['turn_while_dashing', 'Turn while dashing'],
  ['break_pots_with_sword', 'Break pots with the sword'],
];

export function mount(view) {
  const prefs = app.profile.prefs;
  let keymap = mergedKeymap(prefs), pad = mergedPad(prefs);
  const features = mergedFeatures(prefs);
  const video = { share: true, show: true, ...(prefs.video || {}) };
  let capturing = null;
  let padTimer;

  const paint = () => {
    view.innerHTML = `
    <div class="stack" style="max-width:46rem;margin:0 auto">
      <h1>Profile</h1>
      <div class="card stack">
        <h2>Account</h2>
        <div class="row"><input type="text" id="name" value="${esc(app.profile.name)}" maxlength="24"><button id="rename" class="ghost">Rename</button></div>
        <div class="row">
          <span>ROM: ${app.profile.rom_ok ? '<b style="color:var(--ok)">verified</b>' : '<b class="err">not verified</b>'}</span>
          <label class="btn ghost small">${app.profile.rom_ok ? 'Check again' : 'Choose ROM'}<input type="file" id="rom" accept=".sfc,.smc"></label>
        </div>
        <p class="muted" id="rommsg">Only the ROM's checksum is checked (US or JA 1.0).</p>
      </div>
      <div class="card stack">
        <h2>Video</h2>
        <label class="row"><input type="checkbox" id="vshare" ${video.share ? 'checked' : ''}> Share my screen with the other players</label>
        <label class="row"><input type="checkbox" id="vshow" ${video.show ? 'checked' : ''}> Show other players' screens</label>
      </div>
      <div class="card stack">
        <h2>Display</h2>
        <label class="field">Screen shape<select id="aspect">${Object.keys(ASPECTS).map(a => `<option value="${a}" ${aspectOf(prefs) === a ? 'selected' : ''}>${a === '4:3' ? '4:3 (original)' : a + ' widescreen'}</option>`).join('')}</select></label>
        <p class="muted">Widescreen shows more of the world on the sides. Applied the next time you start a game.</p>
      </div>
      <div class="card stack">
        <h2>Gameplay</h2>
        ${FEATURES.map(([k, label]) => `<label class="row"><input type="checkbox" data-feature="${k}" ${features[k] ? 'checked' : ''}> ${label}</label>`).join('')}
        <label class="field">Low-health beep<select id="beep">${Object.keys(BEEPS).map(b => `<option value="${b}" ${beepOf(prefs) === b ? 'selected' : ''}>${{ normal: 'Normal', half: 'Half as often', quarter: 'A quarter as often', off: 'Off' }[b]}</option>`).join('')}</select></label>
        <label class="field">Item menu speed<select id="menuspeed">${Object.keys(MENU_SPEEDS).map(b => `<option value="${b}" ${menuSpeedOf(prefs) === b ? 'selected' : ''}>${{ normal: 'Normal', double: 'Double', instant: 'Instant' }[b]}</option>`).join('')}</select></label>
        <p class="muted">Applied the next time you start a game.</p>
      </div>
      <div class="card stack">
        <h2>Link's sprite</h2>
        <div class="row">
          <span>${app.profile.sprite ? '<b style="color:var(--ok)">custom sprite set</b>' : 'original sprite'}</span>
          <label class="btn ghost small">Choose a .zspr<input type="file" id="sprite" accept=".zspr"></label>
          ${app.profile.sprite ? '<button class="ghost small" id="spriteoff">Use the original</button>' : ''}
        </div>
        <p class="muted" id="spritemsg">Only you see it. Sprites are at <a href="https://snesrev.github.io/sprites-gfx/snes/zelda3/link/" target="_blank" rel="noopener">snesrev.github.io/sprites-gfx</a>. Applied the next time you start a game.</p>
      </div>
      <div class="card stack">
        <h2>Controls</h2>
        <p class="muted">Click a binding, then press the key or controller button.</p>
        <div class="keyrow muted"><span></span><span>Keyboard</span><span>Controller</span></div>
        ${SNES_BUTTONS.map(b => `<div class="keyrow"><b>${BUTTON_LABELS[b]}</b>
          <button data-key="${b}" class="${capturing === 'k' + b ? 'capturing' : ''}">${capturing === 'k' + b ? 'press a key…' : esc(keymap[b])}</button>
          <button data-pad="${b}" class="${capturing === 'p' + b ? 'capturing' : ''}">${capturing === 'p' + b ? 'press a button…' : 'Button ' + pad[b]}</button></div>`).join('')}
        <div class="row"><button id="savecontrols">Save controls</button><button class="ghost" id="resetcontrols">Reset to defaults</button></div>
        <p class="muted" id="pads"></p>
      </div>
      <div class="card stack">
        <h2>Signing in elsewhere</h2>
        <p class="muted">This link signs in as you on another device. Keep it private.</p>
        <div class="row"><button class="ghost" id="copylink">Copy sign-in link</button><button class="ghost" id="signout">Sign out</button></div>
      </div>
    </div>`;
    bind();
    showPads();
  };

  const showPads = () => {
    const el = $('#pads', view);
    if (!el) return;
    const ids = connectedPads();
    el.textContent = ids.length ? 'Controller detected: ' + ids.join(', ') : 'No controller detected. Press a button on it to wake it up.';
  };

  const bind = () => {
    $('#rename', view).onclick = async () => {
      try { app.profile = await api('/api/me', { method: 'PUT', body: { name: $('#name', view).value } }); toast('Renamed'); }
      catch (e) { toastErr(e); }
    };
    $('#rom', view).onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      $('#rommsg', view).textContent = 'Checking…';
      const form = new FormData(); form.append('file', file);
      try { const r = await api('/api/verify-rom', { method: 'POST', form }); app.profile.rom_ok = true; toast('ROM verified (' + r.kind + ')'); paint(); }
      catch (err) { $('#rommsg', view).textContent = err.message; }
    };
    $('#aspect', view).onchange = e => { savePrefs({ aspect: e.target.value }).then(() => toast('Saved')).catch(toastErr); };
    $('#vshare', view).onchange = e => { video.share = e.target.checked; savePrefs({ video }).catch(toastErr); };
    $('#vshow', view).onchange = e => { video.show = e.target.checked; savePrefs({ video }).catch(toastErr); };
    $('#beep', view).onchange = e => savePrefs({ beep: e.target.value }).catch(toastErr);
    $('#menuspeed', view).onchange = e => savePrefs({ menu_speed: e.target.value }).catch(toastErr);
    $('#sprite', view).onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        await api('/api/me/sprite', { method: 'PUT', form: file });
      } catch (err) { $('#spritemsg', view).textContent = err.message; $('#spritemsg', view).className = 'err'; return; }
      app.profile = await api('/api/me'); paint(); toast('Sprite saved');
    };
    const spriteOff = $('#spriteoff', view);
    if (spriteOff) spriteOff.onclick = async () => { await api('/api/me/sprite', { method: 'DELETE' }); app.profile = await api('/api/me'); paint(); toast('Back to the original sprite'); };
    $$('[data-feature]', view).forEach(el => { el.onchange = () => { features[el.dataset.feature] = el.checked; savePrefs({ features }).catch(toastErr); }; });
    $$('[data-key]', view).forEach(b => { b.onclick = () => { capturing = 'k' + b.dataset.key; paint(); }; });
    $$('[data-pad]', view).forEach(b => {
      b.onclick = async () => {
        const which = b.dataset.pad;
        capturing = 'p' + which; paint();
        const idx = await captureButton();
        capturing = null;
        if (idx !== null) pad[which] = idx;
        paint();
      };
    });
    $('#savecontrols', view).onclick = () => savePrefs({ keymap, pad }).then(() => toast('Controls saved')).catch(toastErr);
    $('#resetcontrols', view).onclick = () => { keymap = mergedKeymap({}); pad = mergedPad({}); paint(); };
    $('#copylink', view).onclick = () => copyText(`${location.origin}/#/signin/${token()}`, 'Sign-in link copied');
    $('#signout', view).onclick = () => { setToken(null); location.hash = '#/'; location.reload(); };
  };

  const onKey = e => {
    if (!capturing || capturing[0] !== 'k') return;
    e.preventDefault();
    const name = eventToName(e);
    if (!name) { toast('That key is not supported', true); return; }
    keymap[capturing.slice(1)] = name;
    capturing = null;
    paint();
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('gamepadconnected', showPads);
  window.addEventListener('gamepaddisconnected', showPads);
  padTimer = setInterval(showPads, 1500);
  paint();
  return () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('gamepadconnected', showPads);
    window.removeEventListener('gamepaddisconnected', showPads);
    clearInterval(padTimer);
  };
}
