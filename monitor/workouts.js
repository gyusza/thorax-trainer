// Workouts, interval engine, targets, records, plans and exports. No browser APIs.

/* ---------- formatting ---------- */
export const clock = s => {
  s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
export const distance = m => m >= 10000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';

/* ---------- workout text format ----------
# Name
level: Intermediate
focus: Threshold
playlist: https://open.spotify.com/playlist/...
note: free text
5:00 Warm up | 50-60% | 35-40spm | M3
4x [
  4:00 Hard | 180-200W | 45spm | M6 | song: Title – Artist https://open.spotify.com/track/... @0:30
  500m Easy | <120W
]
A step length is 4:00, 45s, 3min, 500m, 2km or open. Watts may be % of threshold. F45 means 45spm.
*/
const SPLIT = /\s*\|\s*/;
export function parseLength(t) {
  t = String(t).trim().toLowerCase(); let m;
  if (t === 'open' || t === '--') return {};
  if (m = t.match(/^(?:(\d+):)?(\d{1,3}):(\d\d)$/)) { const s = (+(m[1] || 0)) * 3600 + m[2] * 60 + +m[3]; return s > 0 ? { s } : null; }
  if (m = t.match(/^(\d+(?:[.,]\d+)?)\s*(s|sec|min|m|km)$/)) {
    const n = parseFloat(m[1].replace(',', '.')); if (!(n > 0)) return null;
    return { s: { s: n, sec: n }[m[2]], min: n * 60, m: n, km: n * 1000 }[m[2]] === undefined ? null
      : m[2] === 'm' ? { m: n } : m[2] === 'km' ? { m: n * 1000 } : { s: m[2] === 'min' ? n * 60 : n };
  }
  return null;
}
export const lengthText = l => l.s ? clock(l.s) : l.m ? (l.m % 1000 === 0 ? l.m / 1000 + 'km' : l.m + 'm') : 'open';

// "180-200", "180", "<120", ">200" -> { lo, hi }; one side may be missing
export function parseRange(t) {
  t = String(t).trim().replace(/[–—]/g, '-'); let m;
  if (m = t.match(/^([<>])\s*(\d+)$/)) return m[1] === '<' ? { hi: +m[2] } : { lo: +m[2] };
  if (m = t.match(/^(\d+)\s*-\s*(\d+)$/)) return { lo: Math.min(+m[1], +m[2]), hi: Math.max(+m[1], +m[2]) };
  if (m = t.match(/^(\d+)$/)) return { lo: +m[1], hi: +m[1] };
  return null;
}
export const rangeText = r => !r ? '' : r.lo === undefined ? '<' + r.hi : r.hi === undefined ? '>' + r.lo : r.lo === r.hi ? '' + r.lo : r.lo + '-' + r.hi;
export const parseWatts = t => { t = String(t).trim().replace(/w$/i, ''); const pct = t.endsWith('%'), r = parseRange(pct ? t.slice(0, -1) : t); return r && (pct ? { ...r, pct: true } : r); };
export const wattsText = r => !r ? '' : rangeText(r) + (r.pct ? '%' : 'W');

export const spotifyId = (t, type) => (String(t).match(new RegExp(type + '[:/]([A-Za-z0-9]{22})')) || [])[1] || null;
export function parseSong(t) {
  const id = spotifyId(t, 'track'), at = String(t).match(/@\s*(\d+):(\d\d)/);
  const title = String(t).replace(/https?:\/\/\S+|spotify:\S+/g, '').replace(/@\s*\d+:\d\d/, '').trim();
  if (!id && !title) return null;
  return { ...(id && { uri: 'spotify:track:' + id }), ...(title && { title }), ...(at && { at: at[1] * 60 + +at[2] }) };
}
export const songText = s => [s.title, s.uri, s.at ? '@' + clock(s.at) : ''].filter(Boolean).join(' ');

const NUM = '[<>]?\\s*\\d+(?:\\s*[-–—]\\s*\\d+)?';
function parseStep(line) {
  const m = line.trim().match(/^(\S+(?:\s+(?:s|sec|min|m|km)\b)?)\s*([\s\S]*)$/i);
  const length = m && parseLength(m[1]);
  if (!length) return null;
  const step = { length };
  let rest = m[2].replace(/(?:^|\|)\s*song:\s*([^|]*)/i, (_, s) => { const song = parseSong(s); if (song) step.song = song; return '|'; });
  const take = (re, fn) => { rest = rest.replace(re, (all, ...g) => { const v = fn(g[0]); if (!v) return all; return ' '; }); };
  const word = (body) => new RegExp('(?<![\\w<>-])' + body + '(?![\\w%])', 'i');
  take(word(`(${NUM}\\s*(?:W|%))`), v => step.watts = parseWatts(v.replace(/\s/g, '')));
  take(word(`(${NUM})\\s*spm`), v => step.spm = parseRange(v));
  if (!step.spm) take(word('F(\\d+(?:-\\d+)?)'), v => step.spm = parseRange(v));
  take(word(`(${NUM})\\s*bpm`), v => step.hr = parseRange(v));
  take(word('(M\\d+(?:-\\d+)?)'), v => step.res = v.toUpperCase());
  step.name = rest.split(SPLIT).map(x => x.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ') || 'Ski';
  return step;
}

export function parseWorkouts(text) {
  const out = [], errors = []; let w = null, block = null, repeat = null;
  const start = name => { w = { name, level: 'All levels', focus: 'Endurance', note: '', playlist: '', blocks: [] }; block = null; repeat = null; out.push(w); };
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim(); let m;
    if (!line || line.startsWith('//') || /^==.*==$/.test(line)) return;
    if (m = line.match(/^#+\s*(.+)$/)) { if (repeat) errors.push(`Line ${i + 1}: the repeat above is missing its closing ]`); return start(m[1]); }
    if (!w) start('My workout');
    if (m = line.match(/^(level|focus|note|playlist):\s*(.*)$/i)) { w[m[1].toLowerCase()] = m[2]; return; }
    if (line === ']') { if (!repeat) errors.push(`Line ${i + 1}: unexpected ]`); repeat = null; block = null; return; }
    if (m = line.match(/^(\d+)\s*x\s*\[(.*)\]$/i)) {
      const steps = m[2].split(/,\s*(?=\d|open\b|--)/).map(parseStep);
      if (+m[1] < 1 || +m[1] > 100 || steps.some(s => !s)) errors.push(`Line ${i + 1}: could not read "${line}"`);
      else w.blocks.push({ repeat: +m[1], steps });
      block = null; return;
    }
    if (m = line.match(/^(\d+)\s*x\s*\[$/i)) {
      if (repeat || +m[1] < 1 || +m[1] > 100) return errors.push(`Line ${i + 1}: repeats must be 1 to 100 and can't be nested`);
      repeat = { repeat: +m[1], steps: [] }; w.blocks.push(repeat); return;
    }
    const step = parseStep(line);
    if (!step) return errors.push(`Line ${i + 1}: start with a length such as 4:00 or 500m ("${line}")`);
    if (repeat) return repeat.steps.push(step);
    if (!block) { block = { repeat: 1, steps: [] }; w.blocks.push(block); }
    block.steps.push(step);
  });
  if (repeat) errors.push('A repeat is missing its closing ]');
  out.forEach(x => { x.blocks = x.blocks.filter(b => b.steps.length); if (!x.blocks.length) errors.push(`"${x.name}" has no intervals`); });
  if (!out.length) errors.push('No intervals found');
  return { workouts: out, errors };
}
export function stepText(s) {
  return [lengthText(s.length) + ' ' + s.name, wattsText(s.watts), s.spm && rangeText(s.spm) + 'spm', s.hr && rangeText(s.hr) + 'bpm', s.res, s.song && 'song: ' + songText(s.song)].filter(Boolean).join(' | ');
}
export function workoutText(w) {
  const L = ['# ' + w.name, 'level: ' + w.level, 'focus: ' + w.focus];
  if (w.playlist) L.push('playlist: ' + w.playlist);
  if (w.note) L.push('note: ' + w.note);
  for (const b of w.blocks) {
    if (b.repeat > 1) L.push(b.repeat + 'x [', ...b.steps.map(s => '  ' + stepText(s)), ']'); else L.push(...b.steps.map(stepText));
  }
  return L.join('\n');
}

/* ---------- interval engine ---------- */
export const isRest = s => /\b(rest|pause|easy|recover\w*|warm\S*|cool\S*)\b/i.test(s.name);
export function flatten(w) {
  const out = [];
  for (const b of w.blocks) for (let r = 1; r <= b.repeat; r++) for (const s of b.steps) out.push({ ...s, round: b.repeat > 1 ? `${r}/${b.repeat}` : '' });
  return out;
}
// Rough planned seconds; distance steps assume 4 m/s
export const estimate = steps => steps.reduce((a, s) => a + (s.length.s || (s.length.m || 0) / 4), 0);

export class Runner {
  constructor(steps) { this.steps = steps; this.i = 0; this.elapsed = 0; this.dist = 0; this.t0 = 0; this.d0 = 0; this.done = false; this.beeped = null; }
  get step() { return this.steps[this.i]; }
  get next() { return this.steps[this.i + 1]; }
  left() {
    const l = this.step.length;
    return l.s ? { s: Math.max(0, l.s - (this.elapsed - this.t0)) } : l.m ? { m: Math.max(0, l.m - (this.dist - this.d0)) } : {};
  }
  progress() { const l = this.step.length, x = l.s ? (this.elapsed - this.t0) / l.s : l.m ? (this.dist - this.d0) / l.m : 0; return Math.min(1, x); }
  // Returns { changed, finished, count }: count is 3, 2, 1 just before a timed step ends
  tick(dt, dd) {
    if (this.done) return {};
    this.elapsed += dt; this.dist += dd;
    const ev = {};
    for (;;) {
      const l = this.step.length;
      if (l.s && this.elapsed - this.t0 >= l.s - 1e-9) this.advance(this.t0 + l.s, this.dist);
      else if (l.m && this.dist - this.d0 >= l.m) this.advance(this.elapsed, this.d0 + l.m);
      else break;
      ev.changed = true;
      if (this.done) { ev.finished = true; return ev; }
    }
    const s = this.left().s;
    if (s !== undefined && s <= 3 && s > 0) { const key = this.i + ':' + Math.ceil(s); if (key !== this.beeped) { this.beeped = key; ev.count = Math.ceil(s); } }
    return ev;
  }
  advance(t0, d0) { if (this.i + 1 >= this.steps.length) { this.done = true; return; } this.i++; this.t0 = t0; this.d0 = d0; }
  skip() { this.advance(this.elapsed, this.dist); return this.done; }
  back() { if (this.elapsed - this.t0 < 3 && this.i > 0) this.i--; this.t0 = this.elapsed; this.d0 = this.dist; }
}

/* ---------- targets ---------- */
export function resolveWatts(r, threshold) {
  if (!r || !r.pct) return r;
  const f = x => x === undefined ? undefined : Math.round(x * threshold / 100);
  return { lo: f(r.lo), hi: f(r.hi) };
}
const SLACK = { watts: x => x * 0.05, spm: () => 2, hr: () => 3 };   // a single number gets some tolerance
export function check(kind, value, r) {
  if (!r || !value) return null;
  const slack = r.lo === r.hi ? SLACK[kind](r.lo) : 0;
  return r.lo !== undefined && value < r.lo - slack ? 'low' : r.hi !== undefined && value > r.hi + slack ? 'high' : 'ok';
}

/* ---------- session summaries and records ----------
A sample is [t, watts, spm, metres, heart rate, step index], one per second. */
export const avg = (a, i) => { const v = a.map(s => s[i]).filter(x => x > 0); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0; };
export function stepResults(samples, steps, threshold) {
  return steps.map((step, i) => {
    const a = samples.filter(s => s[5] === i); if (!a.length) return null;
    const end = samples[samples.indexOf(a[a.length - 1]) + 1] || a[a.length - 1];
    const w = resolveWatts(step.watts, threshold), tests = a.flatMap(s => [check('watts', s[1], w), check('spm', s[2], step.spm), check('hr', s[4], step.hr)]).filter(Boolean);
    return { step, time: end[0] - a[0][0], dist: end[3] - a[0][3], watts: avg(a, 1), spm: avg(a, 2), hr: avg(a, 4),
             hit: tests.length ? tests.filter(x => x === 'ok').length / tests.length : null };
  }).filter(Boolean);
}
export function bestTimeFor(samples, metres) {   // fastest seconds over a distance, anywhere in the session
  let best = null, j = 0;
  for (let i = 0; i < samples.length; i++) {
    while (j < i && samples[i][3] - samples[j + 1][3] >= metres) j++;
    if (samples[i][3] - samples[j][3] >= metres) { const t = samples[i][0] - samples[j][0]; if (best === null || t < best) best = t; }
  }
  return best;
}
export function bestWatts(samples, seconds) {
  if (samples.length < seconds) return null;
  let sum = 0, best = 0;
  samples.forEach((s, i) => { sum += s[1]; if (i >= seconds) sum -= samples[i - seconds][1]; if (i >= seconds - 1) best = Math.max(best, sum / seconds); });
  return best;
}
export const sessionBests = a => ({ m1000: bestTimeFor(a, 1000), m5000: bestTimeFor(a, 5000), w60: bestWatts(a, 60), w300: bestWatts(a, 300), w1200: bestWatts(a, 1200) });
export const RECORDS = [
  ['time', 'Longest workout', clock, s => s.time], ['dist', 'Longest distance', distance, s => s.dist],
  ['m1000', 'Fastest 1000 m', clock, s => s.bests.m1000, true], ['m5000', 'Fastest 5000 m', clock, s => s.bests.m5000, true],
  ['w60', 'Best 1 min', w => Math.round(w) + ' W', s => s.bests.w60], ['w300', 'Best 5 min', w => Math.round(w) + ' W', s => s.bests.w300],
  ['w1200', 'Best 20 min', w => Math.round(w) + ' W', s => s.bests.w1200],
];
export function records(sessions) {
  return RECORDS.map(([key, label, fmt, get, low]) => {
    let best = null;
    for (const s of sessions) { const v = get(s); if (v && (!best || (low ? v < best.v : v > best.v))) best = { v, session: s }; }
    return { key, label, text: best && fmt(best.v), session: best && best.session };
  });
}

const LEVELS = [0, 10, 25, 50, 100, 200, 350, 500];   // hours
export function level(sessions) {
  const hours = sessions.reduce((a, s) => a + s.time, 0) / 3600; let n = 1;
  while (n < LEVELS.length && hours >= LEVELS[n]) n++;
  const from = LEVELS[n - 1], to = LEVELS[n] ?? null;
  return { n, hours, to, progress: to ? (hours - from) / (to - from) : 1 };
}
const dayKey = d => { d = new Date(d); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export { dayKey };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const monday = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return addDays(x, -((x.getDay() + 6) % 7)); };
export function streak(sessions, now = new Date()) {   // weeks in a row with a workout; this week may still be empty
  const weeks = new Set(sessions.map(s => dayKey(monday(s.date)))); let n = 0, w = monday(now);
  if (!weeks.has(dayKey(w))) w = addDays(w, -7);
  while (weeks.has(dayKey(w))) { n++; w = addDays(w, -7); }
  return n;
}
export function trophies(sessions) {
  const km = sessions.reduce((a, s) => a + s.dist, 0) / 1000, longest = Math.max(0, ...sessions.map(s => s.dist)) / 1000, w = streak(sessions);
  const on = sessions.filter(s => s.hit >= 0.8).length;
  return [['First workout', sessions.length, 1, ''], ['10 workouts', sessions.length, 10, ''], ['50 workouts', sessions.length, 50, ''], ['100 workouts', sessions.length, 100, ''],
    ['10 km in one go', longest, 10, 'km'], ['Marathon in one go', longest, 42.2, 'km'], ['Vasaloppet total', km, 90, 'km'], ['500 km total', km, 500, 'km'],
    ['4 weeks in a row', w, 4, 'weeks'], ['On target: 10 workouts at 80%', on, 10, '']].map(([name, have, need, unit]) => ({ name, have: Math.min(have, need), need, unit, done: have >= need }));
}
export const CHALLENGES = [
  { id: 'm8', name: '8 workouts this month', need: 8, unit: 'workouts', get: a => a.length },
  { id: 'm50', name: '50 km this month', need: 50, unit: 'km', get: a => a.reduce((x, s) => x + s.dist, 0) / 1000 },
  { id: 'm5h', name: '5 hours this month', need: 5, unit: 'hours', get: a => a.reduce((x, s) => x + s.time, 0) / 3600 },
];
export function challenge(c, sessions, now = new Date()) {
  const k = dayKey(now).slice(0, 7), have = c.get(sessions.filter(s => dayKey(s.date).startsWith(k)));
  return { have, done: have >= c.need, progress: Math.min(1, have / c.need) };
}

/* ---------- plans ---------- */
// weeks[w] = [[weekday 0-6 from Monday, workout id], ...]
export const planDays = (plan, start) => plan.weeks.flatMap((wk, w) => wk.map(([d, id]) => ({ week: w + 1, workout: id, date: addDays(monday(start), w * 7 + d) })));
export function planStatus(plan, start, sessions) {   // each session ticks off at most one planned day
  const used = new Set(), from = monday(start);
  return planDays(plan, start).map(day => {
    const hit = sessions.filter(s => s.workoutId === day.workout && new Date(s.date) >= from && !used.has(s.id)).sort((a, b) => new Date(a.date) - new Date(b.date))[0];
    if (hit) used.add(hit.id);
    return { ...day, done: !!hit };
  });
}

/* ---------- exports ---------- */
const xml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function toTCX(s) {
  const t0 = new Date(s.date).getTime(), iso = t => new Date(t0 + t * 1000).toISOString();
  const pts = s.samples.map(([t, w, spm, d, hr]) => `<Trackpoint><Time>${iso(t)}</Time><DistanceMeters>${d.toFixed(1)}</DistanceMeters>${hr ? `<HeartRateBpm><Value>${Math.round(hr)}</Value></HeartRateBpm>` : ''}<Cadence>${Math.min(254, Math.round(spm))}</Cadence><Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Watts>${Math.round(w)}</Watts></TPX></Extensions></Trackpoint>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Other"><Id>${iso(0)}</Id><Lap StartTime="${iso(0)}"><TotalTimeSeconds>${Math.round(s.time)}</TotalTimeSeconds><DistanceMeters>${s.dist.toFixed(1)}</DistanceMeters><Calories>0</Calories><Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>\n${pts}\n</Track></Lap><Notes>${xml(s.name)}</Notes></Activity></Activities></TrainingCenterDatabase>`;
}
export const toCSV = s => 'seconds,watts,strokes_per_min,metres,heart_rate,interval\n' + s.samples.map(([t, w, c, d, h, i]) => [t, Math.round(w), Math.round(c), d.toFixed(1), h || '', i + 1].join(',')).join('\n');
export function toICS(days, nameOf, time = '07:00') {
  const p = n => String(n).padStart(2, '0'), d8 = d => `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`, esc = s => s.replace(/([\\;,])/g, '\\$1');
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), at = time.replace(':', '') + '00';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ski-machine-monitor//EN',
    ...days.flatMap(x => ['BEGIN:VEVENT', `UID:${d8(x.date)}-${x.workout}@ski-machine-monitor`, 'DTSTAMP:' + stamp, `DTSTART:${d8(x.date)}T${at}`, 'DURATION:PT1H', 'SUMMARY:' + esc('Ski: ' + nameOf(x.workout)),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Time to ski', 'TRIGGER:-PT30M', 'END:VALARM', 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n') + '\r\n';
}
