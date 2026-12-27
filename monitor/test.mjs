// Run: node test.mjs. Checks the maths against a simulated flywheel with known true watts.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const core = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const { SkiMeter, FakeSkier } = new Function(core + ';return {SkiMeter,FakeSkier}')();
let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

for (const spm of [25, 40, 55]) for (const brake of [0.083, 0.14, 0.375]) for (const pull of [300, 700, 1200]) {
  const skier = new FakeSkier({ spm, brake, pull }), m = new SkiMeter();
  let work0 = 0, sum = 0, n = 0, strokes0 = 0;
  for (let i = 0; i < 2000; i++) {                       // 120 s at 60 ms
    let raw = skier.step(0.06);
    if (rnd() < 0.03) raw = 0;                           // stray zero packets
    m.add(raw, skier.t + rnd() * 0.02);                  // jittery arrival
    if (i === 999) { work0 = skier.work; strokes0 = m.strokes; }
    if (i > 999) { sum += m.read(skier.t).watts; n++; }
  }
  const truth = (skier.work - work0) / 60, est = sum / n, r = m.read(skier.t);
  console.log(`spm ${spm} -> ${r.spm.toFixed(1)}  brake ${brake} -> ${m.brake.toFixed(3)}  watts ${truth.toFixed(0)} -> ${est.toFixed(0)}  strokes/60s ${m.strokes - strokes0}`);
  assert(Math.abs(r.spm - spm) < 2.5, 'spm');
  assert(Math.abs(m.strokes - strokes0 - spm) <= 1, 'stroke count');
  assert(Math.abs(est / truth - 1) < 0.12, 'watts');
  const idle = m.read(skier.t + 10); assert.equal(idle.watts, 0); assert.equal(idle.spm, 0);
}
const still = new SkiMeter(); for (let i = 0; i < 500; i++) still.add(0, i * 0.06);
assert.equal(still.strokes, 0); assert.equal(still.read(30).time, 0);
console.log('all passed');
