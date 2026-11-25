import { api, setToken, token } from './api.js';
import { engine, isMuted, setMuted } from './engine.js';
import { $, esc, toast } from './ui.js';

export const app = { profile: null, games: [] };

const view = $('#view');
const nav = $('#nav');
let cleanup = null;
let currentRoom = null;

export function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || '', args: parts.slice(1) };
}

export async function savePrefs(patch) {
  app.profile = await api('/api/me', { method: 'PUT', body: { prefs: patch } });
  return app.profile;
}

export function applyPrefs() {
  setMuted(app.profile?.prefs?.muted !== false);
}

function renderNav(active) {
  if (!app.profile) { nav.innerHTML = '<a class="brand" href="#/">balttp</a>'; return; }
  nav.innerHTML = `
    <a class="brand" href="#/">balttp</a>
    <a class="link ${active === '' ? 'active' : ''}" href="#/">Games</a>
    <a class="link ${active === 'profile' ? 'active' : ''}" href="#/profile">Profile</a>
    ${app.profile.admin ? `<a class="link ${active === 'admin' ? 'active' : ''}" href="#/admin">Admin</a>` : ''}
    <select id="switch" title="Switch game"><option value="">Switch game…</option>
      ${app.games.map(g => `<option value="${esc(g.code)}" ${g.code === currentRoom ? 'selected' : ''}>${esc(g.code)} · ${esc(g.status)} · ${esc(g.host)}'s</option>`).join('')}
    </select>
    <span class="spacer"></span>
    <button class="ghost small" id="mute"></button>
    <span class="muted">${esc(app.profile.name)}</span>`;
  const mute = $('#mute', nav);
  const paint = () => { mute.textContent = isMuted() ? '🔇 Muted' : '🔊 Sound on'; };
  paint();
  mute.onclick = () => { setMuted(!isMuted()); paint(); savePrefs({ muted: isMuted() }).catch(() => {}); };
  $('#switch', nav).onchange = e => { if (e.target.value) location.hash = '#/r/' + e.target.value; };
}

async function route() {
  if (cleanup) { try { cleanup(); } catch (e) { console.warn(e); } cleanup = null; }
  const { name, args } = parseRoute();
  currentRoom = name === 'r' ? args[0]?.toUpperCase() : null;

  if (name === 'tv') {
    nav.innerHTML = '<a class="brand" href="#/">balttp</a>';
    const m = await import('./views/tv.js');
    cleanup = await m.mount(view, { code: args[0], viewToken: args[1] });
    return;
  }
  if (name === 'signin' && args[0]) { setToken(args[0]); location.hash = '#/'; location.reload(); return; }

  if (!token()) {
    app.profile = null;
    renderNav('');
    const m = await import('./views/onboard.js');
    cleanup = await m.mount(view, { invite: name === 'join' ? args[0] || '' : '', next: name === 'r' ? location.hash : '#/' });
    return;
  }
  try {
    app.profile = await api('/api/me');
    app.games = await api('/api/me/games');
  } catch (e) {
    if (e.status === 401) { setToken(null); return route(); }
    view.innerHTML = `<p class="err center">${esc(e.message)}</p>`;
    return;
  }
  applyPrefs();
  renderNav(name);
  if (name === 'profile') cleanup = (await import('./views/profile.js')).mount(view);
  else if (name === 'admin') cleanup = (await import('./views/admin.js')).mount(view);
  else if (name === 'stats' && args[0]) cleanup = await (await import('./views/stats.js')).mount(view, { code: args[0].toUpperCase() });
  else if (name === 'r' && args[0]) cleanup = await (await import('./views/room.js')).mount(view, { code: args[0].toUpperCase() });
  else cleanup = (await import('./views/hub.js')).mount(view);
}

window.addEventListener('hashchange', async () => {
  const { name, args } = parseRoute();
  const sameRoom = name === 'r' && args[0]?.toUpperCase() === currentRoom;
  if (engine.running && !sameRoom) {
    // The engine cannot be unloaded, so a page reload is how we switch games or leave one.
    await engine.flush();
    location.reload();
    return;
  }
  route();
});
window.addEventListener('balttp:unauth', () => { setToken(null); route(); });

export function toastErr(e) { toast(e.message || String(e), true); }

route();
