// Kettle Cats: every sound is synthesized with Web Audio at the moment of the action.
// No audio files, nothing to fetch or decode: play() builds a few nodes and starts them at
// ctx.currentTime. unlock() (first pointerdown/keydown) creates the context and pre-builds the
// noise buffers and the reverb impulse, so even the first sound has no delay.
// Mix: sounds -> sfx bus  \
//      music  -> music bus -+-> master (volume, mute) -> compressor -> soft clipper (ceiling ~-0.7 dBFS)
//      rain   -> rain bus  /     (sfx and music also feed a warm convolution reverb)
// The same graph renders into an OfflineAudioContext (renderOffline) so tools/audio_check.mjs can measure it.

import { STATIONS } from './data.js';

const STORE = 'kettle-cats.audio';
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
let rnd = Math.random; // swapped for a seeded one while rendering offline (repeatable measurements)
const pick = (a) => a[Math.floor(rnd() * a.length)];
const vary = (amt) => 1 + (rnd() * 2 - 1) * amt;

// ---------------------------------------------------------------- shared buffers

function makeNoise(ctx, seconds, channels = 1, pink = false) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(channels, len, ctx.sampleRate);
  for (let c = 0; c < channels; c++) {
    const d = buf.getChannelData(c);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = rnd() * 2 - 1;
      if (!pink) { d[i] = w; continue; }
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
  }
  return buf;
}

// A warm room: decaying noise that gets darker as it fades (stereo, 2.2 s, small pre-delay).
function makeImpulse(ctx, seconds = 2.2) {
  const rate = ctx.sampleRate; const len = Math.floor(rate * seconds); const pre = Math.floor(rate * 0.012);
  const buf = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre);
      const k = 0.55 - 0.47 * x; // one-pole lowpass closing over time: bright start, dark tail
      lp += k * ((rnd() * 2 - 1) - lp);
      d[i] = lp * (1 - x) ** 2.2 * Math.exp(-x * 3);
    }
  }
  return buf;
}

function makeClipCurve() {
  const n = 2048; const a = 0.62; const c = 0.92; const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1; const ax = Math.abs(x);
    const y = ax < a ? ax : a + (c - a) * Math.tanh((ax - a) / (c - a));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

// The whole mixing graph for one context (real-time or offline).
function buildGraph(ctx, buffers) {
  const g = { ctx, buffers };
  g.master = ctx.createGain();
  g.comp = ctx.createDynamicsCompressor();
  g.comp.threshold.value = -16; g.comp.knee.value = 10; g.comp.ratio.value = 3;
  g.comp.attack.value = 0.002; g.comp.release.value = 0.2;
  g.clip = ctx.createWaveShaper(); g.clip.curve = makeClipCurve(); g.clip.oversample = 'none';
  g.post = ctx.createGain(); g.post.gain.value = 0.62;
  g.master.connect(g.comp); g.comp.connect(g.post); g.post.connect(g.clip); g.clip.connect(ctx.destination);
  g.sfx = ctx.createGain(); g.sfx.connect(g.master);
  g.musicBus = ctx.createGain(); g.musicBus.gain.value = 0; g.musicBus.connect(g.master);
  g.rainBus = ctx.createGain(); g.rainBus.gain.value = 0; g.rainBus.connect(g.master);
  g.rev = ctx.createGain();
  const conv = ctx.createConvolver(); conv.buffer = buffers.impulse;
  const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 4200;
  const wet = ctx.createGain(); wet.gain.value = 0.9;
  g.rev.connect(conv); conv.connect(warm); warm.connect(wet); wet.connect(g.master);
  return g;
}

function makeBuffers(ctx) {
  return { white: makeNoise(ctx, 2), pink: makeNoise(ctx, 4, 2, true), impulse: makeImpulse(ctx) };
}

// ---------------------------------------------------------------- voice kit

// A Kit plays notes for one sound into `dry` (and `wet` -> reverb), both at the sound's level.
class Kit {
  constructor(g, bus, level) {
    const c = g.ctx; this.g = g; this.c = c;
    this.dry = c.createGain(); this.dry.gain.value = level; this.dry.connect(bus);
    this.wet = c.createGain(); this.wet.gain.value = level; this.wet.connect(g.rev);
  }
  route(node, t, end, { pan = 0, rev = 0.2 } = {}) {
    let out = node;
    if (pan) { const p = this.c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(p); out = p; }
    out.connect(this.dry);
    if (rev > 0) { const s = this.c.createGain(); s.gain.value = rev; out.connect(s); s.connect(this.wet); }
  }
  env(param, t, { a = 0.005, hold = 0, d = 0.3, g = 0.3 }) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(g, t + a);
    if (hold) param.setValueAtTime(g, t + a + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + hold + d);
    return t + a + hold + d;
  }
  // One oscillator note. f2/glide: pitch sweep; vib: vibrato depth (ratio) at vibRate Hz; lp: lowpass.
  tone(t, f, o = {}) {
    const c = this.c; const osc = c.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(f, t);
    if (o.f2) {
      if (o.f1) { osc.frequency.linearRampToValueAtTime(o.f1, t + (o.mid || o.glide / 2)); }
      osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || 0.05));
    }
    if (o.detune) osc.detune.value = o.detune;
    const amp = c.createGain(); const end = this.env(amp.gain, t, o);
    let node = osc;
    if (o.lp) { const f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; f2.Q.value = o.q || 0.7; node.connect(f2); node = f2; }
    node.connect(amp);
    if (o.vib) {
      const lfo = c.createOscillator(); lfo.frequency.value = o.vibRate || 6;
      const depth = c.createGain(); depth.gain.value = f * o.vib;
      lfo.connect(depth); depth.connect(osc.frequency); lfo.start(t); lfo.stop(end + 0.05);
    }
    this.route(amp, t, end, o);
    osc.start(t); osc.stop(end + 0.05);
    return end;
  }
  // Filtered noise burst.
  noise(t, o = {}) {
    const c = this.c; const src = c.createBufferSource(); src.buffer = o.buf || this.g.buffers.white;
    const f = c.createBiquadFilter(); f.type = o.type || 'bandpass'; f.frequency.setValueAtTime(o.f || 2000, t); f.Q.value = o.q ?? 1;
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || 0.1));
    const amp = c.createGain(); const end = this.env(amp.gain, t, o);
    src.connect(f); f.connect(amp); this.route(amp, t, end, o);
    src.start(t, rnd() * 1.5); src.stop(end + 0.05);
    return end;
  }
  // Soft bell: fundamental + gently inharmonic partials.
  bell(t, m, o = {}) {
    const f = typeof m === 'number' && m < 200 ? mtof(m) : m; const g = o.g ?? 0.3; const d = o.d ?? 0.8;
    this.tone(t, f, { ...o, g, d, a: 0.002 });
    this.tone(t, f * 2.01, { ...o, g: g * 0.28, d: d * 0.45, a: 0.002 });
    this.tone(t, f * 3.02, { ...o, g: g * 0.1, d: d * 0.22, a: 0.001 });
    return t + d;
  }
  // Music-box / kalimba tine: round fundamental, a quick metallic overtone and a tiny tick.
  tine(t, m, o = {}) {
    const f = mtof(m); const g = o.g ?? 0.3; const d = o.d ?? 0.7;
    this.tone(t, f, { ...o, g, d, a: 0.003 });
    this.tone(t, f * 4.07, { ...o, g: g * 0.12, d: d * 0.12, a: 0.001 });
    this.tone(t, f * 2, { ...o, g: g * 0.15, d: d * 0.3, a: 0.002 });
    return t + d;
  }
  // Warm soft brass for fanfares: two detuned saws through an opening lowpass.
  brass(t, m, dur, o = {}) {
    const c = this.c; const f = mtof(m); const g = o.g ?? 0.15;
    const amp = c.createGain(); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(f * 1.2, t); lp.frequency.linearRampToValueAtTime(f * 4.5, t + 0.06);
    lp.frequency.exponentialRampToValueAtTime(f * 2, t + dur);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(g, t + 0.04);
    amp.gain.setValueAtTime(g * 0.8, t + Math.max(0.05, dur - 0.05));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur + (o.rel ?? 0.35));
    const end = t + dur + (o.rel ?? 0.35);
    for (const det of [-7, 6]) {
      const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = f; osc.detune.value = det;
      osc.connect(lp); osc.start(t); osc.stop(end + 0.05);
    }
    lp.connect(amp); this.route(amp, t, end, o);
    return end;
  }
  // Wooden knock: a dropping thump plus a short woody click.
  knock(t, o = {}) {
    const p = o.p ?? 1;
    this.tone(t, 210 * p, { f2: 120 * p, glide: 0.05, a: 0.002, d: 0.11, g: 0.7, rev: 0.12 });
    this.tone(t, 620 * p, { type: 'triangle', a: 0.001, d: 0.05, g: 0.3, rev: 0.12 });
    this.noise(t, { f: 1100 * p, q: 2.5, a: 0.001, d: 0.045, g: 0.5, rev: 0.12 });
  }
  // Cat "mrrp": a rolled r (fast flutter) on a rising-falling voice through two formants.
  mrrp(t, o = {}) {
    const c = this.c; const v = o.pitch ?? vary(0.1); const f0 = 430 * v; const up = o.happy ? 1.5 : 1.32; const len = o.len ?? 0.26;
    const src = c.createOscillator(); src.type = 'sawtooth';
    const body = c.createOscillator(); body.type = 'sine';
    for (const fq of [src.frequency, body.frequency]) {
      fq.setValueAtTime(f0 * 0.8, t); fq.linearRampToValueAtTime(f0 * up, t + len * 0.4);
      fq.exponentialRampToValueAtTime(f0 * (up - 0.18), t + len);
    }
    const roll = c.createGain(); roll.gain.value = 0.62;
    const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 30 * vary(0.1);
    const lfoG = c.createGain(); lfoG.gain.setValueAtTime(0.38, t); lfoG.gain.linearRampToValueAtTime(0, t + len * 0.35);
    lfo.connect(lfoG); lfoG.connect(roll.gain);
    const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 4;
    f1.frequency.setValueAtTime(550, t); f1.frequency.linearRampToValueAtTime(1050, t + len * 0.5); f1.frequency.linearRampToValueAtTime(850, t + len);
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 6; f2.frequency.value = 2300 * v;
    const mix = c.createGain(); mix.gain.value = 1;
    const bodyG = c.createGain(); bodyG.gain.value = 0.35;
    src.connect(roll); roll.connect(f1); roll.connect(f2); f1.connect(mix); f2.connect(mix);
    body.connect(bodyG); bodyG.connect(roll);
    const amp = c.createGain();
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(o.g ?? 0.9, t + 0.02);
    amp.gain.setValueAtTime(o.g ?? 0.9, t + len * 0.6); amp.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.06);
    mix.connect(amp); this.route(amp, t, t + len, { rev: 0.18, pan: o.pan || 0 });
    for (const n of [src, body, lfo]) { n.start(t); n.stop(t + len + 0.1); }
  }
  // Purr: low band of noise and a soft hum, pulsed ~25 times a second, breathing in and out.
  purr(t, dur, o = {}) {
    const c = this.c; const rate = 24 * vary(0.12);
    const src = c.createBufferSource(); src.buffer = this.g.buffers.white;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 260 * vary(0.1); bp.Q.value = 1.1;
    const hum = c.createOscillator(); hum.type = 'triangle'; hum.frequency.value = rate * 5;
    const humG = c.createGain(); humG.gain.value = 0.25;
    const pulse = c.createGain(); pulse.gain.value = 0.5;
    const lfo = c.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = rate;
    const depth = c.createGain(); depth.gain.value = 0.5; lfo.connect(depth); depth.connect(pulse.gain);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650; lp.Q.value = 0.5;
    src.connect(bp); bp.connect(lp); lp.connect(pulse); hum.connect(humG); humG.connect(pulse);
    const amp = c.createGain(); const g = o.g ?? 1;
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(g, t + 0.08);
    amp.gain.linearRampToValueAtTime(g * 0.7, t + dur * 0.5); amp.gain.linearRampToValueAtTime(g * 0.95, t + dur * 0.7);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    pulse.connect(amp); this.route(amp, t, t + dur, { rev: 0.05 });
    src.start(t, rnd()); for (const n of [hum, lfo]) n.start(t);
    for (const n of [src, hum, lfo]) n.stop(t + dur + 0.05);
  }
  sparkle(t, n = 6, o = {}) {
    const notes = o.notes || [88, 91, 93, 96, 98, 100, 103];
    let i = Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      i = Math.min(notes.length - 1, i + (rnd() < 0.75 ? 1 : 0));
      this.tone(t + k * (o.gap ?? 0.045), mtof(notes[i]) * vary(0.004), { a: 0.002, d: 0.28, g: (o.g ?? 0.18) * (1 - k * 0.06), rev: 0.5, pan: (rnd() - 0.5) * 0.8 });
    }
    this.noise(t, { type: 'highpass', f: 7000, q: 0.5, a: 0.05, d: 0.35, g: (o.g ?? 0.18) * 0.25, rev: 0.4 });
  }
}

// ---------------------------------------------------------------- the sounds
// level: the sound's gain into the mix (tuned with tools/audio_check.mjs so every effect
// lands at a similar loudness); len: seconds rendered offline; gap: minimum seconds between two.

export const SOUNDS = {
  click: { level: 5.0, len: 0.6, gap: 0.03, fn(k, t) {
    k.tone(t, 1250 * vary(0.04), { f2: 820, glide: 0.025, a: 0.002, d: 0.09, g: 0.45, rev: 0.1 });
    k.tone(t, 460, { type: 'triangle', a: 0.002, d: 0.08, g: 0.35, rev: 0.1 });
    k.noise(t, { f: 2600, q: 1.8, a: 0.001, d: 0.02, g: 0.15, rev: 0 });
  } },
  pet: { level: 5.15, len: 1.4, gap: 0.08, fn(k, t) {
    k.mrrp(t, { g: 0.85 });
    k.purr(t + 0.08, 0.62, { g: 1.1 });
  } },
  coin: { level: 5.95, len: 1, gap: 0.06, fn(k, t, o) {
    const size = Math.max(0, Math.min(1, o.size ?? (o.big ? 1 : 0)));
    const base = mtof(o.note ?? 84) * 2 ** (-size * 6 / 12);
    const pan = o.pan ?? 0;
    k.tone(t, base * 2, { f2: base, glide: 0.014, a: 0.001, d: 0.07 + size * 0.05, g: 0.5, rev: 0.12, pan });
    k.tone(t + 0.035, base * 1.335, { type: 'triangle', lp: 5200, a: 0.002, d: 0.2 + size * 0.2, g: 0.3, rev: 0.3, pan });
    if (size > 0.2) k.tone(t, base / 2, { a: 0.003, d: 0.16 + size * 0.2, g: 0.32 * size, rev: 0.1, pan });
    if (o.big) k.bell(t + 0.08, base * 2, { g: 0.14, d: 0.4, rev: 0.4, pan });
  } },
  upgrade: { level: 3.1, len: 1.6, gap: 0.06, fn(k, t) {
    k.bell(t, 72, { g: 0.32, d: 0.7, rev: 0.3, type: 'sine' });
    k.tone(t, mtof(72), { type: 'triangle', lp: 1600, a: 0.003, d: 0.5, g: 0.16, rev: 0.3 });
    k.bell(t + 0.11, 79, { g: 0.34, d: 0.9, rev: 0.35 });
    k.tone(t + 0.11, mtof(79), { type: 'triangle', lp: 2000, a: 0.003, d: 0.6, g: 0.14, rev: 0.3 });
  } },
  milestone: { level: 4.65, len: 2.4, gap: 0.3, fn(k, t) {
    [72, 76, 79, 84, 88, 91].forEach((m, i) => k.tine(t + i * 0.075, m, { g: 0.28 - i * 0.015, d: 0.9, rev: 0.45, pan: (i - 2.5) * 0.12 }));
    k.tine(t + 0.55, 96, { g: 0.16, d: 1.1, rev: 0.6 });
    k.tine(t + 0.55, 84, { g: 0.16, d: 1.1, rev: 0.6 });
  } },
  build: { level: 3.35, len: 1.8, gap: 0.1, fn(k, t) {
    k.knock(t); k.knock(t + 0.13, { p: 1.12 });
    k.bell(t + 0.27, 79, { g: 0.28, d: 0.8, rev: 0.35 });
    k.bell(t + 0.33, 84, { g: 0.26, d: 1, rev: 0.4 });
  } },
  adopt: { level: 4.05, len: 1.8, gap: 0.2, fn(k, t) {
    k.bell(t, 91, { g: 0.26, d: 0.9, rev: 0.4 });
    k.bell(t + 0.07, 96, { g: 0.2, d: 1, rev: 0.45 });
    k.mrrp(t + 0.16, { happy: true, pitch: 1.12 * vary(0.05), g: 0.8 });
  } },
  room: { level: 2.55, len: 3.2, gap: 0.5, fn(k, t) {
    [[67, 0], [72, 0.18], [76, 0.36]].forEach(([m, d]) => { k.brass(t + d, m, 0.16, { g: 0.12, rev: 0.3 }); k.tine(t + d, m + 12, { g: 0.14, d: 0.4, rev: 0.4 }); });
    k.brass(t + 0.54, 79, 0.34, { g: 0.13, rev: 0.35 }); k.tine(t + 0.54, 91, { g: 0.14, d: 0.6, rev: 0.45 });
    for (const m of [60, 64, 67, 72]) k.brass(t + 0.95, m, 0.95, { g: 0.075, rev: 0.4, rel: 0.6 });
    k.tone(t + 0.95, mtof(48), { a: 0.02, hold: 0.6, d: 0.6, g: 0.25, rev: 0.1 });
    [84, 88, 91, 96].forEach((m, i) => k.tine(t + 1.0 + i * 0.09, m, { g: 0.13, d: 0.9, rev: 0.55, pan: (i - 1.5) * 0.25 }));
  } },
  decor: { level: 11.9, len: 1.6, gap: 0.12, fn(k, t) {
    k.sparkle(t, 7, { g: 0.22 });
    k.tone(t, mtof(79), { type: 'triangle', lp: 2400, a: 0.004, d: 0.35, g: 0.16, rev: 0.3 });
  } },
  hat: { level: 3.5, len: 1.4, gap: 0.1, fn(k, t) {
    k.tone(t, 280, { f2: 820, glide: 0.06, a: 0.004, d: 0.14, g: 0.32, rev: 0.2 });
    k.noise(t, { f: 1500, q: 1.2, a: 0.002, d: 0.03, g: 0.08, rev: 0 });
    k.sparkle(t + 0.07, 5, { g: 0.24 });
  } },
  bird: { level: 14.5, len: 1.1, gap: 0.4, fn(k, t) {
    const v = vary(0.06);
    const chirp = (tt, f, pan) => k.tone(tt, f, { f1: f * 1.55, mid: 0.025, f2: f * 1.05, glide: 0.08, a: 0.006, d: 0.08, g: 0.34, vib: 0.04, vibRate: 45, rev: 0.12, pan });
    chirp(t, 2500 * v, -0.3); chirp(t + 0.14, 2800 * v, -0.2); chirp(t + 0.24, 3200 * v, -0.25);
  } },
  gift: { level: 7.2, len: 1.8, gap: 0.2, fn(k, t) {
    [84, 88, 91, 96, 100].forEach((m, i) => k.bell(t + i * 0.06, m, { g: 0.2, d: 0.6, rev: 0.45, pan: (i - 2) * 0.2 }));
    k.sparkle(t + 0.3, 5, { g: 0.14 });
  } },
  party: { level: 6.5, len: 2, gap: 0.5, fn(k, t) {
    const mel = [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36], [79, 0.54], [81, 0.66], [84, 0.8]];
    mel.forEach(([m, d], i) => k.tine(t + d, m, { g: 0.26, d: i === mel.length - 1 ? 0.8 : 0.3, rev: 0.25, pan: i % 2 ? 0.2 : -0.2 }));
    [[48, 0], [55, 0.36], [48, 0.8]].forEach(([m, d]) => k.tone(t + d, mtof(m), { type: 'triangle', lp: 700, a: 0.004, d: 0.22, g: 0.4, rev: 0.05 }));
    k.noise(t + 0.8, { f: 3000, q: 0.6, a: 0.002, d: 0.12, g: 0.15, rev: 0.3 });
    k.sparkle(t + 0.82, 4, { g: 0.12 });
  } },
  festival: { level: 2.95, len: 4.4, gap: 1, fn(k, t) {
    const chords = [[[60, 64, 67], 0, 0.85], [[65, 69, 72], 0.9, 0.65], [[67, 71, 74], 1.6, 0.55], [[60, 64, 67, 72], 2.2, 1.2]];
    for (const [notes, d, len] of chords) for (const m of notes) k.brass(t + d, m, len, { g: 0.055, rev: 0.45, rel: 0.6 });
    for (const [m, d] of [[48, 0], [53, 0.9], [55, 1.6], [48, 2.2]]) k.tone(t + d, mtof(m), { a: 0.02, hold: 0.3, d: 0.6, g: 0.2, rev: 0.1 });
    const mel = [[79, 0], [84, 0.3], [88, 0.6], [86, 0.9], [84, 1.2], [88, 1.6], [91, 2.2]];
    mel.forEach(([m, d], i) => k.bell(t + d, m, { g: 0.2, d: i === mel.length - 1 ? 1.6 : 0.6, rev: 0.5 }));
    k.sparkle(t + 2.25, 7, { g: 0.13 });
  } },
  error: { level: 4.3, len: 0.8, gap: 0.15, fn(k, t) {
    k.tone(t, 300, { type: 'triangle', f2: 200, glide: 0.14, lp: 900, a: 0.008, d: 0.2, g: 0.6, rev: 0.08 });
    k.tone(t, 150, { f2: 100, glide: 0.14, a: 0.008, d: 0.18, g: 0.35, rev: 0 });
  } },
  // Extras (not in the contract list, used by handle): a tiny chime for hearts and friendship.
  heart: { level: 2.3, len: 1, gap: 0.25, fn(k, t) {
    k.bell(t, 93, { g: 0.2, d: 0.45, rev: 0.45, pan: (rnd() - 0.5) * 0.6 });
    k.bell(t + 0.06, 100, { g: 0.14, d: 0.5, rev: 0.5 });
  } },
};

export const SOUND_NAMES = Object.keys(SOUNDS);

// ---------------------------------------------------------------- music: generative lo-fi
// 72 bpm, swung eighths. Soft pad chords (IV-iii-ii-I and friends), a kalimba melody that wanders
// the pentatonic scale with rests, a round bass, light brushes. Every part is scheduled ahead
// on the audio clock, so it never drifts.

const BEAT = 60 / 72;
const CHORDS = {
  Fmaj7: { root: 41, notes: [53, 57, 60, 64] }, Em7: { root: 40, notes: [52, 55, 59, 62] },
  Dm7: { root: 38, notes: [50, 53, 57, 60] }, Cmaj7: { root: 36, notes: [48, 52, 55, 59] },
  Am7: { root: 45, notes: [52, 55, 57, 60] }, G6: { root: 43, notes: [50, 55, 59, 64] },
  Dm9: { root: 38, notes: [53, 57, 60, 64] }, Gsus: { root: 43, notes: [50, 53, 55, 60] },
};
const PROGS = [
  ['Fmaj7', 'Em7', 'Dm7', 'Cmaj7'],
  ['Dm9', 'Gsus', 'Cmaj7', 'Am7'],
  ['Fmaj7', 'G6', 'Em7', 'Am7'],
  ['Fmaj7', 'Em7', 'Dm9', 'Gsus'],
];
const SCALE = [69, 72, 74, 76, 79, 81, 84, 86, 88]; // pentatonic A4..E6

function newMusicState(t) {
  return { next: t, beat: 0, prog: PROGS[0], mel: 4, phrase: false };
}

// Schedules every music event that starts before `until` into kit `k` (and the pad into `padK`).
function scheduleMusic(k, s, until) {
  while (s.next < until) {
    const t = s.next; const b = s.beat % 4; const barN = Math.floor(s.beat / 4);
    if (b === 0) {
      if (barN % 4 === 0 && barN > 0) s.prog = rnd() < 0.5 ? PROGS[0] : pick(PROGS);
      if (barN % 2 === 0) s.phrase = barN === 0 || (s.phrase ? rnd() < 0.3 : rnd() < 0.8); // play two bars, mostly rest two
      s.chord = CHORDS[s.prog[barN % 4]];
      pad(k, t, s.chord, BEAT * 4);
      k.tone(t, mtof(s.chord.root + 12), { a: 0.03, hold: BEAT * 1.2, d: 1.1, g: 0.2, lp: 400, rev: 0.05 });
    }
    if (b === 2) k.tone(t, mtof(s.chord.root + 12 + (rnd() < 0.4 ? 7 : 0)), { a: 0.03, hold: BEAT * 0.6, d: 0.9, g: 0.15, lp: 400, rev: 0.05 });
    // soft kick on 1 and the "and" of 3, brushes on 2 and 4, ticks on swung eighths
    if (b === 0) k.tone(t, 90, { f2: 48, glide: 0.08, a: 0.003, d: 0.22, g: 0.32, rev: 0 });
    if (b === 2) k.tone(t + BEAT * 0.58, 85, { f2: 48, glide: 0.08, a: 0.003, d: 0.2, g: 0.2, rev: 0 });
    if (b === 1 || b === 3) k.noise(t, { f: 2400, q: 0.7, a: 0.025, d: 0.24, g: 0.09, rev: 0.1, pan: 0.15 });
    for (const [off, gg] of [[0, 0.045], [0.58, 0.032]]) k.noise(t + BEAT * off, { type: 'highpass', f: 6500, q: 0.5, a: 0.002, d: 0.045, g: gg * vary(0.3), rev: 0, pan: -0.2 });
    // kalimba melody on swung eighths
    for (const [off, down] of [[0, true], [0.58, false]]) {
      const p = s.phrase ? (down ? 0.55 : 0.28) : (down ? 0.12 : 0.04);
      if (rnd() >= p) continue;
      const tones = s.chord.notes.map((n) => n % 12);
      let step = Math.round((rnd() * 2 - 1) * 2.2);
      if (s.mel + step < 0 || s.mel + step >= SCALE.length) step = -step;
      s.mel = Math.max(0, Math.min(SCALE.length - 1, s.mel + step));
      if (down && !tones.includes(SCALE[s.mel] % 12)) { // lean on chord tones on the beat
        const near = SCALE.map((m, i) => [Math.abs(i - s.mel), i, m]).filter(([, , m]) => tones.includes(m % 12)).sort((a, z) => a[0] - z[0])[0];
        if (near && near[0] <= 1) s.mel = near[1];
      }
      const m = SCALE[s.mel];
      k.tine(t + BEAT * off, m, { g: 0.2 * vary(0.15), d: 1.3, rev: 0.4, pan: (m - 78) / 30, lp: 3000 });
      if (rnd() < 0.12) k.tine(t + BEAT * off + BEAT * 0.29, m + 12, { g: 0.06, d: 0.8, rev: 0.6 });
    }
    s.beat++; s.next += BEAT;
  }
}

function pad(k, t, chord, len) {
  const c = k.c; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.5;
  const amp = c.createGain(); const end = t + len + 1.4;
  amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(0.055, t + 0.7);
  amp.gain.setValueAtTime(0.055, t + len - 0.1); amp.gain.exponentialRampToValueAtTime(0.0001, end);
  for (const m of chord.notes) {
    for (const det of [-8, 7]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(end + 0.05);
    }
  }
  const saw = c.createOscillator(); saw.type = 'sawtooth'; saw.frequency.value = mtof(chord.notes[0]);
  const sawG = c.createGain(); sawG.gain.value = 0.25; saw.connect(sawG); sawG.connect(lp); saw.start(t); saw.stop(end + 0.05);
  lp.connect(amp); k.route(amp, t, end, { rev: 0.5 });
}

// Rain: a looping band of pink noise whose level drifts slowly, plus the odd droplet.
function startRain(g) {
  const c = g.ctx; const src = c.createBufferSource(); src.buffer = g.buffers.pink; src.loop = true;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 400;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
  const amp = c.createGain(); amp.gain.value = 0.5;
  src.connect(hp); hp.connect(lp); lp.connect(amp); amp.connect(g.rainBus);
  src.start();
  return { src, amp };
}

// ---------------------------------------------------------------- offline rendering (measurement)

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

function offlineGraph(seconds, volume) {
  const ctx = new OfflineAudioContext(2, Math.ceil(44100 * seconds), 44100);
  const g = buildGraph(ctx, makeBuffers(ctx));
  g.master.gain.value = volume;
  return g;
}

// Renders one sound (or 'music' / 'rain') through the real mix into an AudioBuffer.
export async function renderOffline(name, opts = {}, { seconds, volume = DEFAULT_VOLUME, seed = 7 } = {}) {
  const keep = rnd; rnd = seeded(seed);
  try {
    if (name === 'music' || name === 'rain') {
      const g = offlineGraph(seconds || 20, volume);
      if (name === 'music') {
        g.musicBus.gain.value = MUSIC_LEVEL;
        scheduleMusic(new Kit(g, g.musicBus, 1), newMusicState(0.05), (seconds || 20) - 2);
      } else { g.rainBus.gain.value = RAIN_LEVEL; startRain(g); }
      return await g.ctx.startRendering();
    }
    const def = SOUNDS[name]; if (!def) throw new Error(`no sound ${name}`);
    const g = offlineGraph(seconds || def.len + 1.2, volume);
    def.fn(new Kit(g, g.sfx, def.level), 0.02, opts);
    return await g.ctx.startRendering();
  } finally { rnd = keep; }
}

// ---------------------------------------------------------------- the real-time player

const DEFAULT_VOLUME = 0.8;
const MUSIC_LEVEL = 0.34;
const RAIN_LEVEL = 0.11;
const STATION_INDEX = Object.fromEntries(STATIONS.map((s, i) => [s.id, i]));
const COIN_NOTES = [84, 86, 88, 91, 93, 96]; // pentatonic pops, so a flurry sounds like a tune

function loadSettings() {
  try { return { muted: false, volume: DEFAULT_VOLUME, music: true, rain: true, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return { muted: false, volume: DEFAULT_VOLUME, music: true, rain: true }; }
}

class Audio {
  constructor() {
    this.ctx = null; this.g = null;
    this.settings = typeof window === 'undefined' ? { muted: false, volume: DEFAULT_VOLUME, music: true, rain: true } : loadSettings();
    this.last = {}; // name -> ctx time of the last play (per-sound gap)
    this.coinTimes = []; // recent coin pops, for the dish throttle
    this.musicState = null; this.musicTimer = null; this.rainNode = null;
    this.lastPlay = null; // { name, called, start } for the latency check
  }
  get muted() { return !!this.settings.muted; }
  get volume() { return this.settings.volume; }
  get musicOn() { return !!this.settings.music; }
  get rainOn() { return !!this.settings.rain; }
  get unlocked() { return !!this.ctx && this.ctx.state === 'running'; }
  save() { try { localStorage.setItem(STORE, JSON.stringify(this.settings)); } catch { /* storage may be blocked */ } }

  // Call from the first user gesture. Synchronous: creates (or resumes) the context and builds
  // every buffer now, so play() never waits on anything.
  unlock() {
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch { this.ctx = new AC(); }
      this.g = buildGraph(this.ctx, makeBuffers(this.ctx));
      this.applyGain(true);
      // iOS: play one silent sample inside the gesture.
      const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate); s.connect(this.ctx.destination); s.start();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.resume(); });
    }
    this.resume();
    this.syncMusic();
  }
  resume() {
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (this.muted) { if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); return; } // muted: let the audio thread rest
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  applyGain(now = false) {
    if (!this.g) return;
    const v = this.muted ? 0 : this.settings.volume;
    const p = this.g.master.gain;
    if (now) p.value = v; else { p.cancelScheduledValues(this.ctx.currentTime); p.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  }

  // Plays a sound right now. Returns nothing; never awaits.
  play(name, opts = {}) {
    const def = SOUNDS[name];
    if (!def || this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.resume();
    const t = this.ctx.currentTime;
    if (!opts.force && this.last[name] !== undefined && t - this.last[name] < def.gap && t >= this.last[name]) return;
    this.last[name] = t;
    def.fn(new Kit(this.g, this.g.sfx, def.level * (opts.gain ?? 1)), t, opts);
    this.lastPlay = { name, called: t, start: t };
  }

  // Game events -> sounds. Call once per frame with g.drain().
  handle(events) {
    if (!events || !events.length || this.muted) return;
    const once = new Set(); let dish = null;
    for (const e of events) {
      switch (e.type) {
        case 'dish': if (!dish || STATION_INDEX[e.station] > dish) dish = STATION_INDEX[e.station] ?? 0; break;
        case 'pet': once.add('pet'); break;
        case 'friend': case 'purrHeart': once.add('heart'); break;
        case 'upgrade': once.add('upgrade'); break;
        case 'milestone': once.add('milestone'); break;
        case 'build': once.add('build'); break;
        case 'adopt': once.add('adopt'); break;
        case 'assign': once.add('click'); break;
        case 'room': once.add('room'); break;
        case 'decor': once.add('decor'); break;
        case 'hat': case 'wear': once.add('hat'); break;
        case 'bird': once.add('bird'); break;
        case 'gift': once.add(e.kind === 'party' ? 'party' : 'gift'); break;
        case 'festival': once.add('festival'); break;
        default: break;
      }
    }
    // Bigger moments cover smaller ones in the same frame.
    if (once.has('milestone')) once.delete('upgrade');
    if (once.has('festival') || once.has('room')) { once.delete('upgrade'); once.delete('milestone'); once.delete('build'); }
    for (const n of once) this.play(n);
    if (dish !== null && !once.size) this.dishPop(dish);
  }

  // Coin pops from finished dishes: at most ~5 a second, softer when they come thick and fast,
  // notes from a pentatonic set, deeper and richer for the later (bigger) dishes.
  dishPop(stationIndex) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.coinTimes = this.coinTimes.filter((x) => t - x < 1);
    if (this.coinTimes.length && t - this.coinTimes[this.coinTimes.length - 1] < 0.16) return;
    if (this.coinTimes.length >= 5) return;
    const dense = this.coinTimes.length;
    this.coinTimes.push(t);
    const size = stationIndex / Math.max(1, STATIONS.length - 1);
    this.play('coin', { size, note: pick(COIN_NOTES) - Math.round(size * 2), pan: (rnd() - 0.5) * 0.7, gain: 0.8 / (1 + dense * 0.18), force: true });
  }

  // Muted, the context is suspended after the fade so the audio thread stops working too.
  setMuted(b) {
    this.settings.muted = !!b; this.save(); this.applyGain(); this.syncMusic();
    if (!this.ctx) return;
    if (this.muted) setTimeout(() => { if (this.muted && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }, 250);
    else this.resume();
  }
  toggleMute() { this.setMuted(!this.muted); return this.muted; }
  setVolume(v) { this.settings.volume = Math.max(0, Math.min(1, Number(v) || 0)); this.save(); this.applyGain(); }
  music(on = !this.settings.music) { this.settings.music = !!on; this.save(); this.syncMusic(); return this.settings.music; }
  rain(on = !this.settings.rain) { this.settings.rain = !!on; this.save(); this.syncMusic(); return this.settings.rain; }

  // Starts or stops the music and rain to match the settings (only once unlocked).
  syncMusic() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime; const play = this.musicOn && !this.muted;
    const bus = this.g.musicBus.gain; bus.cancelScheduledValues(now); bus.setValueAtTime(bus.value, now);
    if (play) {
      bus.linearRampToValueAtTime(MUSIC_LEVEL, now + 2.5);
      if (!this.musicTimer) {
        this.musicState = newMusicState(now + 0.3);
        const tick = () => {
          const c = this.ctx.currentTime; const s = this.musicState;
          if (s.next < c - 0.2) { s.next = c + 0.1; } // the tab slept: rejoin the clock
          scheduleMusic(new Kit(this.g, this.g.musicBus, 1), s, c + (document.hidden ? 1.6 : 0.6));
        };
        tick(); this.musicTimer = setInterval(tick, 150);
      }
    } else {
      bus.linearRampToValueAtTime(0, now + 0.8);
      if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
    }
    const rain = this.g.rainBus.gain; rain.cancelScheduledValues(now); rain.setValueAtTime(rain.value, now);
    if (play && this.rainOn) {
      if (!this.rainNode) this.rainNode = startRain(this.g);
      rain.linearRampToValueAtTime(RAIN_LEVEL, now + 4);
    } else rain.linearRampToValueAtTime(0, now + 1);
  }
}

export const audio = new Audio();
audio.renderOffline = renderOffline;
audio.names = SOUND_NAMES;

// Unlock on the first gesture even if the page forgets to (unlock is idempotent).
if (typeof window !== 'undefined') {
  const first = () => audio.unlock();
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, first, { capture: true, passive: true });
}
