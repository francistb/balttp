import { api } from '../api.js';
import { app, toastErr } from '../app.js';
import { $, $$, askText, confirmBox, copyText, esc, toast } from '../ui.js';

const date = t => new Date(t * 1000).toLocaleDateString();

export function mount(view) {
  if (!app.profile?.admin) { view.innerHTML = '<div class="card center"><h2>Admins only</h2></div>'; return () => {}; }
  let tab = 'players';
  let disposed = false;

  const run = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); await paint(); } catch (e) { toastErr(e); } };

  const players = async () => {
    const rows = await api('/api/admin/profiles');
    return `<table class="tbl"><tr><th>Name</th><th>Joined</th><th>ROM</th><th>Games</th><th></th></tr>${rows.map(p => `
      <tr><td>${esc(p.name)}${p.is_admin ? ' ★' : ''}</td><td>${date(p.created)}</td><td>${p.rom_ok ? 'checked' : '—'}</td><td>${p.rooms}</td>
      <td class="row" style="gap:6px"><button class="ghost small" data-rename="${p.id}" data-name="${esc(p.name)}">Rename</button>
        ${p.rom_ok ? `<button class="ghost small" data-reset="${p.id}">Reset ROM check</button>` : `<button class="ghost small" data-verify="${p.id}" data-name="${esc(p.name)}">Mark ROM verified</button>`}
        <button class="ghost small" data-admin="${p.id}" data-on="${p.is_admin ? 0 : 1}" data-name="${esc(p.name)}">${p.is_admin ? 'Remove admin' : 'Make admin'}</button>
        <button class="ghost small danger" data-remove="${p.id}" data-name="${esc(p.name)}" ${p.id === app.profile.id ? 'disabled' : ''}>Remove</button></td></tr>`).join('')}</table>`;
  };

  const games = async () => {
    const rows = await api('/api/admin/rooms');
    return rows.length ? `<table class="tbl"><tr><th>Room</th><th>Status</th><th>Host</th><th>Players</th><th>Checks</th><th>Created</th><th></th></tr>${rows.map(r => `
      <tr><td><a href="#/r/${esc(r.code)}">${esc(r.code)}</a>${r.sandbox ? ' <span class="muted">(test)</span>' : ''}</td><td>${esc(r.status)}</td><td>${esc(r.host)}</td>
      <td>${esc(r.players.join(', '))}</td><td>${r.checks}</td><td>${date(r.created)}</td>
      <td class="row" style="gap:6px"><a class="link" href="#/stats/${esc(r.code)}">Stats</a>
        <button class="ghost small danger" data-delroom="${esc(r.code)}">Delete</button></td></tr>`).join('')}</table>` : '<p class="muted">No games.</p>';
  };

  const invites = async () => {
    const rows = await api('/api/admin/invites');
    const now = Date.now() / 1000;
    return `<div class="row"><button id="newinvite">New invite link</button></div>
      <table class="tbl"><tr><th>Code</th><th>By</th><th>Created</th><th>State</th><th></th></tr>${rows.map(i => {
        const state = i.used_by ? `used by ${esc(i.used_by)}` : i.expires < now ? 'expired' : `open until ${date(i.expires)}`;
        return `<tr><td><code>${esc(i.code)}</code></td><td>${esc(i.created_by || 'system')}</td><td>${date(i.created)}</td><td>${state}</td>
          <td>${!i.used_by && i.expires >= now ? `<button class="ghost small" data-copy="${esc(i.code)}">Copy link</button> <button class="ghost small danger" data-revoke="${esc(i.code)}">Revoke</button>` : ''}</td></tr>`;
      }).join('')}</table>`;
  };

  const paint = async () => {
    if (disposed) return;
    const body = await ({ players, games, invites }[tab])();
    if (disposed) return;
    view.innerHTML = `<div class="stack"><div class="row"><h1 style="flex:1">Admin</h1></div>
      <div class="tabs">${['players', 'games', 'invites'].map(t => `<button data-t="${t}" class="${t === tab ? 'active' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
      <div class="card" style="overflow-x:auto">${body}</div></div>`;
    $$('[data-t]', view).forEach(b => { b.onclick = () => { tab = b.dataset.t; paint().catch(toastErr); }; });
    $$('[data-rename]', view).forEach(b => b.onclick = async () => {
      const name = await askText('Rename player', `New name for ${b.dataset.name}`, '', { prefill: b.dataset.name });
      if (name && name !== b.dataset.name) run(() => api(`/api/admin/profiles/${b.dataset.rename}`, { method: 'PUT', body: { name } }), 'Renamed');
    });
    $$('[data-reset]', view).forEach(b => b.onclick = () => run(() => api(`/api/admin/profiles/${b.dataset.reset}/reset-rom`, { method: 'POST', body: {} }), 'ROM check reset'));
    $$('[data-verify]', view).forEach(b => b.onclick = async () => {
      if (await confirmBox('Mark ROM verified', `Give ${b.dataset.name} the game assets without a ROM check?`, 'Mark verified')) run(() => api(`/api/admin/profiles/${b.dataset.verify}/verify-rom`, { method: 'POST', body: {} }), 'ROM marked verified');
    });
    $$('[data-admin]', view).forEach(b => b.onclick = async () => {
      const on = b.dataset.on === '1';
      if (await confirmBox(on ? 'Make admin' : 'Remove admin', on ? `Make ${b.dataset.name} an admin? They can manage players, games and invites.` : `Remove admin rights from ${b.dataset.name}?`, on ? 'Make admin' : 'Remove')) run(() => api(`/api/admin/profiles/${b.dataset.admin}/admin`, { method: 'PUT', body: { admin: on } }), on ? 'Now an admin' : 'No longer an admin');
    });
    $$('[data-remove]', view).forEach(b => b.onclick = async () => {
      if (await confirmBox('Remove player', `Remove ${b.dataset.name}? Their sign-in stops working. Their name stays in finished games.`, 'Remove')) run(() => api(`/api/admin/profiles/${b.dataset.remove}`, { method: 'DELETE' }), 'Removed');
    });
    $$('[data-delroom]', view).forEach(b => b.onclick = async () => {
      if (await confirmBox('Delete game', `Delete game ${b.dataset.delroom} for everyone? Saves in players' browsers stay, but the game cannot be resumed.`, 'Delete')) run(() => api(`/api/admin/rooms/${b.dataset.delroom}`, { method: 'DELETE' }), 'Deleted');
    });
    const ni = $('#newinvite', view);
    if (ni) ni.onclick = () => run(async () => { const r = await api('/api/invites', { method: 'POST', body: {} }); await copyText(`${location.origin}/#/join/${r.code}`, 'Invite link copied'); });
    $$('[data-copy]', view).forEach(b => b.onclick = () => copyText(`${location.origin}/#/join/${b.dataset.copy}`, 'Invite link copied'));
    $$('[data-revoke]', view).forEach(b => b.onclick = () => run(() => api(`/api/admin/invites/${b.dataset.revoke}`, { method: 'DELETE' }), 'Invite revoked'));
  };

  paint().catch(toastErr);
  return () => { disposed = true; };
}
