// Run: node test.mjs
import assert from 'node:assert/strict';
import { SkiMeter, FakeSkier } from './core.js';
import * as W from './workouts.js';
import { LIBRARY, PLANS } from './library.js';

/* flywheel maths against a simulated wheel with known true watts */
let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (const spm of [25, 40, 55]) for (const brake of [0.083, 0.14, 0.375]) for (const pull of [300, 700, 1200]) {
  const skier = new FakeSkier({ spm, brake, pull }), m = new SkiMeter(); let work0 = 0, sum = 0, n = 0, strokes0 = 0;
  for (let i = 0; i < 2000; i++) {
    let raw = skier.step(0.06); if (rnd() < 0.03) raw = 0;
    m.add(raw, skier.t + rnd() * 0.02);
    if (i === 999) { work0 = skier.work; strokes0 = m.strokes; }
    if (i > 999) { sum += m.read(skier.t).watts; n++; }
  }
  const truth = (skier.work - work0) / 60, r = m.read(skier.t), id = `spm ${spm} brake ${brake} pull ${pull}`;
  assert(Math.abs(r.spm - spm) < 2.5, id); assert(Math.abs(m.strokes - strokes0 - spm) <= 1, id); assert(Math.abs(sum / n / truth - 1) < 0.12, id);
  assert.equal(m.read(skier.t + 10).watts, 0);
}
const still = new SkiMeter(); for (let i = 0; i < 500; i++) still.add(0, i * 0.06); assert.equal(still.strokes, 0);

/* text format */
const ID = '1jJci4qxiYcOHhQR247rEU';
const T = `# Test ride
level: Expert
playlist: https://open.spotify.com/playlist/3oXc0GzKefUd4b6VplwxDS?si=x
5:00 Warm-up | 50-60% | M3
4x [
  4:00 Hard 180–200W 45spm | M6-7 | song: Kids – MGMT https://open.spotify.com/track/${ID}?si=1 @0:30
  500m Easy | <120W | <140bpm
]
open Free ski`;
let { workouts: [w], errors } = W.parseWorkouts(T);
assert.deepEqual(errors, []);
assert.deepEqual(w.blocks.map(b => [b.repeat, b.steps.length]), [[1, 1], [4, 2], [1, 1]]);
assert.deepEqual(w.blocks[1].steps[0], { length: { s: 240 }, song: { uri: 'spotify:track:' + ID, title: 'Kids – MGMT', at: 30 }, watts: { lo: 180, hi: 200 }, spm: { lo: 45, hi: 45 }, res: 'M6-7', name: 'Hard' });
assert.deepEqual(w.blocks[1].steps[1], { length: { m: 500 }, watts: { hi: 120 }, hr: { hi: 140 }, name: 'Easy' });
assert.deepEqual(w.blocks[0].steps[0].watts, { lo: 50, hi: 60, pct: true });
for (const x of [w, ...LIBRARY]) { const again = W.parseWorkouts(W.workoutText(x)); assert.deepEqual(again.errors, []); assert.deepEqual(again.workouts[0].blocks, x.blocks, x.name); }
// the original project's style of program lines
w = W.parseWorkouts('# P\n2:00 DS M1\n3x [1:00 DS M7 F45, 0:30 PAUSE]\n== HOVEDSERIE ==\n1:00 1-ben-hop M3').workouts[0];
assert.deepEqual(w.blocks[1], { repeat: 3, steps: [{ length: { s: 60 }, spm: { lo: 45, hi: 45 }, res: 'M7', name: 'DS' }, { length: { s: 30 }, name: 'PAUSE' }] });
assert.equal(w.blocks[2].steps[0].name, '1-ben-hop');
for (const bad of ['', '# x', 'hello there', '4x [\n1:00 a', '0:00 x', ']']) assert(W.parseWorkouts(bad).errors.length, bad);
assert.deepEqual(['90s', '3min', '2km', '1:05:00', '1,5 km', 'x', '0m'].map(W.parseLength), [{ s: 90 }, { s: 180 }, { m: 2000 }, { s: 3900 }, { m: 1500 }, null, null]);

/* interval engine */
const steps = W.flatten(W.parseWorkouts('2x [0:10 Hard, 100m Easy]\n0:05 End').workouts[0]);
assert.deepEqual(steps.map(s => s.round), ['1/2', '1/2', '2/2', '2/2', '']);
let r = new W.Runner(steps), log = [], counts = [];
for (let i = 0; i < 400 && !r.done; i++) { const e = r.tick(0.25, 1); if (e.changed) log.push([r.i, r.elapsed]); if (e.count) counts.push(e.count); }
assert(r.done); assert.deepEqual(counts, [3, 2, 1, 3, 2, 1, 3, 2, 1]);
assert.deepEqual(log.map(x => x[0]), [1, 2, 3, 4, 4]); assert.deepEqual(log.map(x => x[1]), [10, 35, 45, 70, 75]);
r = new W.Runner(W.flatten(W.parseWorkouts('0:10 a\n0:10 b\n0:10 c').workouts[0])); r.tick(25, 0); assert.equal(r.i, 2); assert.equal(r.left().s, 5);   // phone slept
r = new W.Runner(steps); r.tick(5, 0); r.back(); assert.equal(r.i, 0); assert.equal(r.left().s, 10); r.skip(); assert.equal(r.i, 1); r.back(); assert.equal(r.i, 0);

/* targets */
assert.deepEqual(W.resolveWatts({ lo: 95, hi: 105, pct: true }, 200), { lo: 190, hi: 210 });
assert.deepEqual([[150, 'low'], [195, 'ok'], [230, 'high']].map(([v]) => W.check('watts', v, { lo: 190, hi: 210 })), ['low', 'ok', 'high']);
assert.equal(W.check('spm', 43.5, { lo: 45, hi: 45 }), 'ok'); assert.equal(W.check('hr', 0, { lo: 1 }), null); assert.equal(W.check('watts', 90, { hi: 120 }), 'ok');

/* records, levels, plans, exports */
const samples = Array.from({ length: 1300 }, (_, i) => [i, i < 600 ? 100 : 200, 40, i < 600 ? i * 4 : 2400 + (i - 600) * 5, 140, i < 600 ? 0 : 1]);
assert.deepEqual([W.bestTimeFor(samples, 1000), W.bestTimeFor(samples, 99999), W.bestWatts(samples, 60), W.bestWatts(samples, 1200)], [200, null, 200, (500 * 100 + 700 * 200) / 1200]);
const res = W.stepResults(samples, [{ name: 'a', length: { s: 600 }, watts: { lo: 90, hi: 110 } }, { name: 'b', length: { s: 700 }, watts: { lo: 90, hi: 110 }, spm: { lo: 40, hi: 40 } }], 150);
assert.deepEqual(res.map(x => x.hit), [1, 0.5]);
const S = (id, date, extra = {}) => ({ id, date, name: 'x', time: 3600, dist: 10000, bests: W.sessionBests(samples), workoutId: 'easy-20', ...extra });
const now = new Date(2026, 11, 27), many = [S('a', new Date(2026, 11, 26)), S('b', new Date(2026, 11, 15)), S('c', new Date(2026, 11, 8), { dist: 45000 }), S('d', new Date(2026, 10, 1))];
assert.equal(W.streak(many, now), 3); assert.equal(W.streak(many, new Date(2026, 11, 29)), 3); assert.equal(W.level(many).n, 1); assert.equal(W.level(Array(12).fill(many[0])).n, 2);
assert.equal(W.records(many).find(x => x.key === 'dist').session.id, 'c'); assert(W.trophies(many).find(x => x.name.startsWith('Marathon')).done);
assert.equal(W.challenge(W.CHALLENGES[0], many, now).have, 3);
for (const p of PLANS) for (const d of W.planDays(p, now)) assert(LIBRARY.some(x => x.id === d.workout), d.workout);
const st = W.planStatus(PLANS[0], new Date(2026, 11, 9), many); assert.equal(st.filter(d => d.done).length, 3); assert.equal(st[0].date.getDay(), 1);
assert.match(W.toTCX({ ...many[0], name: 'a & <b>', samples }), /<Notes>a &amp; &lt;b&gt;<\/Notes>/);
assert.equal((W.toICS(W.planDays(PLANS[0], now), x => x).match(/BEGIN:VEVENT/g)).length, 12);
console.log('all passed');
