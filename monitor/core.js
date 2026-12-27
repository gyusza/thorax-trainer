// Machine protocol and flywheel maths. No browser APIs.
export const SERVICE = '902958ce-5516-459d-91a3-40e0e73ac884';
export const DATA_PREFIX = '512387b1';   // notifies uint16 LE: flywheel speed, about every 60 ms
export const NAME_PREFIX = '12ef73c5';   // readable text: name the gym gave the machine

// Flywheel model: watts = K * w * (dw/dt + A + b*w), where b is the resistance setting.
// Constants are the published calibration of jhelweg-lab/thorax-trainer. Estimates only.
const K = 0.000836, A = 13.6, B_DEFAULT = 0.11, B_MIN = 0.02, B_MAX = 0.8;
export const wattsToSpeed = w => w > 0 ? 0.299 * Math.pow(w, 0.61) : 0;  // m/s
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];

export class SkiMeter {
  constructor() { this.brakes = []; this.reset(); }
  reset() {
    this.w = null; this.t = null; this.lastRaw = 0; this.zeros = 0;
    this.rising = false; this.low = null; this.high = null; this.falling = [];
    this.starts = []; this.cycles = []; this.mark = null; this.i1 = 0; this.i2 = 0;
    this.strokes = 0; this.dist = 0; this.time = 0; this.lastWatts = 0;
  }
  get brake() { return this.brakes.length ? median(this.brakes) : B_DEFAULT; }

  add(raw, t) {
    // The machine sometimes sends stray 0s; hold the last value for up to three packets.
    if (raw === 0) { this.zeros++; if (this.zeros <= 3) raw = this.lastRaw; }
    else { this.zeros = 0; this.lastRaw = raw; }

    if (this.t === null) { this.t = t; this.w = raw; this.low = this.high = { w: raw, t, i1: 0, i2: 0 }; return; }
    const dt = Math.min(0.5, Math.max(0, t - this.t));
    this.t = t;
    this.w += 0.5 * (raw - this.w);
    const w = this.w;
    this.i1 += w * dt; this.i2 += w * w * dt;
    const here = { w, t, i1: this.i1, i2: this.i2 };
    const swing = Math.max(6, 0.025 * w);   // smaller wiggles are noise

    if (this.rising) {
      if (w > this.high.w) { this.high = here; this.falling = [here]; }
      else {
        this.falling.push(here);
        if (this.high.w - w >= swing) { this.rising = false; this.low = here; }
      }
    } else {
      this.falling.push(here); if (this.falling.length > 200) this.falling.shift();
      if (w <= this.low.w) this.low = here;
      else if (w - this.low.w >= swing) {
        const last = this.starts[this.starts.length - 1];
        if (last === undefined || this.low.t - last >= 0.4) this.stroke(this.low);
        this.rising = true; this.high = here; this.falling = [here];
      }
    }
    const r = this.read(t);
    if (r.active) { this.time += dt; this.dist += r.speed * dt; }
  }

  // A new pull has begun at `at`; the cycle since the previous pull is now complete.
  stroke(at) {
    this.learnBrake(at);
    const m = this.mark, T = m ? at.t - m.t : 0;
    if (T > 0.4 && T < 5) {
      const e = (at.w * at.w - m.w * m.w) / 2 + A * (at.i1 - m.i1) + this.brake * (at.i2 - m.i2);
      this.cycles.push([e, T]); if (this.cycles.length > 3) this.cycles.shift();
      const sum = i => this.cycles.reduce((s, c) => s + c[i], 0);
      this.lastWatts = Math.max(0, K * sum(0) / sum(1));
    } else { this.cycles = []; this.lastWatts = 0; }
    this.mark = at;
    this.strokes++;
    this.starts.push(at.t); if (this.starts.length > 7) this.starts.shift();
  }

  // Between pulls the wheel only coasts, so how fast it slows reveals the resistance setting.
  learnBrake(at) {
    const f = this.falling.filter(p => p.t <= at.t), cut = Math.max(2, Math.floor(f.length * 0.2));
    const p = f[cut], q = f[f.length - 1 - cut];
    if (!p || !q || q.t - p.t < 0.2) return;
    const slowing = (p.w - q.w) / (q.t - p.t), b = (slowing - A) / ((p.w + q.w) / 2);
    this.brakes.push(Math.min(B_MAX, Math.max(B_MIN, b))); if (this.brakes.length > 5) this.brakes.shift();
  }

  read(now) {
    const s = this.starts, gaps = s.slice(1).map((x, i) => x - s[i]);
    const gap = gaps.length ? median(gaps) : 2;
    const active = s.length > 0 && now - s[s.length - 1] < Math.max(3, 2.2 * gap);
    const watts = active ? this.lastWatts : 0;
    return { active, watts, spm: active && gaps.length ? 60 / gap : 0, speed: wattsToSpeed(watts),
             dist: this.dist, time: this.time, strokes: this.strokes };
  }
}

// Fake machine for demo mode and tests: same physics, with a known true wattage.
export class FakeSkier {
  constructor({ spm = 40, brake = 0.14, pull = 800 } = {}) { Object.assign(this, { spm, brake, pull, w: 600, t: 0, work: 0 }); }
  step(dt) {
    const n = 20, h = dt / n, period = 60 / this.spm;
    for (let i = 0; i < n; i++) {
      const phase = (this.t % period) / period, push = phase < 0.4 ? this.pull * Math.sin(Math.PI * phase / 0.4) : 0;
      this.work += K * this.w * push * h;
      this.w = Math.max(0, this.w + (push - A - this.brake * this.w) * h);
      this.t += h;
    }
    return Math.round(this.w);
  }
}
