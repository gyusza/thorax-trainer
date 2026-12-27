import { SkiMeter, FakeSkier } from './core.js';
import * as W from './workouts.js';
import { LIBRARY, PLANS } from './library.js';
import { supported, machineLink, heartLink } from './ble.js';
import { settings, save, putSession, deleteSession, allSessions, backup, restore } from './store.js';
import * as spotify from './spotify.js';

/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
const now = () => performance.now() / 1000;
// h('div.card', { onclick }, ...children). Text is always inserted as text, never as HTML.
function h(tag, props, ...kids) {
  if (props instanceof Node || typeof props !== 'object' || props === null || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [name, ...cls] = tag.split('.'), e = document.createElement(name); if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== null) k in e && k !== 'list' ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false && x !== ''));
  return e;
}
const btn = (text, onclick, cls = '', props = {}) => h('button' + (cls && '.' + cls), { type: 'button', onclick, ...props }, text);
const field = (label, input) => h('label.f', label, input);
const select = (options, value, onchange, props = {}) => { const s = h('select', { onchange: () => onchange(s.value), ...props }, options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v }, t); })); s.value = value; return s; };
const bar = x => { const i = h('i'); i.style.width = Math.round(x * 100) + '%'; return h('div.bar', i); };
const svg = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
let toastTimer; function toast(t, ms = 5000) { $('toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').textContent = '', ms); }
function download(name, text, type) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
function confirmButton(text, sure, fn, cls = 'danger') { let armed = 0; const b = btn(text, () => { if (Date.now() - armed < 4000) return fn(); armed = Date.now(); b.textContent = sure; setTimeout(() => b.textContent = text, 4000); }, cls); return b; }
const attempt = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, 8000); } };
const dateText = d => new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fileName = s => 'ski-' + W.dayKey(s.date) + '-' + s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);

/* ---------- devices ---------- */
const meter = new SkiMeter();
let logText = '', recording = [], recordStart = null, heart = { v: 0, t: -99 }, demo = null, packets = 0;
const log = t => { logText = (logText + new Date().toLocaleTimeString() + '  ' + t + '\n').slice(-40000); const p = $('log'); if (p) p.textContent = logText; };
function onPacket(raw, bytes) {
  const t = now(); packets++;
  meter.add(raw, t);
  if (bytes) { recordStart ??= t; if (recording.length < 200000) recording.push([Math.round((t - recordStart) * 1000), raw, bytes]); }
  if (live && !live.started && meter.strokes > live.strokes0) start();
}
const refreshDevices = () => { const d = $('devices'); if (d) d.replaceWith(deviceCard()); };
const machine = machineLink(onPacket, refreshDevices, log);
const strap = heartLink(v => heart = { v, t: now() }, refreshDevices, t => log('Heart rate: ' + t));
const bpm = () => now() - heart.t < 5 ? heart.v : 0;
function stopDemo() { if (demo) { clearInterval(demo); demo = null; meter.reset(); meter.brakes = []; } }
function toggleDemo() {
  if (demo) stopDemo(); else {
    meter.reset(); meter.brakes = []; const f = new FakeSkier(); let last = now();
    demo = setInterval(() => { const t = now(), raw = f.step(Math.min(0.5, t - last)); last = t; onPacket(raw); }, 60);
  }
  refreshDevices();
}
let showAll = false;
function deviceCard() {
  const line = (name, link, connect) => h('div.row.between', h('div.grow', h('h3', name), h('p.small' + (link.ok && link.connected ? '.ok' : '.dim'), link.text)),
    btn(link.connected ? 'Disconnect' : 'Connect', () => link.connected ? link.stop() : connect(), link.connected || link === strap ? '' : 'main', { disabled: link.busy || !supported() }));
  return h('section.card', { id: 'devices' },
    !supported() && h('p.bad', 'This browser has no Web Bluetooth. Use Chrome or Edge on a computer or Android, or the Bluefy app on iPhone and iPad.'),
    line('Ski machine', machine, () => { stopDemo(); machine.connect(showAll); }), line('Heart rate: Polar watch or strap', strap, () => strap.connect()),
    !strap.connected && h('details.small', h('summary', 'Use your Polar watch for heart rate'), h('ol', h('li', 'On the watch choose Start training and pick your sport, but don\'t start yet.'), h('li', 'Open the quick menu or Settings and turn on Share heart rate (on some watches: Share HR with other devices).'), h('li', 'Press Connect here and pick the watch, then accept on the watch.'), h('li', 'Start recording on the watch as usual. It keeps sharing while it records.'))),
    h('div.row', !machine.connected && btn(demo ? 'Stop demo' : 'Try with demo data', toggleDemo, 'plain'),
      !machine.connected && supported() && h('label.c.small', h('input', { type: 'checkbox', checked: showAll, onchange: e => showAll = e.target.checked }), 'List every Bluetooth device')));
}

/* ---------- sound ---------- */
let audio;
function unlockAudio() { try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} }
function beep(freq, len = 0.12) { if (!settings.beeps || !audio) return; const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.frequency.value = freq; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len); }
function say(t) { if (settings.voice && window.speechSynthesis) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } }

/* ---------- workouts ---------- */
const workouts = () => [...settings.custom, ...LIBRARY];
const byId = id => workouts().find(w => w.id === id);
const nameOf = id => (byId(id) || { name: 'Deleted workout' }).name;
const minutes = w => Math.max(1, Math.round(W.estimate(W.flatten(w)) / 60));
const targetText = s => { const w = W.resolveWatts(s.watts, settings.threshold); return [w && W.rangeText(w) + ' W', s.spm && W.rangeText(s.spm) + ' spm', s.hr && W.rangeText(s.hr) + ' bpm', s.res && 'Resistance ' + s.res].filter(Boolean).join(' · '); };
function shape(steps, current) {   // interval overview: width is length, height is target effort
  return h('div.steps', { 'aria-hidden': 'true' }, steps.map((s, i) => {
    const w = W.resolveWatts(s.watts, 100 * (s.watts && s.watts.pct ? 1 : 100 / settings.threshold)), rest = W.isRest(s);
    const p = w ? (w.lo ?? w.hi * 0.8) : rest ? 40 : 80, e = h('i' + (rest ? '.rest' : '') + (i < current ? '.past' : ''));
    e.style.flexGrow = s.length.s || (s.length.m || 1200) / 4; e.style.height = Math.max(14, Math.min(100, p * 0.75)) + '%'; return e;
  }));
}
const recommended = () => {
  const recent = new Set(sessions.slice(0, 2).map(s => s.workoutId)), score = w => (w.level === settings.level ? 2 : 0) + (w.focus === settings.goal ? 2 : 0) - Math.abs(minutes(w) - settings.minutes) / 15 - (recent.has(w.id) ? 3 : 0) - (w.focus === 'Test' ? 2 : 0);
  return [...LIBRARY].sort((a, b) => score(b) - score(a)).slice(0, 3);
};
function workoutCard(w) {
  const fav = settings.favourites.includes(w.id);
  return h('article.card', h('div.row.between', h('h3.grow', w.name), btn(fav ? 'Saved' : 'Save', () => { save({ favourites: fav ? settings.favourites.filter(x => x !== w.id) : [...settings.favourites, w.id] }); render(); }, 'plain', { 'aria-pressed': fav, ariaLabel: (fav ? 'Remove from saved: ' : 'Save ') + w.name })),
    h('p.small.dim', `${minutes(w)} min · ${w.level} · ${w.focus}${w.builtin ? '' : ' · Yours'}`), shape(W.flatten(w)), btn('Open', () => go('workout', w.id)));
}
const free = (name, length) => ({ id: '', name, level: '', focus: '', note: '', playlist: '', blocks: [{ repeat: 1, steps: [{ length, name }] }] });

/* ---------- live session ---------- */
let live = null, sessions = [];
function open(workout) {
  if (live) return;
  unlockAudio();
  const steps = W.flatten(workout);
  live = { workout, steps, runner: new W.Runner(steps), started: false, running: false, last: now(), samples: [], strokes0: meter.strokes, dist: meter.dist, strokes: 0, lastStrokes: meter.strokes, idle: 0, autoPaused: false,
    music: new spotify.Conductor(workout.playlist, m => { if (live) { live.musicNote = m; } toast(m, 8000); }), id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), date: null, demo: !!demo, ui: {} };
  document.body.classList.add('live'); drawLive();
}
function start() {
  if (!live || live.running) return;
  const first = !live.started;
  live.started = live.running = true; live.autoPaused = false; live.last = now(); live.dist = meter.dist; live.lastStrokes = meter.strokes; live.date ||= new Date().toISOString();
  if (demo) live.demo = true;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { if (live) live.lock = l; else l.release(); }).catch(() => {});
  if (first) announce(); else live.music.unpause();
  drawLive();
}
function pause(auto) { if (!live || !live.running) return; live.running = false; live.autoPaused = !!auto; if (settings.pauseMusic) live.music.pause(); drawLive(); }
function announce() {
  const s = live.runner.step; beep(880, 0.4); say([s.name, targetText(s).replaceAll('·', ',')].join(', ')); live.music.step(s.song);
}
const isFree = () => live.steps.length === 1 && !live.workout.id;
function tick() {
  if (!live) return;
  const t = now(), dt = Math.max(0, t - live.last); live.last = t;
  const dd = Math.max(0, meter.dist - live.dist), ds = Math.max(0, meter.strokes - live.lastStrokes); live.dist = meter.dist; live.lastStrokes = meter.strokes;
  if (live.autoPaused && ds > 0) return start();
  if (!live.running) return updateLive();
  const m = meter.read(t), r = live.runner; live.strokes += ds;
  live.idle = m.active ? 0 : live.idle + dt;
  if (isFree() && live.idle > 20 && (machine.connected || demo)) { pause(true); return; }
  const before = r.i, ev = r.tick(dt, dd), sec = Math.floor(r.elapsed);
  // One sample per second. After a phone nap the gap is left out rather than invented.
  if (!live.samples.length || sec > live.samples[live.samples.length - 1][0]) live.samples.push([sec, +m.watts.toFixed(1), +m.spm.toFixed(1), +r.dist.toFixed(1), bpm(), before]);
  if (ev.count) beep(520);
  if (ev.finished) return finish();
  if (ev.changed) { announce(); drawLive(); }
  if (sec % 15 === 0 && sec !== live.savedAt) { live.savedAt = sec; store().catch(() => {}); }
  updateLive();
}
function result() {
  const { samples, workout, runner } = live, w = samples.filter(s => s[1] > 0), res = W.stepResults(samples, live.steps, settings.threshold), hits = res.filter(r => r.hit !== null);
  return { id: live.id, date: live.date, workoutId: workout.id, name: workout.name, time: Math.round(runner.elapsed), dist: runner.dist, strokes: live.strokes, watts: W.avg(w, 1), spm: W.avg(samples, 2), hr: W.avg(samples, 4), threshold: settings.threshold,
    hit: hits.length ? hits.reduce((a, r) => a + r.hit * r.time, 0) / hits.reduce((a, r) => a + r.time, 0) : null, bests: W.sessionBests(samples), steps: live.steps, samples };
}
const store = async () => { if (live && live.started && !live.demo && live.runner.elapsed >= 60 && live.strokes >= 5) { const s = result(); await putSession(s); return s; } };
const finish = attempt(async () => {
  const l = live; if (!l) return; l.running = false; beep(1040, 0.7); say('Workout complete');
  let s = null; try { s = await store(); } catch (e) { toast('Could not save the workout: ' + e.message, 9000); }
  if (l.lock) l.lock.release().catch(() => {});
  live = null; document.body.classList.remove('live'); sessions = await allSessions();
  if (s) { go('session', s.id); toast('Workout saved'); } else { go('train'); if (l.started) toast(l.demo ? 'Demo workouts are not saved' : 'Not saved: under a minute, or no strokes'); }
});
function drawLive() {
  const { workout, runner: r, steps, ui } = live, s = r.step, tile = (k, label, cls = '') => { const b = h('b', '0'), g = h('span.goal', ''), e = h('div.tile' + cls, h('span', label), b, g); ui[k] = { e, b, g }; return e; };
  const btns = h('div.row', btn(live.running ? 'Pause' : live.started ? 'Resume' : 'Start', () => { unlockAudio(); live.running ? pause() : start(); }, 'main'),
    steps.length > 1 && live.started && btn('Back', () => { r.back(); announce(); drawLive(); }), steps.length > 1 && live.started && btn('Skip', () => { if (r.skip()) return finish(); announce(); drawLive(); }),
    live.started ? confirmButton('Finish', 'Tap again to finish', finish, 'danger') : btn('Close', () => finish()));
  ui.left = h('div.left'); ui.bar = h('i'); ui.total = h('p.dim'); ui.link = h('p.small');
  const hasMusic = workout.playlist || steps.some(x => x.song), next = r.next;
  $('view').replaceChildren(h('div.row.between', h('h1.grow', workout.name), ui.link),
    h('section.card.now', h('div.name', s.name + (s.round ? '  ' + s.round : '')), ui.left, h('div.bar', ui.bar), h('p', targetText(s)), next && h('p.dim', `Next: ${W.lengthText(next.length)} ${next.name}${targetText(next) ? ' · ' + targetText(next) : ''}`),
      !live.started && h('p.dim', 'Starts on your first stroke, or press Start.'), live.autoPaused && h('p.dim', 'Paused. Pull to carry on.')),
    h('div.grid', tile('watts', 'Watts (est.)'), tile('spm', 'Strokes/min'), tile('hr', 'Heart rate'), tile('dist', 'Distance (est.)'), tile('speed', 'Time per 1000 m'), tile('avg', 'Average watts')),
    btns, steps.length > 1 && h('section.card', shape(steps, r.i), ui.total), hasMusic && musicCard());
  updateLive();
}
function musicCard() {
  const s = live.runner.step.song, l = live.workout.playlist;
  live.ui.song = h('p', s && s.title ? s.title : l ? 'Playlist' : '–');
  return h('section.card', h('h3', 'Music'), live.ui.song,
    spotify.signedIn() ? h('div.row', btn('Next song', () => live.music.next()), btn('Restart music', () => { live.music.now = null; live.music.step(live.runner.step.song); })) : h('p.small.dim', 'Connect Spotify in Settings to have songs start by themselves.'),
    l && h('a', { href: playlistUrl(l), target: '_blank', rel: 'noopener' }, 'Open playlist in Spotify'));
}
const playlistUrl = l => 'https://open.spotify.com/playlist/' + W.spotifyId(l, 'playlist');
function updateLive() {
  const { ui, runner: r } = live, s = r.step, m = meter.read(now()), left = r.left(); if (!ui.left) return;
  ui.left.textContent = left.s !== undefined ? W.clock(Math.ceil(left.s)) : left.m !== undefined ? Math.ceil(left.m) + ' m' : W.clock(r.elapsed - r.t0);
  ui.bar.style.width = r.progress() * 100 + '%';
  const set = (k, text, kind, value, range) => { const u = ui[k]; u.b.textContent = text; const c = kind && live.running ? W.check(kind, value, range) : null; u.e.className = 'tile' + (c ? ' t-' + c : '');
    u.g.textContent = range ? (c === 'low' ? '▲ More: ' : c === 'high' ? '▼ Less: ' : c === 'ok' ? '✓ ' : 'Target ') + W.rangeText(range) : ''; };
  set('watts', Math.round(m.watts), 'watts', m.watts, W.resolveWatts(s.watts, settings.threshold)); set('spm', Math.round(m.spm), 'spm', m.spm, s.spm); set('hr', bpm() || '–', 'hr', bpm(), s.hr);
  set('dist', W.distance(r.dist)); set('speed', m.speed ? W.clock(1000 / m.speed) : '–'); set('avg', Math.round(W.avg(live.samples, 1)));
  if (ui.total) ui.total.textContent = `Interval ${r.i + 1} of ${live.steps.length} · ${W.clock(r.elapsed)} done · about ${W.clock(Math.max(0, W.estimate(live.steps.slice(r.i + 1)) + (left.s ?? (left.m || 0) / 4)))} left`;
  ui.link.textContent = demo ? 'Demo data' : machine.connected ? 'Machine connected' : 'Machine not connected'; ui.link.className = 'small ' + (machine.connected ? 'ok' : 'dim');
}
setInterval(tick, 200);
document.addEventListener('visibilitychange', () => { if (!document.hidden && live && live.running && navigator.wakeLock) navigator.wakeLock.request('screen').then(l => live ? live.lock = l : l.release()).catch(() => {}); });
window.addEventListener('beforeunload', e => { if (live && live.started) e.preventDefault(); });

/* ---------- pages ---------- */
const pages = {};
let route = ['train'];
const TABS = [['train', 'Train'], ['workouts', 'Workouts'], ['plans', 'Plans'], ['activity', 'Activity'], ['settings', 'Settings']];
const PARENT = { workout: 'workouts', edit: 'workouts', session: 'activity' };
function go(...r) { if (live) return; route = r; render(); scrollTo(0, 0); $('view').focus({ preventScroll: true }); }
function render() {
  if (live) return drawLive();
  $('view').replaceChildren(...pages[route[0]](...route.slice(1)).flat(9).filter(Boolean));
  $('nav').replaceChildren(...TABS.map(([id, t]) => { const b = btn(t, () => go(id)); if (id === (PARENT[route[0]] || route[0])) b.setAttribute('aria-current', 'page'); return b; }));
}

pages.train = () => {
  const plan = settings.plan && PLANS.find(p => p.id === settings.plan.id), day = plan && W.planStatus(plan, settings.plan.start, sessions).find(d => !d.done && W.dayKey(d.date) >= W.dayKey(new Date()));
  const mins = h('input', { type: 'number', min: 1, max: 600, value: 20, inputMode: 'numeric', ariaLabel: 'Minutes' }), metres = h('input', { type: 'number', min: 100, max: 100000, step: 100, value: 5000, inputMode: 'numeric', ariaLabel: 'Metres' });
  const goal = (el, make) => { if (el.checkValidity() && +el.value > 0) open(make(+el.value)); else el.reportValidity(); };
  return [h('h1', 'Train'), deviceCard(),
    !settings.level && onboarding(),
    h('section.card', h('h2', 'Just train'), btn('Free session', () => open(free('Free session', {})), 'main'),
      h('div.row', mins, h('span', 'minutes'), btn('Start time goal', () => goal(mins, n => free(n + ' minutes', { s: n * 60 })))), h('div.row', metres, h('span', 'metres'), btn('Start distance goal', () => goal(metres, n => free(n + ' m', { m: n }))))),
    day && [h('h2', 'Next in your plan: ' + dateText(day.date)), byId(day.workout) && workoutCard(byId(day.workout))],
    h('h2', settings.level ? 'Recommended for you' : 'Good places to start'), h('div.list', recommended().map(workoutCard))];
};
const LEVELS = ['Beginner', 'Intermediate', 'Expert'], FOCUS = ['Endurance', 'Technique', 'Threshold', 'Intervals', 'Sprint', 'Strength', 'Test'];
function onboarding() {
  const p = { level: 'Beginner', goal: 'Endurance', minutes: 30 };
  return h('section.card', h('h2', 'Set up your recommendations'), h('div.fields', field('Your level', select(LEVELS, p.level, v => p.level = v)), field('Main goal', select(FOCUS.slice(0, 6), p.goal, v => p.goal = v)), field('Usual length', select([[20, '20 min'], [30, '30 min'], [45, '45 min'], [75, '75 min']], 30, v => p.minutes = +v))),
    btn('Save', () => { save(p); render(); }));
}

const filter = { q: '', level: '', focus: '', length: '', only: '' };
pages.workouts = () => {
  const list = h('div.list'), draw = () => {
    const a = workouts().filter(w => (!filter.q || (w.name + ' ' + w.note).toLowerCase().includes(filter.q.toLowerCase())) && (!filter.level || w.level === filter.level || w.level === 'All levels') && (!filter.focus || w.focus === filter.focus)
      && (!filter.length || (filter.length === 's' ? minutes(w) <= 25 : filter.length === 'm' ? minutes(w) > 25 && minutes(w) <= 45 : minutes(w) > 45)) && (!filter.only || (filter.only === 'saved' ? settings.favourites.includes(w.id) : !w.builtin)));
    list.replaceChildren(...(a.length ? a.map(workoutCard) : [h('p.dim', 'No workouts match. Clear a filter or create your own.')]));
  };
  const f = (k, label, opts) => field(label, select([['', 'Any'], ...opts], filter[k], v => { filter[k] = v; draw(); })); draw();
  return [h('div.row.between', h('h1', 'Workouts'), btn('Create workout', () => go('edit', null), 'main')),
    h('div.fields', field('Search', h('input', { type: 'search', value: filter.q, oninput: e => { filter.q = e.target.value; draw(); } })), f('level', 'Level', LEVELS), f('focus', 'Focus', FOCUS), f('length', 'Length', [['s', 'Up to 25 min'], ['m', '26–45 min'], ['l', 'Over 45 min']]), f('only', 'Show', [['saved', 'Saved'], ['mine', 'Yours']])), list];
};
pages.workout = id => {
  const w = byId(id); if (!w) return pages.workouts();
  return [btn('‹ Workouts', () => go('workouts'), 'plain'), h('h1', w.name), h('p.dim', `${minutes(w)} min · ${w.level} · ${w.focus}`), w.note && h('p', w.note),
    h('section.card', shape(W.flatten(w)), w.blocks.map(b => h('div.block' + (b.repeat > 1 ? '.x' : ''), b.repeat > 1 && h('h3', b.repeat + ' times'), b.steps.map(s => h('div', h('b', W.lengthText(s.length) + ' ' + s.name), targetText(s) && h('p.small.dim', targetText(s)), s.song && h('p.small', '♪ ' + (s.song.title || 'Spotify song') + (s.song.at ? ' from ' + W.clock(s.song.at) : '') + (s.song.uri ? '' : ' (not found on Spotify yet)'))))))),
    w.playlist && h('a', { href: playlistUrl(w.playlist), target: '_blank', rel: 'noopener' }, 'Open playlist in Spotify'),
    h('div.row', btn('Start workout', () => open(w), 'main'), btn(w.builtin ? 'Copy and edit' : 'Edit', () => go('edit', w.id)), !w.builtin && confirmButton('Delete', 'Tap again to delete', () => { save({ custom: settings.custom.filter(x => x.id !== w.id) }); go('workouts'); }))];
};

/* ---------- interval builder ---------- */
let draft = null;
pages.edit = id => {
  const src = id && byId(id);
  if (!draft || draft.key !== id) draft = { key: id, asText: false, tracks: null, w: src ? { ...structuredClone(src), builtin: undefined, id: src.builtin ? '' : src.id, name: src.name + (src.builtin ? ' (mine)' : '') }
    : W.parseWorkouts('# My intervals\nlevel: Intermediate\nfocus: Intervals\n5:00 Warm up | 50-65%\n4x [\n3:00 Hard | 95-105%\n1:30 Easy | <60%\n]\n4:00 Cool down | <55%').workouts[0] };
  const d = draft, w = d.w, redraw = () => render(), leave = () => { const to = w.id || (src && src.id); draft = null; to ? go('workout', to) : go('workouts'); };
  const finishEdit = () => {
    if (d.asText) { const r = W.parseWorkouts(d.text); if (r.errors.length) return toast(r.errors.slice(0, 3).join('\n'), 9000);
      if (r.workouts.length > 1) { save({ custom: [...r.workouts.map(x => ({ ...x, id: 'my-' + Math.random().toString(36).slice(2, 10) })), ...settings.custom] }); draft = null; filter.only = 'mine'; go('workouts'); return toast(r.workouts.length + ' workouts added'); }
      Object.assign(w, r.workouts[0]); }
    const bad = $('view').querySelector('[aria-invalid=true]'); if (bad) { bad.focus(); return toast('Check the highlighted field'); }
    if (w.playlist && !W.spotifyId(w.playlist, 'playlist')) return toast('The playlist needs to be a Spotify playlist link');
    w.blocks = w.blocks.filter(b => b.steps.length); if (!w.blocks.length) return toast('Add at least one interval');
    w.name = w.name.trim() || 'My workout'; w.id ||= 'my-' + Math.random().toString(36).slice(2, 10); delete w.builtin;
    save({ custom: settings.custom.some(x => x.id === w.id) ? settings.custom.map(x => x.id === w.id ? w : x) : [w, ...settings.custom] }); draft = null; go('workout', w.id); toast('Workout saved');
  };
  const head = [btn('‹ Cancel', leave, 'plain'), h('div.row.between', h('h1', w.id ? 'Edit workout' : 'Create workout'), btn(d.asText ? 'Use the form' : 'Write or paste as text', () => {
    if (d.asText) { const r = W.parseWorkouts(d.text); if (r.errors.length) return toast(r.errors.slice(0, 3).join('\n'), 9000); if (r.workouts.length > 1) return toast('This text has several workouts. Press Save to add them all.'); Object.assign(w, r.workouts[0]); } else d.text = W.workoutText(w);
    d.asText = !d.asText; redraw(); }))];
  const foot = h('div.row', btn('Save workout', finishEdit, 'main'));
  if (d.asText) return [...head, h('p.small.dim', 'One interval per line: length, name, then targets and song, split by |. Watts can be 180-200W or 95-105% of your threshold. Start each new workout with #.'),
    h('textarea', { value: d.text, oninput: e => d.text = e.target.value, ariaLabel: 'Workout text', spellcheck: false }), foot];

  const input = (value, parse, set, props = {}) => { const e = h('input', { value, ...props, oninput: () => { const t = e.value.trim(), v = t ? parse(t) : null; const ok = t ? !!v : !props.required; e.setAttribute('aria-invalid', !ok); if (ok) set(v); } }); return e; };
  const opt = (o, k) => v => { if (v) o[k] = v; else delete o[k]; };
  const stepCard = (s, b, i) => h('div.step',
    h('div.fields', field('Length', input(W.lengthText(s.length), W.parseLength, v => s.length = v, { required: true, placeholder: '4:00 or 500m' })), field('Name', h('input', { value: s.name, oninput: e => s.name = e.target.value.replace(/[|\n]/g, ' ').trim() || 'Ski' })),
      field('Watts', input(W.wattsText(s.watts), W.parseWatts, opt(s, 'watts'), { placeholder: '180-200 or 95%' })), field('Strokes/min', input(W.rangeText(s.spm), W.parseRange, opt(s, 'spm'), { placeholder: '40-45' })),
      field('Heart rate', input(W.rangeText(s.hr), W.parseRange, opt(s, 'hr'), { placeholder: '<150' })), field('Resistance', input((s.res || '').replace(/M/g, ''), t => /^\d+(-\d+)?$/.test(t) && 'M' + t, opt(s, 'res'), { placeholder: '1-10' }))),
    h('div.fields', d.tracks && field('Song from playlist', select([['', s.song ? 'Keep: ' + (s.song.title || 'linked song') : 'No specific song'], ...d.tracks.map((t, n) => [String(n), `${t.title} (${W.clock(t.seconds)})`])], '', v => { if (v !== '') { const t = d.tracks[+v]; s.song = { uri: t.uri, title: t.title }; } redraw(); })),
      field('Song link or title', input(s.song ? s.song.title || s.song.uri : '', t => s.song && t === s.song.title ? s.song : W.parseSong(t), v => opt(s, 'song')(v), { placeholder: 'Optional' })),
      s.song && field('Start song at', input(s.song.at ? W.clock(s.song.at) : '', t => /^\d+:\d\d$/.test(t) && { s: t.split(':').reduce((a, x) => a * 60 + +x, 0) }, v => { if (v) s.song.at = v.s; else delete s.song.at; }, { placeholder: '0:00' }))),
    h('div.row', btn('Copy', () => { b.steps.splice(i + 1, 0, structuredClone(s)); redraw(); }), btn('Up', () => { [b.steps[i - 1], b.steps[i]] = [s, b.steps[i - 1]]; redraw(); }, '', { disabled: i === 0 }), btn('Down', () => { [b.steps[i + 1], b.steps[i]] = [s, b.steps[i + 1]]; redraw(); }, '', { disabled: i === b.steps.length - 1 }), btn('Remove', () => { b.steps.splice(i, 1); if (!b.steps.length) w.blocks.splice(w.blocks.indexOf(b), 1); redraw(); }, 'danger')));
  const newStep = () => ({ length: { s: 60 }, name: 'Ski' });
  const loadTracks = attempt(async () => { const p = await spotify.playlist(w.playlist); if (draft !== d) return; d.tracks = p.tracks; redraw(); toast(`${p.tracks.length} songs loaded from ${p.name}`); });
  const perSong = () => { w.blocks = [{ repeat: 1, steps: d.tracks.slice(0, 40).map((t, i) => ({ length: { s: t.seconds }, name: i % 2 ? 'Hard' : 'Easy', watts: i % 2 ? { lo: 90, hi: 100, pct: true } : { hi: 65, pct: true }, song: { uri: t.uri, title: t.title } })) }]; redraw(); };
  const all = w.blocks.flatMap(b => b.steps), missing = all.filter(s => s.song && !s.song.uri);
  const findSongs = attempt(async () => { let n = 0; for (const s of missing) { const t = await spotify.findSong(s.song.title); if (t) { Object.assign(s.song, t); n++; } } redraw(); toast(`Found ${n} of ${missing.length} songs. Check the titles match what you meant.`); });
  return [...head,
    h('section.card', h('div.fields', field('Name', h('input', { value: w.name, oninput: e => w.name = e.target.value })), field('Level', select(['All levels', ...LEVELS], w.level, v => w.level = v)), field('Focus', select(FOCUS, w.focus, v => w.focus = v))),
      field('Spotify playlist link', h('input', { type: 'url', value: w.playlist, placeholder: 'https://open.spotify.com/playlist/…', oninput: e => { w.playlist = e.target.value.trim(); d.tracks = null; } })),
      spotify.signedIn() ? h('div.row', btn('Load songs', loadTracks), d.tracks && d.tracks.length > 0 && btn('Make one interval per song', perSong), missing.length > 0 && btn(`Find ${missing.length} songs on Spotify`, findSongs)) : h('p.small.dim', 'Connect Spotify in Settings to pick songs from the playlist.'),
      h('p.small.dim', `Percentages use your threshold power, ${settings.threshold} W. Change it in Settings.`)),
    w.blocks.map((b, n) => h('section.block' + (b.repeat > 1 ? '.x' : ''), h('div.row.between', field('Repeat this block', h('input', { type: 'number', min: 1, max: 100, value: b.repeat, onchange: e => { b.repeat = Math.min(100, Math.max(1, Math.round(+e.target.value) || 1)); redraw(); } })),
      h('div.row', btn('Move block up', () => { w.blocks.splice(n - 1, 0, w.blocks.splice(n, 1)[0]); redraw(); }, 'plain', { disabled: n === 0 }), btn('Remove block', () => { w.blocks.splice(n, 1); redraw(); }, 'plain'))), b.steps.map((s, i) => stepCard(s, b, i)), btn('Add interval', () => { b.steps.push(newStep()); redraw(); }))),
    btn('Add block', () => { w.blocks.push({ repeat: 1, steps: [newStep()] }); redraw(); }), foot];
};

/* ---------- plans and challenges ---------- */
pages.plans = () => {
  const cur = settings.plan && PLANS.find(p => p.id === settings.plan.id), days = cur ? W.planStatus(cur, settings.plan.start, sessions) : [];
  const today = W.dayKey(new Date()), start = h('input', { type: 'date', value: W.dayKey(W.monday(W.addDays(new Date(), 6))), ariaLabel: 'Plan start week' });
  return [h('h1', 'Plans'),
    cur ? h('section.card', h('h2', cur.name), h('p.small.dim', `${days.filter(d => d.done).length} of ${days.length} sessions done`), bar(days.filter(d => d.done).length / days.length),
      h('div', days.map((d, i) => [(!i || days[i - 1].week !== d.week) && h('h3', 'Week ' + d.week), h('div.row.between', h('span.grow' + (d.done ? '.ok' : W.dayKey(d.date) < today ? '.dim' : ''), `${d.done ? '✓ ' : ''}${dateText(d.date)}: ${nameOf(d.workout)}${!d.done && W.dayKey(d.date) < today ? ' (missed)' : ''}`), btn('Open', () => go('workout', d.workout), 'plain', { ariaLabel: 'Open ' + nameOf(d.workout) }))])),
      h('div.row', btn('Add to calendar', () => download(cur.id + '-plan.ics', W.toICS(days.filter(d => W.dayKey(d.date) >= today), nameOf), 'text/calendar')), confirmButton('Leave plan', 'Tap again to leave', () => { save({ plan: null }); render(); })))
    : [h('p.dim', 'Pick a plan. Sessions tick off by themselves when you finish them.'), field('Start in the week of', start), h('div.list', PLANS.map(p => h('article.card', h('h3', p.name), h('p.small.dim', p.level), h('p', p.note), btn('Start this plan', () => { save({ plan: { id: p.id, start: W.monday(start.value ? start.value + 'T12:00' : new Date()).toISOString() } }); render(); }))))],
    h('h2', 'Monthly challenges'), h('div.list', W.CHALLENGES.map(c => { const on = settings.challenges.includes(c.id), s = W.challenge(c, sessions); return h('article.card', h('h3', c.name), on && [bar(s.progress), h('p.small' + (s.done ? '.ok' : '.dim'), s.done ? '✓ Done' : `${+s.have.toFixed(1)} of ${c.need} ${c.unit}`)],
      btn(on ? 'Leave' : 'Join', () => { save({ challenges: on ? settings.challenges.filter(x => x !== c.id) : [...settings.challenges, c.id] }); render(); })); }))];
};

/* ---------- activity ---------- */
function weekChart() {   // hours per week, last 8 weeks
  const w0 = W.monday(new Date()), weeks = Array.from({ length: 8 }, (_, i) => { const from = W.addDays(w0, (i - 7) * 7), to = W.addDays(from, 7); return { from, min: sessions.filter(s => new Date(s.date) >= from && new Date(s.date) < to).reduce((a, s) => a + s.time, 0) / 60 }; });
  const max = Math.max(30, ...weeks.map(x => x.min)), g = svg('svg', { viewBox: '0 0 400 130', role: 'img', 'aria-label': 'Minutes per week: ' + weeks.map(x => Math.round(x.min)).join(', ') });
  weeks.forEach((x, i) => { const H = x.min / max * 85, X = i * 50 + 13, label = new Date(x.from).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    if (H > 0) { const t = Math.min(4, H); g.append(svg('path', { d: `M${X} 108v${-(H - t)}q0 ${-t} ${t} ${-t}h${24 - 2 * t}q${t} 0 ${t} ${t}v${H - t}z`, fill: 'var(--acc)' }, svg('title', {}, `Week of ${label}: ${Math.round(x.min)} min`))); }
    const v = svg('text', { x: X + 12, y: 102 - H, 'text-anchor': 'middle' }), l = svg('text', { x: X + 12, y: 125, 'text-anchor': 'middle' }); v.textContent = x.min ? Math.round(x.min) : ''; l.textContent = i % 2 ? label : ''; g.append(v, l); });
  g.append(svg('line', { x1: 0, x2: 400, y1: 108, y2: 108, stroke: 'var(--line)' })); return g;
}
pages.activity = () => {
  const l = W.level(sessions), tile = (label, v) => h('div.tile.s', h('span', label), h('b', v));
  return [h('h1', 'Activity'), h('section.card', h('div.row.between', h('h2', 'Level ' + l.n), h('span.dim.small', l.to ? `${(l.to - l.hours).toFixed(1)} hours to level ${l.n + 1}` : 'Top level')), bar(l.progress)),
    h('div.grid', tile('Hours', l.hours.toFixed(1)), tile('Workouts', sessions.length), tile('Weeks in a row', W.streak(sessions))),
    !sessions.length ? h('p.dim', 'Your workouts, records and trends show up here after your first session.') : [h('section.card', h('h2', 'Minutes per week'), weekChart()),
      h('h2', 'History'), h('section.card', sessions.slice(0, showSessions).map(s => h('div.row.between', h('div.grow', h('b', s.name), h('p.small.dim', `${dateText(s.date)} · ${W.clock(s.time)} · ${W.distance(s.dist)} · ${Math.round(s.watts)} W${s.hit !== null ? ' · ' + Math.round(s.hit * 100) + '% on target' : ''}`)), btn('View', () => go('session', s.id), 'plain', { ariaLabel: 'View ' + s.name + ' ' + dateText(s.date) }))), sessions.length > showSessions && btn('Show more', () => { showSessions += 30; render(); }, 'plain'))],
    h('h2', 'Personal records'), h('div.grid', W.records(sessions).map(r => tile(r.label, r.text || '–'))),
    h('h2', 'Trophies'), h('div.list', W.trophies(sessions).map(t => h('article.card', h('h3' + (t.done ? '.ok' : ''), (t.done ? '✓ ' : '') + t.name), !t.done && [bar(t.have / t.need), h('p.small.dim', `${+t.have.toFixed(1)} of ${t.need} ${t.unit}`)])))];
};
let showSessions = 10;
function lineChart(s, col, label, unit) {
  const a = s.samples, W0 = 400, H = 170, L = 34, B = 22, T = 10, end = a[a.length - 1][0] || 1;
  // 5-second average keeps the line readable
  const v = a.map((x, i) => { const p = a.slice(Math.max(0, i - 4), i + 1); return p.reduce((q, y) => q + y[col], 0) / p.length; }), step = [10, 20, 25, 50, 100, 200, 500].find(x => Math.max(...v) / x <= 4) || 1000, max = Math.max(step, Math.ceil(Math.max(...v) / step) * step);
  const X = t => L + t / end * (W0 - L - 6), Y = y => T + (1 - y / max) * (H - T - B), g = svg('svg', { viewBox: `0 0 ${W0} ${H}`, role: 'img', 'aria-label': `${label} over time, average ${Math.round(W.avg(a, col))} ${unit}` });
  for (let y = 0; y <= max; y += step) { const t = svg('text', { x: L - 6, y: Y(y) + 4, 'text-anchor': 'end' }); t.textContent = y; g.append(svg('line', { x1: L, x2: W0, y1: Y(y), y2: Y(y), stroke: 'var(--line)' }), t); }
  [0, 0.5, 1].forEach(f => { const t = svg('text', { x: X(end * f), y: H - 4, 'text-anchor': f ? f === 1 ? 'end' : 'middle' : 'start' }); t.textContent = W.clock(end * f); g.append(t); });
  g.append(svg('path', { d: a.map((x, i) => (i ? 'L' : 'M') + X(x[0]).toFixed(1) + ' ' + Y(v[i]).toFixed(1)).join(''), fill: 'none', stroke: 'var(--acc)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  const cross = svg('line', { y1: T, y2: H - B, stroke: 'var(--dim)', visibility: 'hidden' }), tip = h('div.tip', { hidden: true }); g.append(cross);
  const box = h('div.chart', { onpointermove: e => { const r = g.getBoundingClientRect(), t = ((e.clientX - r.left) / r.width * W0 - L) / (W0 - L - 6) * end; let i = a.findIndex(x => x[0] >= t); if (i < 0) i = a.length - 1;
    const px = X(a[i][0]); cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible'); tip.hidden = false; tip.textContent = `${W.clock(a[i][0])}  ${Math.round(v[i])} ${unit}  ${s.steps[a[i][5]].name}`; tip.style.left = Math.min(r.width - 80, Math.max(80, px / W0 * r.width)) + 'px'; },
    onpointerleave: () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); } }, g, tip);
  return h('section.card', h('h3', `${label} (${unit})`), box);
}
function polarCard(s) {   // Polar has no way for other apps to write a distance, so make typing it in quick
  const km = (s.dist / 1000).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
  return h('section.card', h('h3', 'Add to Polar Flow'), h('div.row.between', h('b', km + ' km'), btn('Copy distance', attempt(async () => { await navigator.clipboard.writeText(km); toast('Copied ' + km + '. Paste it into the distance of this session in Polar Flow.'); }))),
    h('p.small.dim', 'Polar does not let other apps change a session, so this step stays manual.'));
}
pages.session = id => {
  const s = sessions.find(x => x.id === id); if (!s) return pages.activity();
  const res = W.stepResults(s.samples, s.steps, s.threshold), hr = res.some(r => r.hr), tile = (l, v) => h('div.tile.s', h('span', l), h('b', v));
  return [btn('‹ Activity', () => go('activity'), 'plain'), h('h1', s.name), h('p.dim', new Date(s.date).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })),
    h('div.grid', tile('Time', W.clock(s.time)), tile('Distance (est.)', W.distance(s.dist)), tile('Average watts', Math.round(s.watts)), tile('Strokes/min', Math.round(s.spm)), s.hr ? tile('Heart rate', Math.round(s.hr)) : tile('Strokes', s.strokes), tile('On target', s.hit === null ? '–' : Math.round(s.hit * 100) + '%')),
    lineChart(s, 1, 'Power', 'W'), hr && lineChart(s, 4, 'Heart rate', 'bpm'),
    h('section.card', h('h3', 'Intervals'), h('div.scroll', h('table', h('thead', h('tr', ['Interval', 'Time', 'Metres', 'Watts', 'Spm', hr && 'Bpm', 'On target'].filter(Boolean).map(t => h('th', { scope: 'col' }, t)))), h('tbody', res.map(r => h('tr', [r.step.name + (r.step.round ? ' ' + r.step.round : ''), W.clock(r.time), Math.round(r.dist), Math.round(r.watts), Math.round(r.spm), hr && Math.round(r.hr), r.hit === null ? '–' : Math.round(r.hit * 100) + '%'].filter(x => x !== false).map(t => h('td', String(t))))))))),
    polarCard(s),
    h('div.row', btn('Export for Strava', () => download(fileName(s) + '.tcx', W.toTCX(s), 'application/xml')), btn('Export CSV', () => download(fileName(s) + '.csv', W.toCSV(s), 'text/csv')),
      confirmButton('Delete', 'Tap again to delete', attempt(async () => { await deleteSession(s.id); sessions = await allSessions(); go('activity'); })))];
};

/* ---------- settings ---------- */
pages.settings = () => {
  const best = Math.max(0, ...sessions.map(s => s.bests.w1200 || 0)), sug = Math.round(best * 0.95), tick = (k, t) => h('label.c', h('input', { type: 'checkbox', checked: settings[k], onchange: e => save({ [k]: e.target.checked }) }), t);
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: attempt(async () => { const n = await restore(await file.files[0].text()); sessions = await allSessions(); render(); toast(n + ' workouts restored'); }) });
  const devs = h('div'), listDevices = attempt(async () => { const a = await spotify.devices(); devs.replaceChildren(a.length ? field('Play on', select([['', 'Whichever is active'], ...a.map(d => [d.id, d.name])], a.some(d => d.id === settings.spotifyDevice) ? settings.spotifyDevice : '', v => save({ spotifyDevice: v }))) : h('p.dim', 'No devices found. Open Spotify and play any song first.')); });
  return [h('h1', 'Settings'),
    h('section.card', h('h2', 'You'), h('div.fields', field('Threshold power (watts)', h('input', { type: 'number', min: 30, max: 600, value: settings.threshold, onchange: e => { const n = +e.target.value; if (n >= 30 && n <= 600) save({ threshold: n }); else e.target.value = settings.threshold; } })), field('Level', select([['', 'Not set'], ...LEVELS], settings.level, v => save({ level: v }))), field('Main goal', select([['', 'Not set'], ...FOCUS.slice(0, 6)], settings.goal, v => save({ goal: v }))), field('Usual length', select([[20, '20 min'], [30, '30 min'], [45, '45 min'], [75, '75 min']], settings.minutes, v => save({ minutes: +v })))),
      h('p.small.dim', 'Threshold power is what you could hold for about an hour. Built-in workouts scale to it.'), sug > 30 && sug !== settings.threshold && btn(`Use ${sug} W, from your best 20 minutes`, () => { save({ threshold: sug }); render(); })),
    h('section.card', h('h2', 'During a workout'), tick('beeps', 'Beep before each change'), tick('voice', 'Speak each interval'), tick('pauseMusic', 'Pause music when I pause')),
    h('section.card', h('h2', 'Spotify'), spotify.signedIn() ? [h('p.ok', 'Connected'), devs, h('div.row', btn('Choose device', listDevices), btn('Disconnect', () => { spotify.signOut(); render(); }))]
      : [h('p', 'Needs Spotify Premium and a free Client ID of your own:'), h('ol', h('li', 'Open ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ' and create an app with Web API ticked.'), h('li', 'Set its redirect URI to exactly ', h('b', spotify.redirectUri())), h('li', 'Paste its Client ID here. The Client Secret is not needed.')),
        (() => { const i = h('input', { value: settings.spotifyClientId, placeholder: 'Client ID', ariaLabel: 'Spotify Client ID', autocomplete: 'off' }); return h('div.row', i, btn('Connect Spotify', attempt(async () => { const v = i.value.trim(); if (!/^[0-9a-f]{32}$/i.test(v)) throw new Error('A Client ID is 32 letters and digits'); save({ spotifyClientId: v }); await spotify.signIn(); }), 'main')); })()]),
    h('section.card', h('h2', 'Your data'), h('p.small.dim', 'Workouts are stored only in this browser. Make a backup before clearing it or changing phone.'), h('div.row', btn('Save backup', attempt(async () => download('ski-backup-' + W.dayKey(new Date()) + '.json', await backup(), 'application/json'))), btn('Restore backup', () => file.click()), file)),
    h('details.card', h('summary', 'Connection log'), h('p.small', `Packets received: ${packets}`), btn('Download raw recording', () => recording.length ? download('ski-machine-recording.csv', 't_ms,raw,hex\n' + recording.map(r => r.join(',')).join('\n'), 'text/csv') : toast('Nothing recorded yet. Connect to the machine first.')), h('pre', { id: 'log' }, logText || 'Nothing yet'))];
};

/* ---------- start ---------- */
(async () => {
  let back = false;
  try { sessions = await allSessions(); } catch (e) { toast('Workout history is unavailable in this browser: ' + e.message, 9000); }
  try { back = await spotify.finishSignIn(); if (back) toast('Spotify connected'); } catch (e) { toast(e.message, 9000); back = true; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  go(back ? 'settings' : 'train');
})();
