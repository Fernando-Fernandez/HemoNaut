/*
 * Procedural Web Audio effects. Everything is synthesised on demand — there
 * are no audio assets and therefore no loading step.
 */

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
  }

  /** Must be called from a user gesture; browsers block context creation otherwise. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) { this.enabled = false; return; }
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.42;
    this.master.connect(this.ctx.destination);
  }

  get t() { return this.ctx.currentTime; }

  #ready() { return this.enabled && this.ctx && this.ctx.state === 'running'; }

  #env(gain, t0, attack, hold, release, peak) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
    gain.gain.setValueAtTime(Math.max(peak, 0.0002), t0 + attack + hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
  }

  /** One shaped oscillator burst. */
  tone({ type = 'sine', from = 440, to = null, t0 = 0, attack = 0.005, hold = 0.02, release = 0.16, peak = 0.3, detune = 0 }) {
    if (!this.#ready()) return;
    const start = t0 || this.t;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(from, start);
    if (to !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), start + attack + hold + release);
    this.#env(gain, start, attack, hold, release, peak);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + attack + hold + release + 0.05);
  }

  /** Filtered noise burst, used for impacts and breakup debris. */
  noise({ t0 = 0, duration = 0.3, peak = 0.3, freq = 900, q = 1.1, type = 'bandpass', sweepTo = null }) {
    if (!this.#ready()) return;
    const start = t0 || this.t;
    const frames = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, start);
    if (sweepTo !== null) filter.frequency.exponentialRampToValueAtTime(Math.max(sweepTo, 20), start + duration);
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    this.#env(gain, start, 0.005, duration * 0.25, duration * 0.7, peak);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(start);
    src.stop(start + duration + 0.05);
  }

  // ------------------------------------------------------------------ cues

  fireAblation() {
    const t = this.#ready() ? this.t : 0;
    this.tone({ type: 'sawtooth', from: 1250, to: 340, t0: t, attack: 0.004, hold: 0.01, release: 0.11, peak: 0.16 });
    this.noise({ t0: t, duration: 0.1, peak: 0.1, freq: 2600, sweepTo: 700, q: 0.8 });
  }

  firePulse() {
    const t = this.#ready() ? this.t : 0;
    this.tone({ type: 'sine', from: 190, to: 720, t0: t, attack: 0.02, hold: 0.05, release: 0.3, peak: 0.24 });
    this.tone({ type: 'triangle', from: 380, to: 1440, t0: t, attack: 0.02, hold: 0.05, release: 0.3, peak: 0.1 });
  }

  hitThreat() {
    const t = this.#ready() ? this.t : 0;
    this.noise({ t0: t, duration: 0.17, peak: 0.22, freq: 640, sweepTo: 180, q: 1.4 });
    this.tone({ type: 'square', from: 220, to: 90, t0: t, attack: 0.003, hold: 0.01, release: 0.1, peak: 0.09 });
  }

  destroyThreat() {
    const t = this.#ready() ? this.t : 0;
    this.noise({ t0: t, duration: 0.4, peak: 0.3, freq: 1500, sweepTo: 130, q: 0.7 });
    this.tone({ type: 'triangle', from: 520, to: 120, t0: t, attack: 0.005, hold: 0.03, release: 0.34, peak: 0.16 });
  }

  /** [spec 8] Collateral damage to healthy tissue: dissonant, unpleasant. */
  collateral() {
    const t = this.#ready() ? this.t : 0;
    this.tone({ type: 'square', from: 330, to: 150, t0: t, attack: 0.005, hold: 0.05, release: 0.3, peak: 0.14 });
    this.tone({ type: 'square', from: 349, to: 158, t0: t + 0.01, attack: 0.005, hold: 0.05, release: 0.3, peak: 0.12, detune: 30 });
  }

  /** [spec 7.3] Three-tone alternating collision alarm plus the low damage thud. */
  collisionAlarm(severe) {
    if (!this.#ready()) return;
    const t = this.t;
    const steps = severe ? [880, 620, 880] : [660, 470, 660];
    steps.forEach((f, i) => {
      this.tone({ type: 'square', from: f, t0: t + i * 0.075, attack: 0.004, hold: 0.03, release: 0.05, peak: 0.13 });
    });
    this.tone({ type: 'sine', from: severe ? 90 : 130, to: 44, t0: t, attack: 0.005, hold: 0.06, release: 0.34, peak: 0.34 });
    this.noise({ t0: t, duration: 0.26, peak: 0.2, freq: 420, sweepTo: 110, q: 0.9 });
  }

  wallScrape() {
    const t = this.#ready() ? this.t : 0;
    this.noise({ t0: t, duration: 0.34, peak: 0.26, freq: 280, sweepTo: 90, q: 0.6, type: 'lowpass' });
  }

  warning() {
    const t = this.#ready() ? this.t : 0;
    [0, 0.16].forEach((d) => this.tone({ type: 'triangle', from: 740, to: 560, t0: t + d, attack: 0.01, hold: 0.05, release: 0.12, peak: 0.16 }));
  }

  deploy() {
    const t = this.#ready() ? this.t : 0;
    [0, 0.12, 0.24, 0.4].forEach((d, i) => {
      this.tone({ type: 'sine', from: 330 * Math.pow(1.26, i), t0: t + d, attack: 0.01, hold: 0.09, release: 0.28, peak: 0.2 });
    });
  }

  success() {
    const t = this.#ready() ? this.t : 0;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone({ type: 'triangle', from: f, t0: t + i * 0.15, attack: 0.015, hold: 0.14, release: 0.5, peak: 0.22 });
    });
  }

  /** [spec 9.5] Descending failure tone under the breakup. */
  failure() {
    const t = this.#ready() ? this.t : 0;
    this.tone({ type: 'sawtooth', from: 420, to: 42, t0: t, attack: 0.02, hold: 0.25, release: 1.3, peak: 0.3 });
    this.tone({ type: 'sine', from: 210, to: 26, t0: t, attack: 0.02, hold: 0.3, release: 1.4, peak: 0.26 });
    this.noise({ t0: t, duration: 1.5, peak: 0.24, freq: 1800, sweepTo: 70, q: 0.5 });
  }
}
