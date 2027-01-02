// Spotify remote control: sign in (PKCE, no secret), read playlists, and start songs on your own Spotify device.
import { settings } from './store.js';
import { spotifyId } from './workouts.js';
const KEY = 'ski-spotify', SCOPES = 'user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative';
export const redirectUri = () => location.origin + '/';
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));
let token = null; try { token = JSON.parse(localStorage.getItem(KEY)); } catch {}
const keep = t => { token = t; t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY); };
export const signedIn = () => !!token;
export const signOut = () => keep(null);

export async function signIn() {
  const verifier = random(), state = random();
  localStorage.setItem(KEY + '-login', JSON.stringify({ verifier, state }));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.href = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: settings.spotifyClientId, response_type: 'code', redirect_uri: redirectUri(), state, scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge });
}
async function tokenRequest(body) {
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: settings.spotifyClientId, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Spotify sign-in failed: ' + (j.error_description || j.error || r.status)); e.code = j.error; throw e; }
  keep({ access: j.access_token, refresh: j.refresh_token || (token && token.refresh), until: Date.now() + (j.expires_in - 60) * 1000 });
}
// Call on page load. Resolves to true if we just came back from Spotify's sign-in page.
export async function finishSignIn() {
  const q = new URLSearchParams(location.search); if (!q.has('state')) return false;
  history.replaceState(null, '', location.pathname);
  let login; try { login = JSON.parse(localStorage.getItem(KEY + '-login')); } catch {}
  localStorage.removeItem(KEY + '-login');
  if (!login || login.state !== q.get('state')) throw new Error('Spotify sign-in did not match. Please try again.');
  if (!q.get('code')) throw new Error('Spotify sign-in was cancelled');
  await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: login.verifier });
  return true;
}
let refreshing = null;
async function api(method, path, body, retried) {
  if (!token) throw new Error('Connect Spotify in Settings first');
  if (Date.now() > token.until) {
    refreshing ||= tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refresh }).catch(e => { if (e.code === 'invalid_grant') { keep(null); throw new Error('Spotify needs you to sign in again (Settings)'); } throw e; }).finally(() => refreshing = null);
    await refreshing;
  }
  const r = await fetch(path.startsWith('https://api.spotify.com/') ? path : 'https://api.spotify.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + token.access, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  if (r.status === 401 && !retried) { token.until = 0; return api(method, path, body, true); }
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const reason = j && j.error && (j.error.reason || j.error.message), e = new Error(r.status === 429 ? 'Spotify is limiting requests; try again shortly' : 'Spotify: ' + (reason || r.status));
    e.status = r.status; throw e;
  }
  return j;
}

export async function playlist(link) {
  const id = spotifyId(link, 'playlist'); if (!id) throw new Error('That is not a Spotify playlist link');
  let info, url = `/playlists/${id}/items?limit=50`; const tracks = [];
  try {
    info = await api('GET', `/playlists/${id}?fields=name`);
    while (url && tracks.length < 300) {
      const p = await api('GET', url); url = p.next;
      for (const x of p.items) { const t = x.item || x.track; if (t && t.type === 'track' && t.uri.startsWith('spotify:track:')) tracks.push({ uri: t.uri, title: t.name + ' – ' + t.artists.map(a => a.name).join(', '), seconds: Math.round(t.duration_ms / 1000) }); }
    }
  } catch (e) { if (e.status === 403 || e.status === 404) throw new Error('Spotify does not let apps read this playlist. Its own mixes are off limits; copy the songs to a playlist of yours.'); throw e; }
  return { name: info.name, tracks };
}
export async function findSong(title) {
  const r = await api('GET', '/search?' + new URLSearchParams({ q: title.replace(/[–—]/g, ' '), type: 'track', limit: 1 })), t = r.tracks.items[0];
  return t ? { uri: t.uri, title: t.name + ' – ' + t.artists.map(a => a.name).join(', ') } : null;
}
export const devices = async () => (await api('GET', '/me/player/devices')).devices.filter(d => d.id && !d.is_restricted);
export const nowPlaying = () => api('GET', '/me/player');
async function command(method, path, body) {
  const list = await devices();
  const d = list.find(x => x.id === settings.spotifyDevice) || list.find(x => x.is_active) || list[0];
  if (!d) throw new Error('No Spotify device found. Open Spotify, play any song for a second, then try again.');
  return api(method, `${path}${path.includes('?') ? '&' : '?'}device_id=${encodeURIComponent(d.id)}`, body);
}

// Music that follows a workout. It holds what should be playing and brings Spotify in line, one command at a time.
export class Conductor {
  constructor(link, onError) { this.context = spotifyId(link || '', 'playlist'); this.onError = onError; this.want = null; this.paused = false; this.now = null; this.playing = false; this.resume = null; this.queue = Promise.resolve(); }
  get used() { return !!this.now; }
  // Song on the interval: play it. No song: carry on with the playlist where it left off.
  step(song) { this.want = song && song.uri ? { key: song.uri + '@' + (song.at || 0), song } : this.context ? { key: 'playlist' } : null; return this.sync(); }
  pause() { this.paused = true; return this.sync(); }
  unpause() { this.paused = false; return this.sync(); }
  next() { if (this.now) return this.enqueue(() => command('POST', '/me/player/next')); }
  enqueue(fn) { return this.queue = this.queue.then(fn).catch(e => this.onError(e.message)); }
  sync() { return signedIn() ? this.enqueue(() => this.apply()) : this.queue; }
  async apply() {
    if (this.paused) { if (this.playing) { this.playing = false; await command('PUT', '/me/player/pause'); } return; }
    const want = this.want; if (!want) return;
    if (want.key === this.now) { if (!this.playing) { await command('PUT', '/me/player/play'); this.playing = true; } return; }
    if (this.now === 'playlist') {
      const n = await nowPlaying().catch(() => null);
      if (n && n.item && n.context && n.context.uri === 'spotify:playlist:' + this.context) this.resume = { uri: n.item.uri, at: n.progress_ms };
    }
    const r = this.resume;
    await command('PUT', '/me/player/play', want.song
      ? { uris: Array(5).fill(want.song.uri), position_ms: (want.song.at || 0) * 1000 }   // repeated in case the interval outlasts the song
      : { context_uri: 'spotify:playlist:' + this.context, ...(r && { offset: { uri: r.uri }, position_ms: r.at }) });
    this.now = want.key; this.playing = true;
  }
}
