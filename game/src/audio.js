// audio.js — every sound in Aurora Skimmer is synthesised with WebAudio:
// a puttering propeller engine (sawtooth + sub oscillator through a low-pass
// whose cutoff follows the throttle), filtered-noise wind that rises with
// airspeed, and little musical stingers for rings, stars, warnings and the
// landing. Nothing loads from the network; the context starts on the first
// user gesture, as browsers require, and M mutes the master gain.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
  }

  /** Create/resume the context. Safe to call on every gesture. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);
      this.#buildEngine();
      this.#buildWind();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  #buildEngine() {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 2.2;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter); sub.connect(filter);
    filter.connect(gain); gain.connect(this.master);
    osc.start(); sub.start();
    this.engine = { osc, sub, filter, gain };
  }

  #buildWind() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { // pinkish noise: integrate white noise
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 700;
    filter.Q.value = 0.55;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start();
    this.wind = { filter, gain };
  }

  /** Per-frame: engine pitch/growl from throttle+rpm, wind from airspeed. */
  update({ throttle, speed, boosting, flying }) {
    if (!this.ctx || !this.engine) return;
    const now = this.ctx.currentTime;
    const rpm = flying ? 34 + throttle * 58 + (boosting ? 16 : 0) : 0;
    this.engine.osc.frequency.setTargetAtTime(rpm * 2, now, 0.08);
    this.engine.sub.frequency.setTargetAtTime(rpm, now, 0.08);
    this.engine.filter.frequency.setTargetAtTime(300 + throttle * 950, now, 0.1);
    this.engine.gain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.075 : 0, now, 0.12);
    this.wind.gain.gain.setTargetAtTime(flying ? Math.min(0.16, speed / 900) : 0, now, 0.15);
    this.wind.filter.frequency.setTargetAtTime(420 + speed * 5.2, now, 0.15);
  }

  #tone(freq, dur, { type = 'sine', gain = 0.16, when = 0, slide = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  click() { this.#tone(880, 0.07, { type: 'triangle', gain: 0.08 }); }
  ring(combo = 1) { // rising arpeggio, brighter with combo
    const base = 660 + Math.min(combo, 8) * 45;
    [1, 1.25, 1.5, 2].forEach((m, i) => this.#tone(base * m, 0.34, { when: i * 0.055, gain: 0.14 }));
  }
  star() { [1318, 1760, 2349].forEach((f, i) => this.#tone(f, 0.3, { when: i * 0.06, gain: 0.11 })); }
  warning() { this.#tone(1180, 0.13, { type: 'square', gain: 0.045 }); this.#tone(1180, 0.13, { type: 'square', gain: 0.045, when: 0.17 }); }
  touchdown() {
    this.#tone(96, 0.32, { type: 'sine', gain: 0.3, slide: -40 });
    [523, 659, 784, 1046].forEach((f, i) => this.#tone(f, 0.55, { when: 0.12 + i * 0.11, gain: 0.13 }));
  }
  crash() {
    this.#tone(70, 0.8, { type: 'sawtooth', gain: 0.28, slide: -45 });
    this.#tone(180, 0.5, { type: 'square', gain: 0.1, slide: -140 });
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.85;
    return this.muted;
  }
}
