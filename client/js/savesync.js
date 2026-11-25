import { token } from './api.js';
import { confirmBox } from './ui.js';

// Keeps a copy of the game's save file on the server so a player can pick the game up in another browser or device.
// The server numbers every upload (revision); this browser remembers the revision it last synced and whether it has
// changes the server has not seen. Two devices saving in turn is fine; two diverging copies ask the player which to keep.
export function createSaveSync(code, slot) {
  const metaKey = `savesync:${slot}`;
  const url = `/api/rooms/${code}/save`;
  const auth = () => ({ Authorization: 'Bearer ' + token() });
  const meta = () => { try { return { rev: 0, dirty: false, ...JSON.parse(localStorage.getItem(metaKey) || '{}') }; } catch { return { rev: 0, dirty: false }; } };
  const setMeta = m => { try { localStorage.setItem(metaKey, JSON.stringify(m)); } catch { /* private mode: sync still works for this session */ } };

  return {
    meta, setMeta,
    // The server's copy, or null when there is none (or it cannot be reached: the local save is used then).
    async pull() {
      try {
        const res = await fetch(url, { headers: auth(), cache: 'no-store' });
        if (!res.ok) return null;
        return { rev: Number(res.headers.get('X-Save-Rev')), updated: Number(res.headers.get('X-Save-Updated')), data: new Uint8Array(await res.arrayBuffer()) };
      } catch { return null; }
    },
    async push(data, base, force = false, keepalive = false) {
      const res = await fetch(`${url}?base=${base}${force ? '&force=true' : ''}`, { method: 'PUT', headers: auth(), body: data, keepalive });
      if (!res.ok) { const e = new Error((await res.json().catch(() => ({}))).detail || 'Save backup failed'); e.status = res.status; throw e; }
      return res.json();
    },
    // true: take the server's copy, false: keep this device's.
    askWhich(remote) {
      return confirmBox('Two copies of this game',
        `This device has progress that was never uploaded, and another device saved newer progress on ${new Date(remote.updated * 1000).toLocaleString()}. ` +
        'Use the other device\'s save (this device\'s unsynced progress is dropped), or keep this device\'s (the other copy is replaced)?', 'Use the other save', 'Keep this device\'s');
    },
  };
}
