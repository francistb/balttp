import { api } from '../api.js';
import { $, esc } from '../ui.js';

const COLORS = ['#e8c547', '#4a8bf0', '#58b368', '#d8453a', '#b07cf0', '#6fd6e8', '#f09a4a', '#c0c6d0'];
const mins = s => (s < 120 ? Math.round(s) + ' s' : s < 600 ? (s / 60).toFixed(1) + ' min' : Math.round(s / 60) + ' min');
const clock = s => { const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m ${String(Math.round(s % 60)).padStart(2, '0')}s`; };

function chart(players, duration) {
  const W = 720, H = 260, L = 38, B = 26, T = 10, R = 12;
  const maxY = Math.max(1, ...players.map(p => p.checks));
  const maxX = Math.max(60, duration);
  const x = t => L + (W - L - R) * t / maxX, y = v => H - B - (H - B - T) * v / maxY;
  const grid = [0, .25, .5, .75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(maxY * f)}" y2="${y(maxY * f)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(maxY * f) + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${Math.round(maxY * f)}</text>`).join('');
  const ticks = [0, .25, .5, .75, 1].map(f => `<text x="${x(maxX * f)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--muted)">${mins(maxX * f)}</text>`).join('');
  const lines = players.map((p, i) => {
    const pts = [[0, 0], ...p.series, [duration, p.checks]];
    const d = pts.map(([t, v], j) => `${j ? 'L' : 'M'}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    return `<path d="${d}" fill="none" stroke="${COLORS[i % COLORS.length]}" stroke-width="2"/>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Checks over time">${grid}${ticks}${lines}</svg>
    <div class="row" style="flex-wrap:wrap;gap:14px">${players.map((p, i) => `<span><i class="dot" style="background:${COLORS[i % COLORS.length]}"></i> ${esc(p.name)} <b>${p.checks}</b></span>`).join('')}</div>`;
}

export async function mount(view, { code }) {
  let data;
  try { data = await api(`/api/rooms/${code}/stats`); }
  catch (e) { view.innerHTML = `<div class="card center"><h2>${esc(e.message)}</h2><p><a href="#/">Back</a></p></div>`; return () => {}; }

  const byId = Object.fromEntries(data.players.map(p => [p.id, p]));
  const dungeons = [...new Set(data.players.flatMap(p => p.groups.map(g => g.name)))];
  const flow = data.flow.length
    ? `<table class="tbl"><tr><th>From</th><th>To</th><th>Items</th></tr>${data.flow.map(f => `<tr><td>${esc(byId[f.from]?.name)}</td><td>${esc(byId[f.to]?.name)}</td><td>${f.count}</td></tr>`).join('')}</table>`
    : '<p class="muted">Nothing has crossed between players yet.</p>';
  const pace = dungeons.length
    ? `<table class="tbl"><tr><th>Area</th>${data.players.map(p => `<th>${esc(p.name)}</th>`).join('')}</tr>${dungeons.map(d => `<tr><td>${esc(d)}</td>${data.players.map(p => {
      const g = p.groups.find(x => x.name === d);
      return `<td>${g ? `${g.count}/${g.total} · ${clock(g.last - g.first)}<br><span class="muted">${clock(g.first)} → ${clock(g.last)}</span>` : '<span class="muted">—</span>'}</td>`;
    }).join('')}</tr>`).join('')}</table>`
    : '<p class="muted">No checks yet.</p>';
  const found = data.found.length
    ? `<ul class="plain log">${data.found.slice().reverse().map(f => `<li><span><b>${clock(f.t)}</b> ${esc(f.player)} found ${esc(f.item)}${f.for !== f.player ? ' for ' + esc(f.for) : ''} <span class="muted">(${esc(f.loc)})</span></span></li>`).join('')}</ul>`
    : '<p class="muted">Nothing found yet.</p>';

  view.innerHTML = `<div class="stack">
    <div class="row"><h1 style="flex:1">Stats · ${esc(data.code)}</h1><a class="link" href="#/r/${esc(data.code)}">Back to the game</a></div>
    <div class="card row" style="gap:28px;flex-wrap:wrap">
      <div><div class="muted">Status</div><b>${esc(data.status)}</b></div>
      <div><div class="muted">Started</div><b>${new Date(data.started * 1000).toLocaleString()}</b></div>
      <div><div class="muted">Length so far</div><b>${clock(data.duration)}</b></div>
      <div><div class="muted">Checks</div><b>${data.players.reduce((n, p) => n + p.checks, 0)}</b></div>
    </div>
    <div class="card stack"><h2>Checks over time</h2>${chart(data.players, data.duration)}</div>
    <div class="card stack"><h2>Players</h2><table class="tbl"><tr><th>Player</th><th>Checks</th><th>Sent to others</th><th>Received from others</th></tr>
      ${data.players.map(p => `<tr><td>${esc(p.name)}</td><td>${p.checks}/${p.total}</td><td>${p.sent}</td><td>${p.received}</td></tr>`).join('')}</table></div>
    <div class="card stack"><h2>Time per area</h2><p class="muted">First to last check in each area.</p>${pace}</div>
    <div class="card stack"><h2>Items between players</h2>${flow}</div>
    <div class="card stack"><h2>Who found what</h2>${found}</div></div>`;
  return () => {};
}
