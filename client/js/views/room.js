import { api, token } from '../api.js';
import { app, toastErr } from '../app.js';
import { engine, readMem, startEngine } from '../engine.js';
import { createSaveSync } from '../savesync.js';
import { startGamepad, stopGamepad } from '../gamepad.js';
import { createTouchControls } from '../touch.js';
import { ASPECTS, BEEPS, MENU_SPEEDS, aspectOf, beepOf, menuSpeedOf } from '../keys.js';
import { captureRomIcons, hasRomIcons } from '../romicons.js';
import { giveEverything, refillHealth, spawnHeart, toggleWalls } from '../sandbox.js';
import { createTracker, summarize } from '../tracker.js';
import { $, $$, askText, copyText, esc, toast } from '../ui.js';
import { VideoMesh } from '../video.js';

const MEDALLIONS = { bombos: 1, ether: 2, quake: 3 };

const listToArr = v => v.split(',').map(x => x.trim()).filter(Boolean);
const invToObj = v => listToArr(v).reduce((o, n) => (o[n] = (o[n] || 0) + 1, o), {});
const objToInv = o => Object.entries(o || {}).flatMap(([n, c]) => Array(c).fill(n)).join(', ');

export async function mount(view, { code }) {
  let state;
  try {
    try { state = await api(`/api/rooms/${code}`); }
    catch (e) {
      if (e.status !== 403) throw e;
      await api(`/api/rooms/${code}/join`, { method: 'POST', body: {} });
      state = await api(`/api/rooms/${code}`);
    }
  } catch (e) {
    view.innerHTML = `<div class="card center stack"><h2>${esc(e.status === 404 ? 'No such room' : e.message)}</h2><a class="btn" href="#/">Back to your games</a></div>`;
    return () => {};
  }

  const me = state.you;
  let groups = {};
  let snaps = {};
  let tab = 'players';
  let ws = null, mesh = null, peers = new Map(), ice = [];
  let disposed = false, gameBuilt = false;
  let seedResolve, engineReady = false, pending = [], lastMemKey = '';
  const timers = [];
  const cleanups = [];
  const seedPromise = new Promise(r => { seedResolve = r; });
  // Everything the server holds for this player. What the game has already been given is tracked inside its own save
  // (see web/rando.c), so an item that was never saved is handed out again.
  const inbox = new Map();
  const announced = new Set();
  let ownTracker = null;
  let pingTimer = null;
  let spoilerText = null;

  // ---- data ----------------------------------------------------------------------------------
  const refresh = async () => {
    if (disposed) return;
    try {
      state = await api(`/api/rooms/${code}`);
      if (state.status === 'started') groups = (await api(`/api/rooms/${code}/tracker`)).players;
      paint();
    } catch (e) { if (e.status === 404) toastErr(e); }
  };

  // ---- websocket -----------------------------------------------------------------------------
  const connect = () => {
    if (disposed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws/${code}`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: token() }));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => send({ type: 'ping' }), 25000);
    };
    ws.onmessage = ev => onMessage(JSON.parse(ev.data));
    ws.onclose = () => { clearInterval(pingTimer); if (!disposed) setTimeout(connect, 2000); };
  };
  const send = msg => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };

  const deliver = list => { for (const it of list) inbox.set(it.index, it); };

  // Feeds the game the inbox entries its save has not got yet, once a save is loaded and Link is playing.
  const pumpInbox = () => {
    const M = engine.Module;
    if (!engineReady || !M?._rando_give_idx) return;
    const mod = M._rando_peek(0x10);
    if (mod !== 7 && mod !== 9 && mod !== 14) return;
    if (M._rando_peek(0xF4F2) !== 0xB7) {
      // A save from before the game kept its own count: trust what this browser had tracked for it, once.
      let old = 0;
      try { old = Number(localStorage.getItem(`applied:${code}:${me}`) || 0); } catch { /* ignore */ }
      if (old > 0) M._rando_set_received(old);
    }
    const have = M._rando_received();
    for (const it of [...inbox.values()].sort((a, b) => a.index - b.index)) {
      if (it.index < have) continue;
      if (!M._rando_give_idx(it.item, it.index)) break;
      if (it.from && it.from !== 'Start' && !announced.has(it.index)) { announced.add(it.index); toast(`${it.from} sent you ${it.name || 'an item'}`); }
    }
  };

  const onMessage = msg => {
    switch (msg.type) {
      case 'welcome':
        ice = msg.ice;
        peers = new Map(msg.peers.map(p => [p.id, p]));
        snaps = { ...msg.snapshots };
        if (engine.running) startMesh();
        break;
      case 'peer':
        if (msg.online) peers.set(msg.id, msg);
        else { peers.delete(msg.id); mesh?.drop(msg.id); }
        paint();
        break;
      case 'seed': seedResolve(msg); break;
      case 'items': engineReady ? deliver(msg.items) : pending.push(...msg.items); break;
      case 'refresh': refresh(); break;
      case 'death':
        if (engineReady) { window.Module._rando_death_link?.(); toast(`${msg.from} died: Death Link`, true); }
        break;
      case 'snapshot': snaps[msg.pid] = msg.mem; if (tab === 'players') paintPane(); break;
      case 'signal': mesh?.handle(msg.from, msg.data).catch(e => console.warn('signal', e)); break;
    }
  };

  // ---- video ---------------------------------------------------------------------------------
  const wantShow = () => app.profile.prefs.video?.show !== false;
  const wantShare = () => app.profile.prefs.video?.share !== false;

  const feedHint = () => $('.game-layout', view)?.classList.toggle('no-feeds', !$('.feed', view));

  const startMesh = () => {
    if (mesh || !ice.length || (!wantShare() && !wantShow())) return;
    const canvas = $('#canvas', view);
    const stream = wantShare() && canvas.captureStream ? canvas.captureStream(15) : null;
    mesh = new VideoMesh({
      send: (to, data) => send({ type: 'signal', to, data }),
      ice, stream,
      onTrack: (id, s) => {
        if (!wantShow()) return;
        let el = $(`[data-feed="${id}"]`, view);
        if (!el) {
          el = document.createElement('div');
          el.className = 'feed'; el.dataset.feed = id;
          el.innerHTML = `<video autoplay playsinline muted></video><span>${esc(peers.get(id)?.name || id)}</span>`;
          $('#feeds', view).appendChild(el);
          feedHint();
        }
        el.querySelector('video').srcObject = s;
      },
      onDrop: id => { $(`[data-feed="${id}"]`, view)?.remove(); feedHint(); },
    });
    for (const p of peers.values()) if ((p.kind === 'p' && p.id !== 'p' + me) || p.kind === 'v') mesh.connect(p.id).catch(e => console.warn('connect', e));
  };

  // ---- lobby ---------------------------------------------------------------------------------
  let schema = null;
  let editing = null; // whose options the panel below edits (the host can edit anyone's)
  const playersHtml = () => state.players.map(p => `<li><span><i class="dot ${p.online ? 'on' : ''}"></i>${esc(p.name)}${p.id === state.host ? ' ★' : ''}</span>
    <span class="row" style="gap:6px">${p.id === me ? '<span class="muted">you</span>' : p.online ? '' : '<span class="muted">not online</span>'}
    ${state.is_host && p.id !== me ? `<button class="ghost small" data-edit="${p.id}">Options</button>` : ''}
    ${state.is_host && p.id !== state.host ? `<button class="ghost small danger" data-remove="${p.id}">Remove</button>` : ''}</span></li>`).join('');

  const lobbyHtml = () => `
    <div class="stack" id="lobbyroot" style="max-width:44rem;margin:0 auto">
      <div class="card stack" style="text-align:center">
        <div class="muted">Room code</div><div class="big-code">${esc(state.code)}</div>
        <div class="row" style="justify-content:center"><button class="ghost small" id="copyroom">Copy invite link</button>
          ${state.is_host ? '<button class="ghost small" id="pairtv">Pair a TV</button><button class="ghost small" id="copytv">Copy TV link</button>' : ''}</div>
        <code class="copy">${esc(`${location.origin}/#/r/${state.code}`)}</code>
      </div>
      <div class="card"><h2 style="margin-bottom:6px">Players</h2><ul class="plain" id="plist"></ul>
        ${state.is_host ? '<div class="row" id="addrow" style="margin-top:10px"><select id="pickplayer" style="flex:1"></select><button class="ghost" id="addplayer">Add to game</button></div><p class="muted" style="font-size:.8rem;margin:6px 0 0">Add someone who is not online: they start from their saved options, and the game shows up in their list.</p>' : ''}</div>
      <details class="card" open><summary style="cursor:pointer;color:var(--accent)" id="opttitle">Your options</summary><div id="optfields" class="stack" style="margin-top:10px"></div></details>
      ${state.is_host ? '<button id="start">Start game</button>' : '<p class="muted" id="waitmsg" style="text-align:center"></p>'}
    </div>`;

  const buildOptions = async () => {
    schema = schema || await api('/api/options-schema');
    const target = state.players.find(p => p.id === editing) || state.players.find(p => p.id === me);
    const mine = target?.options || {};
    $('#opttitle', view).textContent = target.id === me ? 'Your options' : `Options for ${target.name}`;
    const box = $('#optfields', view);
    const field = (label, control) => `<label class="field">${label}${control}</label>`;
    box.innerHTML =
      Object.entries(schema.choices).map(([k, spec]) => field(spec.label,
        `<select data-opt="${k}">${spec.choices.map(c => `<option ${mine[k] === c ? 'selected' : ''}>${c}</option>`).join('')}</select>`)).join('') +
      Object.entries(schema.lists).map(([k, label]) => field(label,
        `<input type="text" data-list="${k}" placeholder="e.g. Hookshot, Hammer" value="${esc((mine[k] || []).join(', '))}">`)).join('') +
      field('Starting items (repeat a name for more)', `<input type="text" data-inv placeholder="e.g. Lamp, Pegasus Boots" value="${esc(objToInv(mine[schema.start_inventory]))}">`);
    let t;
    box.oninput = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const options = {};
        $$('[data-opt]', box).forEach(el => { options[el.dataset.opt] = el.value; });
        $$('[data-list]', box).forEach(el => { options[el.dataset.list] = listToArr(el.value); });
        options[schema.start_inventory] = invToObj($('[data-inv]', box).value);
        try { await api(`/api/rooms/${code}/options`, { method: 'POST', body: { options, player: target.id } }); } catch (e) { toastErr(e); }
      }, 400);
    };
  };

  // The TV shows a short code at <site>/#/tv; entering it here sends that screen to this room.
  const pairTv = async () => {
    const code = await askText('Pair a TV', 'Open this site’s /#/tv page on the TV and enter the code it shows.', 'ABC 123');
    if (!code) return;
    try { await api(`/api/rooms/${state.code}/tv`, { method: 'POST', body: { code } }); toast('TV paired'); }
    catch (e) { toastErr(e); }
  };

  const paintLobby = async () => {
    if (!$('#lobbyroot', view)) {
      view.innerHTML = lobbyHtml();
      $('#copyroom', view).onclick = () => copyText(`${location.origin}/#/r/${state.code}`, 'Invite link copied');
      const pt = $('#pairtv', view);
      if (pt) pt.onclick = pairTv;
      const tv = $('#copytv', view);
      if (tv) tv.onclick = () => copyText(`${location.origin}/#/tv/${state.code}/${state.view_token}`, 'TV link copied');
      const start = $('#start', view);
      if (start) start.onclick = async () => {
        start.disabled = true;
        try { await api(`/api/rooms/${code}/start`, { method: 'POST', body: {} }); }
        catch (e) { toastErr(e); }
        await refresh();
      };
      await buildOptions();
      $('#plist', view).onclick = async e => {
        const edit = e.target.closest('[data-edit]'), rem = e.target.closest('[data-remove]');
        if (edit) { editing = +edit.dataset.edit; await refresh(); await buildOptions(); }
        else if (rem) {
          try { await api(`/api/rooms/${code}/players/${rem.dataset.remove}`, { method: 'DELETE' }); if (editing === +rem.dataset.remove) editing = null; await refresh(); await buildOptions(); }
          catch (err) { toastErr(err); }
        }
      };
      const add = $('#addplayer', view);
      if (add) add.onclick = async () => {
        const id = +$('#pickplayer', view).value;
        if (!id) return;
        try { await api(`/api/rooms/${code}/players`, { method: 'POST', body: { profile_id: id } }); await refresh(); }
        catch (err) { toastErr(err); }
      };
    }
    $('#plist', view).innerHTML = playersHtml();
    const pick = $('#pickplayer', view);
    if (pick) {
      const all = await api('/api/players');
      const free = all.filter(p => !state.players.some(q => q.name === p.name));
      const html = free.length ? '<option value="">Pick a player…</option>' + free.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('') : '<option value="">Everyone is already here</option>';
      if (pick.dataset.sig !== html) { pick.innerHTML = html; pick.dataset.sig = html; }
    }
    const generating = state.status === 'generating';
    const start = $('#start', view);
    if (start) { start.disabled = generating; start.textContent = generating ? 'Generating seed…' : 'Start game'; }
    const wait = $('#waitmsg', view);
    if (wait) wait.textContent = generating ? 'Generating seed…' : 'Waiting for the host to start…';
  };

  // ---- game screen ---------------------------------------------------------------------------
  const gameHtml = () => `
    <div class="game-layout no-feeds">
      <div class="g-stage">
        <div class="stage" id="stage" style="--ar:${ASPECTS[aspectOf(app.profile.prefs)]}">
          <canvas id="canvas" tabindex="-1"></canvas>
          <div class="overlay" id="overlay"></div>
          <div class="toolbar"><button class="ghost small" id="fs" title="Fullscreen with on-screen buttons">⛶</button></div>
        </div>
      </div>
      <aside class="g-feeds">
        <div class="feeds" id="feeds"></div>
      </aside>
      <section class="g-tracker card"><div id="trk"></div></section>
      <aside class="g-side panel">
        <div class="tabs">
          <button data-tab="players">Players</button><button data-tab="log">Log</button><a class="tablink" href="#/stats/${esc(code)}">Stats</a>
          ${state.is_host ? '<button data-tab="spoiler">Spoiler</button>' : ''}
          ${state.sandbox ? '<button data-tab="tools">Tools</button>' : ''}
        </div>
        <div class="tabpane" id="pane"></div>
      </aside>
    </div>`;

  const overlay = html => { const o = $('#overlay', view); if (o) { o.innerHTML = html; o.classList.toggle('hidden', !html); } };

  const showReady = () => {
    if (!app.profile.rom_ok) {
      overlay(`<h2>Verify your ROM first</h2><p class="muted">Only its checksum is checked (US or JA 1.0).</p>
        <label class="btn">Choose ROM<input type="file" id="rom" accept=".sfc,.smc"></label><p class="err" id="rommsg"></p>`);
      $('#rom', view).onchange = async e => {
        const file = e.target.files[0];
        if (!file) return;
        const form = new FormData(); form.append('file', file);
        try { await api('/api/verify-rom', { method: 'POST', form }); app.profile.rom_ok = true; showReady(); }
        catch (err) { $('#rommsg', view).textContent = err.message; }
      };
      return;
    }
    overlay(`<h2>Room ${esc(code)}</h2><button id="play">Play</button>
      <p class="muted">Keyboard or controller. Remap in Profile.</p>`);
    $('#play', view).onclick = play;
  };

  const play = async () => {
    overlay('<p id="ostatus">Starting…</p>');
    try {
      await startEngine({
        canvas: $('#canvas', view), slot: `${code}-${me}`, prefs: app.profile.prefs, sprite: !!app.profile.sprite, sync: createSaveSync(code, `${code}-${me}`),
        onStatus: s => { const el = $('#ostatus', view); if (el) el.textContent = s; },
        beforeMain: async () => {
          const el = $('#ostatus', view);
          if (el) el.textContent = 'Waiting for seed…';
          const seed = await seedPromise;
          const M = window.Module;
          M.onLocationChecked = loc => {
            send({ type: 'check', loc });
            // The game hands the finder a stand-in item for someone else's, so say whose it really is.
            const e = seed.locations[loc];
            if (e && e.owner !== me) toast(`That was ${e.name} for ${state.players.find(p => p.id === e.owner)?.name || 'another player'}`);
          };
          M.onGoal = () => { send({ type: 'goal' }); toast('You beat the game!'); };
          M.onDeath = () => send({ type: 'death' });
          M._rando_reset(1);
          if (M._rando_set_name) {
            M._rando_set_name(0);
            for (const ch of state.players.find(p => p.id === me)?.name || app.profile.name || '') M._rando_set_name(ch.charCodeAt(0));
          }
          M._rando_set_beep?.(BEEPS[beepOf(app.profile.prefs)]);
          M._rando_set_menu?.(MENU_SPEEDS[menuSpeedOf(app.profile.prefs)]);
          M._rando_set_gt_crystals?.(seed.settings?.crystals_gt ?? 7);
          M._rando_set_open?.(seed.settings?.mode === 'open' ? 1 : 0);
          M._rando_set_medallions?.(MEDALLIONS[seed.settings?.misery_mire_medallion] || 2, MEDALLIONS[seed.settings?.turtle_rock_medallion] || 3);
          M._rando_quickstart?.(state.sandbox_dark ? 2 : state.sandbox ? 1 : 0);
          for (const [loc, e] of Object.entries(seed.locations)) M._rando_set_location(+loc, e.item, e.owner === me ? 0 : 1);
          engineReady = true;
          send({ type: 'hello', have: 0 });
          timers.push(setInterval(pumpInbox, 700));
          deliver(pending.splice(0));
        },
      });
      overlay('');
      startGamepad(() => app.profile.prefs);
      timers.push(setInterval(snapshot, 1000));
      timers.push(setInterval(() => send({ type: 'playing' }), 5000));
      send({ type: 'playing' });
      timers.push(setInterval(grabIcons, 2000));
      startMesh();
    } catch (e) { toastErr(e); showReady(); }
  };

  // Once the HUD is on screen, draw the tracker's item icons from the game's own graphics.
  const grabIcons = () => {
    if (hasRomIcons()) return;
    const M = window.Module;
    const module = M._rando_peek(0x10), sub = M._rando_peek(0x11);
    if ((module === 7 || module === 9) && sub === 0 && captureRomIcons(M)) paintOwn();
  };

  const snapshot = () => {
    const mem = readMem();
    if (!mem) return;
    const key = mem.join();
    if (key === lastMemKey) return;
    lastMemKey = key;
    snaps[me] = mem;
    send({ type: 'snapshot', mem });
    paintOwn();
  };

  const paintOwn = () => ownTracker?.update({ mem: snaps[me], groups: groups[me] });

  // ---- side panel ----------------------------------------------------------------------------
  let paneKey = '';
  let viewing = null;
  const paintPane = () => {
    const pane = $('#pane', view);
    if (!pane) return;
    $$('[data-tab]', view).forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    if (tab === 'players') {
      const html = state.players.map(p => {
        const total = groups[p.id]?.reduce((n, g) => n + g.total, 0) || state.total_locations || 0;
        const s = summarize(snaps[p.id]);
        const pct = total ? Math.round(100 * p.checks / total) : 0;
        return `<div class="dung"><div class="row"><b style="flex:1"><i class="dot ${p.online ? 'on' : ''}"></i>${esc(p.name)}</b>
          <span class="count">${p.checks}/${total}</span>${p.id === me ? '' : `<button class="ghost small" data-view="${p.id}">${viewing === p.id ? 'Hide' : 'Tracker'}</button>`}</div>
          <div class="bar"><div style="width:${pct}%"></div></div>
          ${state.progress?.players?.[p.id] ? `<div class="muted" style="font-size:.78rem">Main path ${state.progress.players[p.id].done}/${state.progress.players[p.id].total}${p.goal ? ' · beat the game' : ''}</div>` : ''}
          ${s ? `<div class="stats"><span>❤ <b>${s.health}/${s.hearts}</b></span><span>Rupees <b>${s.rupees}</b></span></div>` : ''}
          ${p.received.length ? `<div class="muted" style="font-size:.78rem">Got: ${esc(p.received.slice(-6).map(r => r.item).join(', '))}${p.received.length > 6 ? '…' : ''}</div>` : ''}</div>`;
      }).join('');
      const key = 'players:' + JSON.stringify([html, viewing]);
      if (key === paneKey) return;
      paneKey = key;
      pane.innerHTML = html + '<div id="ptrk"></div>' + (state.is_host ? '<div class="row" style="padding:8px"><button class="ghost small" id="pairtv2">Pair a TV</button></div>' : '');
      const pt2 = $('#pairtv2', pane);
      if (pt2) pt2.onclick = pairTv;
      $$('[data-view]', pane).forEach(b => { b.onclick = () => { viewing = viewing === +b.dataset.view ? null : +b.dataset.view; paneKey = ''; paintPane(); }; });
      if (viewing) { const t = createTracker($('#ptrk', pane)); t.update({ mem: snaps[viewing], groups: groups[viewing] }); }
    } else if (tab === 'log') {
      const html = `<ul class="plain log">${state.log.slice().reverse().map(e => `<li><span><b>${new Date(e.t * 1000).toLocaleTimeString()}</b> ${esc(e.text)}</span></li>`).join('')}</ul>`;
      if (html === paneKey) return;
      paneKey = html; pane.innerHTML = html;
    } else if (tab === 'tools') {
      paneKey = 'tools';
      pane.innerHTML = `<div class="stack" style="padding:10px"><p class="muted">Test room: these write into your running game.</p>
        <button id="t-items">Give every item, full hearts and magic</button>
        <button class="ghost" id="t-heal">Refill hearts and magic</button>
        <button class="ghost" id="t-walls">Walk through walls: off</button>
        <button class="ghost" id="t-heart">Drop a heart piece next to me</button>
        <p class="muted" style="font-size:.8rem">Heart pieces to try: <b>Cave 45</b> is on the south-west screen (light world, row 7 column 3 of the map, the cave on the ledge);
        the <b>Graveyard Cave</b> is in the cliff above the graveyard (row 3 column 5). Pick up the heart in each and check the Log tab: it should
        name the cave you are in.</p></div>`;
      const M = () => window.Module;
      $('#t-items', pane).onclick = () => M()?._rando_poke && (giveEverything(M()), toast('Items given'));
      $('#t-heart', pane).onclick = () => M()?._rando_spawn_heart && spawnHeart(M());
      $('#t-heal', pane).onclick = () => M()?._rando_poke && refillHealth(M());
      $('#t-walls', pane).onclick = e => { if (M()?._rando_poke) e.target.textContent = 'Walk through walls: ' + (toggleWalls(M()) ? 'on' : 'off'); };
    } else if (tab === 'spoiler') {
      paneKey = 'spoiler';
      if (spoilerText) {
        pane.innerHTML = `<div class="row"><button class="small" id="dl">Download .txt</button><button class="ghost small" id="hide">Hide</button></div><pre class="spoiler">${esc(spoilerText)}</pre>`;
        $('#dl', pane).onclick = () => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([spoilerText], { type: 'text/plain' }));
          a.download = `spoiler-${code}.txt`; a.click();
        };
        $('#hide', pane).onclick = () => { spoilerText = null; paintPane(); };
      } else {
        pane.innerHTML = '<p class="muted">This shows every item in the seed, for everyone. Only you (the host) can see it.</p><button id="reveal">Reveal spoiler</button>';
        $('#reveal', pane).onclick = async () => {
          try { spoilerText = spoilerToText(await api(`/api/rooms/${code}/spoiler`)); paintPane(); } catch (e) { toastErr(e); }
        };
      }
    }
  };

  const paint = () => {
    if (disposed) return;
    if (state.status !== 'started') { gameBuilt = false; paintLobby(); return; }
    if (!gameBuilt) {
      gameBuilt = true;
      view.innerHTML = gameHtml();
      $$('[data-tab]', view).forEach(b => { b.onclick = () => { tab = b.dataset.tab; paneKey = ''; paintPane(); }; });
      const stage = $('#stage', view);
      let dropTouch = null;
      const setFs = on => {
        stage.classList.toggle('fs', on);
        document.body.classList.toggle('fs-lock', on);
        $('#fs', view).textContent = on ? '✕' : '⛶';
        dropTouch?.(); dropTouch = on ? createTouchControls(stage, () => app.profile.prefs) : null;
      };
      const exitFs = () => { if (document.fullscreenElement) document.exitFullscreen?.(); setFs(false); };
      document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && stage.classList.contains('fs')) setFs(false); });
      $('#fs', view).onclick = async () => {
        if (stage.classList.contains('fs')) return exitFs();
        setFs(true);
        // iPhones have no element fullscreen: the .fs class alone fills the screen there.
        try { await stage.requestFullscreen?.(); await screen.orientation?.lock?.('landscape'); } catch {}
      };
      cleanups.push(() => { dropTouch?.(); document.body.classList.remove('fs-lock'); });
      ownTracker = createTracker($('#trk', view), { wide: true });
      if (engine.running) overlay(''); else showReady();
    }
    paintPane();
    paintOwn();
  };

  connect();
  paint();
  if (state.status === 'started') await refresh();
  timers.push(setInterval(refresh, 4000));

  return () => {
    disposed = true;
    timers.forEach(clearInterval);
    clearInterval(pingTimer);
    ws?.close();
    mesh?.close();
    stopGamepad();
    cleanups.forEach(f => f());
  };
}

function spoilerToText(sp) {
  const lines = [`Spoiler for room ${sp.code} (seed ${sp.seed})`, '', '== Playthrough =='];
  for (const s of sp.playthrough) {
    lines.push(`Sphere ${s.sphere}:`);
    for (const e of s.entries) lines.push(`  ${e.player}: ${e.loc} -> ${e.item}${e.for !== e.player ? ` (for ${e.for})` : ''}`);
  }
  lines.push('', '== Locations ==');
  for (const p of sp.players) {
    lines.push('', `${p.name}${p.start.length ? ` (starts with ${p.start.join(', ')})` : ''}:`);
    for (const l of p.locations) lines.push(`  ${l.loc}: ${l.item}${l.for !== p.name ? ` (for ${l.for})` : ''}`);
  }
  return lines.join('\n');
}
