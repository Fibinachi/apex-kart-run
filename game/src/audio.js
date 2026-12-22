// Synthesised sound. No files: an engine that follows the speed, and short blips for the moments that
// matter. A browser keeps its audio context suspended until a gesture, so the context is created (and
// resumed) on the first key press.

import { ENGINE_MIN_HZ, ENGINE_MAX_HZ, ENGINE_GAIN, MAX_SPEED, MIXER_DEFAULT } from './config.js';

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engine = null;
    this.muted = false;
    this.started = false;
    this.volume = MIXER_DEFAULT;
  }

  /** Builds the graph. Safe to call often; only the first call does work. */
  start() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    this.started = true;
    const ctx = new Ctor();
    this.ctx = ctx;
    if (ctx.state === 'suspended') ctx.resume();

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(ctx.destination);
    this.master = master;

    // The engine: a sawtooth with a square an octave down, through a low-pass, quiet at rest.
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = ENGINE_MIN_HZ;
    const sub = ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = ENGINE_MIN_HZ / 2;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.45;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    filter.Q.value = 3;
    const gain = ctx.createGain();
    gain.gain.value = 0;

    saw.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    saw.start();
    sub.start();

    this.engine = { saw, sub, filter, gain };
  }

  /** Follows the kart: pitch from speed, gain from how hard the engine is working. */
  updateEngine(speed, throttle) {
    if (!this.engine || !this.ctx) return;
    const t = this.ctx.currentTime;
    const frac = Math.max(0, Math.min(1, Math.abs(speed) / MAX_SPEED));
    const hz = ENGINE_MIN_HZ + (ENGINE_MAX_HZ - ENGINE_MIN_HZ) * frac;
    this.engine.saw.frequency.setTargetAtTime(hz, t, 0.06);
    this.engine.sub.frequency.setTargetAtTime(hz / 2, t, 0.06);
    this.engine.filter.frequency.setTargetAtTime(380 + 1500 * frac, t, 0.08);
    const gain = ENGINE_GAIN * (0.18 + 0.82 * frac) * (throttle > 0.05 ? 1 : 0.62);
    this.engine.gain.gain.setTargetAtTime(this.muted ? 0 : gain, t, 0.08);
  }

  /** A short tone with an optional pitch slide. */
  blip(freq, duration, type = 'square', gainScale = 0.28, slideTo = null) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(gainScale, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  /** A filtered noise burst, for impacts. */
  noise(duration = 0.18, gainScale = 0.22, cutoff = 1400) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const frames = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      // A deterministic ramp of noise: the shape matters, not the exact bits.
      const wave = Math.sin(i * 12.9898) * 43758.5453;
      const frac = wave - Math.floor(wave);
      data[i] = (frac * 2 - 1) * (1 - i / frames);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.value = gainScale;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
  }

  // -------------------------------------------------------------- the moments

  countdown(step) {
    // Three rising beeps, then the go.
    const table = { 3: 440, 2: 494, 1: 554 };
    const hz = table[step] ?? 440;
    this.blip(hz, 0.16, 'square', 0.22);
  }

  go() {
    this.blip(660, 0.12, 'square', 0.24);
    this.blip(990, 0.3, 'square', 0.2);
  }

  pickup() {
    this.blip(784, 0.08, 'triangle', 0.18);
    this.blip(1175, 0.14, 'triangle', 0.16);
  }

  hit() {
    this.noise(0.24, 0.3, 900);
    this.blip(120, 0.22, 'sawtooth', 0.16, 60);
  }

  boost() {
    this.blip(300, 0.32, 'sawtooth', 0.18, 900);
  }

  lap() {
    this.blip(880, 0.1, 'square', 0.2);
    this.blip(1320, 0.16, 'square', 0.16);
  }

  flag() {
    this.blip(523, 0.12, 'square', 0.2);
    this.blip(659, 0.12, 'square', 0.2);
    this.blip(784, 0.14, 'square', 0.2);
    this.blip(1047, 0.34, 'square', 0.22);
  }

  /** Toggles the mute and reports the new state. */
  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }
}
