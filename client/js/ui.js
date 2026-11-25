export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
export function toast(msg, isErr = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = isErr ? 'err' : '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), isErr ? 6000 : 2500);
}

export async function copyText(text, label = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(label); }
  catch { toast(text); }
}

export const ago = t => {
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 90) return 'just now';
  if (s < 5400) return Math.round(s / 60) + ' min ago';
  if (s < 129600) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
};

// In-page replacement for prompt(), which some embedded browsers do not support.
export function askText(title, hint, placeholder = '', { prefill = '', maxLength = 24 } = {}) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<form class="card stack"><h2>${esc(title)}</h2><p class="muted">${esc(hint)}</p>
      <input type="text" autocomplete="off" autocapitalize="characters" placeholder="${esc(placeholder)}" value="${esc(prefill)}" maxlength="${maxLength}">
      <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" data-cancel>Cancel</button><button type="submit">OK</button></div></form>`;
    // The running game listens for keys on the page, so keep typing here away from it and handle Enter ourselves.
    const guard = e => {
      if (!wrap.contains(e.target)) return;
      e.stopImmediatePropagation();
      if (e.type === 'keydown' && e.key === 'Enter') { e.preventDefault(); wrap.querySelector('form').requestSubmit(); }
      if (e.type === 'keydown' && e.key === 'Escape') done(null);
    };
    const events = ['keydown', 'keyup', 'keypress'];
    events.forEach(t => window.addEventListener(t, guard, true));
    const done = value => { events.forEach(t => window.removeEventListener(t, guard, true)); wrap.remove(); resolve(value); };
    wrap.querySelector('[data-cancel]').onclick = () => done(null);
    wrap.querySelector('form').onsubmit = e => { e.preventDefault(); done(wrap.querySelector('input').value.trim() || null); };
    document.body.appendChild(wrap);
    wrap.querySelector('input').focus();
  });
}

// In-page replacement for confirm(), for the same reason.
export function confirmBox(title, message, okLabel = 'OK', cancelLabel = 'Cancel') {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<form class="card stack"><h2>${esc(title)}</h2><p class="muted">${esc(message)}</p>
      <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" data-cancel>${esc(cancelLabel)}</button><button type="submit" class="danger">${esc(okLabel)}</button></div></form>`;
    const done = v => { wrap.remove(); resolve(v); };
    wrap.querySelector('[data-cancel]').onclick = () => done(false);
    wrap.querySelector('form').onsubmit = e => { e.preventDefault(); done(true); };
    document.body.appendChild(wrap);
    wrap.querySelector('button[type=submit]').focus();
  });
}
