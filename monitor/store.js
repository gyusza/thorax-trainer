// Everything is kept in this browser: settings in localStorage, sessions in IndexedDB.
const KEY = 'ski-monitor';
const DEFAULTS = { threshold: 150, level: '', goal: '', minutes: 30, beeps: true, voice: false, pauseMusic: true, custom: [], favourites: [], plan: null, challenges: [], spotifyClientId: '', spotifyDevice: '' };
let state; try { state = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { state = { ...DEFAULTS }; }
export const settings = state;
export function save(patch = {}) { Object.assign(state, patch); localStorage.setItem(KEY, JSON.stringify(state)); }

let dbp;
const db = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open(KEY, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('sessions', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; no(r.error); };
});
const run = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('sessions', mode), q = fn(t.objectStore('sessions')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
export const putSession = s => run('readwrite', o => o.put(s));
export const deleteSession = id => run('readwrite', o => o.delete(id));
export const allSessions = async () => (await run('readonly', o => o.getAll())).sort((a, b) => b.date.localeCompare(a.date));

export const backup = async () => JSON.stringify({ app: KEY, version: 1, settings: state, sessions: await allSessions() });
export async function restore(text) {
  const b = JSON.parse(text);
  if (b.app !== KEY || !Array.isArray(b.sessions) || typeof b.settings !== 'object') throw new Error('This is not a backup from this app');
  const good = b.sessions.filter(s => s && typeof s.id === 'string' && typeof s.date === 'string' && Array.isArray(s.samples) && Array.isArray(s.steps) && s.bests);
  for (const s of good) await putSession(s);
  save(Object.fromEntries(Object.keys(DEFAULTS).filter(k => k in b.settings && Array.isArray(b.settings[k]) === Array.isArray(DEFAULTS[k])).map(k => [k, b.settings[k]])));
  return good.length;
}
