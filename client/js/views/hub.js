import { api } from '../api.js';
import { app, toastErr } from '../app.js';
import { $, $$, ago, copyText, esc, toast } from '../ui.js';

const statusLabel = { lobby: 'Lobby', generating: 'Generating', started: 'In progress' };

export function mount(view) {
  let timer;
  const paint = () => {
    const games = app.games;
    view.innerHTML = `
      <div class="stack">
        <div class="row"><h1 style="flex:1">Your games</h1></div>
        <div class="card row">
          <button id="create">Create a room</button>
          <input type="text" id="code" placeholder="ROOM CODE" maxlength="5" style="width:9rem;text-transform:uppercase">
          <button class="ghost" id="join">Join</button>
          ${app.profile.admin ? '<button class="ghost" id="sandbox" title="A room with cheat tools, for testing">Test room</button>' : ''}
        </div>
        <div class="grid">${games.map(g => card(g)).join('') || '<p class="muted">No games yet. Create a room or join one with a code.</p>'}</div>
        <div class="card stack">
          <h2>Invite a friend</h2>
          <p class="muted">Invites are single-use and expire after a week.</p>
          <div class="row"><button class="ghost" id="invite">New invite link</button></div>
          <div id="invites" class="stack"></div>
        </div>
      </div>`;
    $('#create', view).onclick = async () => {
      try { const r = await api('/api/rooms', { method: 'POST', body: {} }); location.hash = '#/r/' + r.code; } catch (e) { toastErr(e); }
    };
    const sb = $('#sandbox', view);
    if (sb) sb.onclick = async () => {
      try { const r = await api('/api/rooms', { method: 'POST', body: { sandbox: true } }); location.hash = '#/r/' + r.code; } catch (e) { toastErr(e); }
    };
    const join = () => { const c = $('#code', view).value.trim().toUpperCase(); if (c) location.hash = '#/r/' + c; };
    $('#join', view).onclick = join;
    $('#code', view).addEventListener('keydown', e => { if (e.key === 'Enter') join(); });
    $('#invite', view).onclick = async () => {
      try { const r = await api('/api/invites', { method: 'POST', body: {} }); await copyText(link(r.code), 'Invite link copied'); loadInvites(); }
      catch (e) { toastErr(e); }
    };
    $$('[data-open]', view).forEach(b => { b.onclick = () => { location.hash = '#/r/' + b.dataset.open; }; });
    loadInvites();
  };
  const link = code => `${location.origin}/#/join/${code}`;
  const loadInvites = async () => {
    try {
      const open = (await api('/api/invites')).filter(i => i.used_by === null && i.expires * 1000 > Date.now());
      $('#invites', view).innerHTML = open.map(i => `<div class="row"><code class="copy">${esc(link(i.code))}</code><button class="ghost small" data-copy="${esc(i.code)}">Copy</button></div>`).join('');
      $$('[data-copy]', view).forEach(b => { b.onclick = () => copyText(link(b.dataset.copy), 'Invite link copied'); });
    } catch { /* not critical */ }
  };
  const chestIcon = '<svg viewBox="0 0 24 24" aria-label="Chests opened" role="img" style="width:1.1em;height:1.1em;vertical-align:-.2em"><path d="M3 10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v1H3z" fill="#b9803a" stroke="#0006"/><rect x="3" y="11" width="18" height="9" rx="1" fill="#8a5a2b" stroke="#0006"/><path d="M3 11h18" stroke="#e8c547" stroke-width="1.5"/><rect x="10.500" y="9.500" width="3" height="4.500" rx=".8" fill="#e8c547" stroke="#0006"/></svg>';
  const card = g => {
    const pr = g.progress, pct = pr?.total ? Math.round(100 * pr.done / pr.total) : 0;
    return `<div class="card stack">
      <div class="row"><h2 style="flex:1">${esc(g.code)}</h2><span class="badge ${esc(g.status)}">${esc(statusLabel[g.status] || g.status)}</span></div>
      <div class="muted">${esc(g.players.join(', '))}</div>
      ${g.playing?.length ? `<div class="live"><i class="dot on"></i>${esc(g.playing.join(', '))} ${g.playing.length === 1 ? 'is' : 'are'} playing now</div>` : ''}
      ${g.total ? `<div class="bar"><div style="width:${pct}%"></div></div><div class="muted">Game progress ${pct}% · ${chestIcon} ${g.checks}/${g.total} · ${ago(g.last)}</div>` : `<div class="muted">Host: ${esc(g.host)}</div>`}
      <button data-open="${esc(g.code)}">${g.status === 'started' ? 'Resume' : 'Open'}</button>
    </div>`;
  };
  paint();
  timer = setInterval(async () => {
    try { app.games = await api('/api/me/games'); if (!document.activeElement || document.activeElement.tagName !== 'INPUT') paint(); } catch { /* ignore */ }
  }, 8000);
  return () => clearInterval(timer);
}
