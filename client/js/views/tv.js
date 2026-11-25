import { api } from '../api.js';
import { createTracker, summarize } from '../tracker.js';
import { $, esc } from '../ui.js';
import { VideoMesh } from '../video.js';

// Read-only wall display: every player's live screen, inventory and progress, plus the activity log.
// No login: the room's view token in the link is the credential.
// With no room in the link the TV shows a short code; the host types it into the game, which sends the TV on to the room.
async function mountPairing(view) {
  let timer = 0, gone = false;
  const show = async () => {
    const { code } = await api('/api/tv/pair', { method: 'POST', body: {}, auth: false });
    view.innerHTML = `<div class="card center stack" style="margin-top:12vh"><h2>Pair this screen</h2>
      <div class="big-code">${code.slice(0, 3)} ${code.slice(3)}</div>
      <p class="muted">In your game, open the Players tab and choose “Pair a TV”, then enter this code.</p></div>`;
    clearInterval(timer);
    timer = setInterval(async () => {
      try {
        const r = await api(`/api/tv/pair/${code}`, { auth: false });
        if (r.status === 'paired') { clearInterval(timer); location.hash = `#/tv/${r.code}/${r.view_token}`; }
      } catch { clearInterval(timer); if (!gone) show().catch(() => {}); }
    }, 2000);
  };
  try { await show(); }
  catch (e) { view.innerHTML = `<div class="card center"><h2>${esc(e.message)}</h2></div>`; }
  return () => { gone = true; clearInterval(timer); };
}

export async function mount(view, { code, viewToken }) {
  if (!code) return mountPairing(view);
  const q = `?v=${encodeURIComponent(viewToken || '')}`;
  let state, groups = {}, snaps = {}, ws = null, mesh = null, ice = [];
  let disposed = false;
  const peers = new Map();
  const trackers = new Map();
  const timers = [];
  let pingTimer = null;

  try { state = await api(`/api/rooms/${code}${q}`, { auth: false }); }
  catch (e) {
    view.innerHTML = `<div class="card center stack"><h2>${esc(e.message)}</h2><p class="muted">Check the TV link.</p></div>`;
    return () => {};
  }

  const build = () => {
    view.innerHTML = `<div class="stack" style="gap:8px"><div class="row"><h2 style="flex:1">Room ${esc(code)}</h2><span class="muted" id="ticker"></span><span class="badge ${esc(state.status)}">${esc(state.status)}</span></div>
      <div class="tv-grid" id="grid">${state.players.map(p => `
        <div class="tv-cell" data-pid="${p.id}"><h2><span><i class="dot"></i>${esc(p.name)}</span><span class="count" data-count></span></h2>
          <video autoplay playsinline muted></video><div class="bar" style="margin:6px 0"><div data-bar style="width:0"></div></div><div data-trk></div></div>`).join('')}</div>
      <div class="tv-off" id="offline"></div></div>`;
    trackers.clear();
    for (const p of state.players) trackers.set(p.id, createTracker($(`[data-pid="${p.id}"] [data-trk]`, view), { compact: true }));
    paint();
  };

  // Columns grow with the number of live players: side by side for 2, 2x2 for 4, three across from 5 up.
  const columnsFor = n => (n <= 2 ? Math.max(n, 1) : n === 3 ? 3 : n === 4 ? 2 : n <= 9 ? 3 : 4);

  const paint = () => {
    const live = state.players.filter(p => p.online);
    const shown = live.length ? live : state.players;
    const cols = columnsFor(shown.length);
    const grid = $('#grid', view);
    grid.style.setProperty('--cols', cols);
    grid.style.setProperty('--rows', Math.ceil(shown.length / cols));
    const off = state.players.filter(p => !shown.includes(p));
    $('#offline', view).textContent = off.length ? `Offline: ${off.map(p => p.name).join(', ')}` : '';
    for (const p of state.players) {
      const cell = $(`[data-pid="${p.id}"]`, view);
      if (!cell) continue;
      cell.style.display = shown.includes(p) ? '' : 'none';
      const total = groups[p.id]?.reduce((n, g) => n + g.total, 0) || state.total_locations || 0;
      $('[data-count]', cell).textContent = total ? `${p.checks}/${total}` : '';
      $('[data-bar]', cell).style.width = total ? Math.round(100 * p.checks / total) + '%' : '0';
      cell.querySelector('.dot').classList.toggle('on', p.online);
      trackers.get(p.id)?.update({ mem: snaps[p.id], groups: groups[p.id] });
    }
    const last = state.log[state.log.length - 1];
    $('#ticker', view).textContent = last ? last.text : '';
  };

  const refresh = async () => {
    try {
      const next = await api(`/api/rooms/${code}${q}`, { auth: false });
      const changed = next.players.length !== state.players.length;
      state = next;
      if (state.status === 'started') groups = (await api(`/api/rooms/${code}/tracker${q}`, { auth: false })).players;
      changed ? build() : paint();
    } catch { /* keep showing the last data */ }
  };

  const connectPeer = id => mesh?.connect(id).catch(e => console.warn('connect', e));

  const connect = () => {
    if (disposed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws/${code}`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', view: viewToken }));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'ping' })), 25000);
    };
    ws.onclose = () => { mesh?.close(); mesh = null; if (!disposed) setTimeout(connect, 2000); };
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'welcome') {
        ice = msg.ice;
        snaps = { ...msg.snapshots };
        mesh = new VideoMesh({
          send: (to, data) => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'signal', to, data })), ice, stream: null,
          onTrack: (id, s) => { const v = $(`[data-pid="${id.slice(1)}"] video`, view); if (v) v.srcObject = s; },
          onDrop: id => { const v = $(`[data-pid="${id.slice(1)}"] video`, view); if (v) v.srcObject = null; },
        });
        for (const p of msg.peers) if (p.kind === 'p') { peers.set(p.id, p); connectPeer(p.id); }
      } else if (msg.type === 'peer' && msg.kind === 'p') {
        if (msg.online) { peers.set(msg.id, msg); connectPeer(msg.id); } else { peers.delete(msg.id); mesh?.drop(msg.id); }
        refresh();
      } else if (msg.type === 'signal') mesh?.handle(msg.from, msg.data).catch(e => console.warn('signal', e));
      else if (msg.type === 'snapshot') { snaps[msg.pid] = msg.mem; paint(); }
      else if (msg.type === 'refresh') refresh();
    };
  };

  build();
  if (state.status === 'started') await refresh();
  connect();
  timers.push(setInterval(refresh, 4000));
  return () => { disposed = true; timers.forEach(clearInterval); clearInterval(pingTimer); ws?.close(); mesh?.close(); };
}
