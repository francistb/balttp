const KEY = 'balttp.token';

export const token = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const setToken = t => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* private mode */ } };

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body, form, auth = true } = {}) {
  const headers = {};
  if (auth && token()) headers.Authorization = 'Bearer ' + token();
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(path, { method: body !== undefined || form ? (method === 'GET' ? 'POST' : method) : method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && auth) window.dispatchEvent(new Event('balttp:unauth'));
    throw new ApiError(res.status, typeof data.detail === 'string' ? data.detail : res.statusText);
  }
  return data;
}
