import { api, setToken } from '../api.js';
import { $, esc } from '../ui.js';

export async function mount(view, { invite, next }) {
  view.innerHTML = `
    <div class="card center stack">
      <h1>A Link to the Past</h1>
      <p class="muted">Multiworld randomizer in your browser. This server is invite-only.</p>
      <label class="field">Invite code<input type="text" id="invite" value="${esc(invite)}" autocomplete="off"></label>
      <label class="field">Your name<input type="text" id="name" maxlength="24" autocomplete="nickname"></label>
      <button id="go">Join</button>
      <p id="msg" class="err"></p>
    </div>`;
  const go = async () => {
    $('#msg', view).textContent = '';
    try {
      const r = await api('/api/profiles', { method: 'POST', auth: false, body: { invite: $('#invite', view).value, name: $('#name', view).value } });
      setToken(r.token);
      location.hash = next || '#/';
      location.reload();
    } catch (e) { $('#msg', view).textContent = e.message; }
  };
  $('#go', view).onclick = go;
  view.querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
  (invite ? $('#name', view) : $('#invite', view)).focus();
  return () => {};
}
