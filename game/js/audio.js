// Kettle Cats audio: every sound is made in code, no audio files to fetch or decode.
// Effects are small Web Audio graphs started at ctx.currentTime the moment play() is called
// (never awaits). The lofi music is a sampler: its instruments (Rhodes-like keys, sub bass,
// kalimba, soft lead, boom-bap drums) and the vinyl and rain loops are rendered in JS into
// AudioBuffers once (cached per sample rate), so a music note is one buffer source and one gain.
// Mix:
//   effects -> sfx bus -> warm lowpass ---------------------------------------\
//              \-> send -> dark room reverb (idle when no effect is ringing)   +-> master (volume, mute)
//   music -> tape wobble (slowly modulated delay) -> "through the wall" lowpass -> music bus -+     -> compressor
//   vinyl crackle + hiss loop ----------------------------------------------------> music bus     -> soft clipper
//   rain loop -----------------------------------------------------------------> rain bus ------/  (~-0.7 dBFS)
// The same graph renders into an OfflineAudioContext (renderOffline) so tools/audio_check.mjs can measure it.

import { STATIONS } from './data.js';

const STORE = 'kettle-cats.audio';
const TAU = Math.PI * 2;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
let rnd = Math.random; // swapped for a seeded one while rendering offline (repeatable measurements)
const pick = (a) => a[Math.floor(rnd() * a.length)];
const vary = (amt) => 1 + (rnd() * 2 - 1) * amt;

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

// ---------------------------------------------------------------- DSP helpers (sample rendering)

// Fast table sine and tanh for rendering samples (cheap enough to make a note in a few ms).
const SN = 4096; const SIN = new Float32Array(SN + 1); for (let i = 0; i <= SN; i++) SIN[i] = Math.sin((i / SN) * TAU);
const SK = SN / TAU;
function fsin(x) { let v = x * SK; v -= Math.floor(v / SN) * SN; const i = v | 0; return SIN[i] + (SIN[i + 1] - SIN[i]) * (v - i); }
const ftanh = (x) => (x < -3 ? -1 : x > 3 ? 1 : (x * (27 + x * x)) / (27 + 9 * x * x));

// RBJ biquad, in place.
function biquad(d, type, f, q, rate) {
  const w = TAU * Math.min(f, rate * 0.45) / rate; const cw = Math.cos(w); const al = Math.sin(w) / (2 * q);
  let b0; let b1; let b2;
  if (type === 'lowpass') { b1 = 1 - cw; b0 = b1 / 2; b2 = b0; } else if (type === 'highpass') { b1 = -(1 + cw); b0 = (1 + cw) / 2; b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al; const a1 = -2 * cw / a0; const a2 = (1 - al) / a0; b0 /= a0; b1 /= a0; b2 /= a0;
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i]; const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; d[i] = y;
  }
  return d;
}
function normalize(d, peak) { let m = 0; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i])); if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m; return d; }
function fadeOut(d, rate, sec) { const n = Math.min(d.length, Math.floor(rate * sec)); for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n; return d; }
function saturate(d, drive) { const k = ftanh(drive); for (let i = 0; i < d.length; i++) d[i] = ftanh(d[i] * drive) / k; return d; }
// A small damped-comb room baked into a sample (costs nothing at play time).
function room(d, rate, mix) {
  const out = new Float32Array(d.length);
  for (const [sec, fb] of [[0.0297, 0.7], [0.0371, 0.68], [0.0411, 0.66], [0.0437, 0.64]]) {
    const D = Math.floor(sec * rate); const line = new Float32Array(D); let j = 0; let lp = 0;
    for (let i = 0; i < d.length; i++) { const y = line[j]; lp += 0.35 * (y - lp); line[j] = d[i] + lp * fb; if (++j === D) j = 0; out[i] += y * 0.25; }
  }
  for (let i = 0; i < d.length; i++) d[i] += out[i] * mix;
  return d;
}
// Seamless loop: the extra tail is cross-faded (equal power) into the head.
function loopify(d, F) {
  const L = d.length - F; const out = d.slice(0, L);
  for (let i = 0; i < F; i++) { const x = i / F; out[i] = d[i] * Math.sqrt(x) + d[L + i] * Math.sqrt(1 - x); }
  return out;
}
function pinkNoise(n, r) {
  const d = new Float32Array(n); let b0 = 0; let b1 = 0; let b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return d;
}
const whiteNoise = (n, r, a = 1) => { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = (r() * 2 - 1) * a; return d; };

// ---------------------------------------------------------------- instruments (rendered once)

// Electric piano: 1:1 FM with a "bark" that fades, a detuned chorus partner, a short tine ping,
// a little tube warmth, a dusty top and a small room.
function renderKeys(m, rate, r) {
  const f = mtof(m); const n = Math.floor(rate * 3.6); const d = new Float32Array(n);
  const tau = 2.1 * Math.max(0.45, Math.min(1.5, (260 / f) ** 0.5));
  const kEnv = Math.exp(-1 / (tau * rate)); const kIdx = Math.exp(-7 / rate); const kTine = Math.exp(-38 / rate);
  const w1 = TAU * f / rate; const w2 = w1 * 1.0024; const wt = w1 * 7.1; const tine = f * 7.1 < rate * 0.42;
  const att = Math.floor(rate * 0.004);
  let env = 1; let idx = 1; let te = 1; let p1 = 0; let p2 = r() * TAU; let pt = 0;
  for (let i = 0; i < n; i++) {
    const I = 0.35 + 1.15 * idx;
    let x = (fsin(p1 + I * fsin(p1)) + 0.5 * fsin(p2 + I * 0.7 * fsin(p2))) * env;
    if (tine) x += 0.16 * te * fsin(pt);
    if (i < att) x *= i / att;
    d[i] = x; p1 += w1; p2 += w2; pt += wt; env *= kEnv; idx *= kIdx; te *= kTine;
  }
  saturate(d, 0.9); biquad(d, 'lowpass', 3600, 0.6, rate); room(d, rate, 0.18); fadeOut(d, rate, 0.2);
  return normalize(d, 0.6);
}
// Kalimba: round fundamental, the tine's high mode, a soft pluck.
function renderKalimba(m, rate, r) {
  const f = mtof(m); const n = Math.floor(rate * 1.7); const d = new Float32Array(n);
  const tau = 0.62 * Math.min(1.4, (440 / f) ** 0.4); const kE = Math.exp(-1 / (tau * rate)); const kO = Math.exp(-16 / rate);
  const w = TAU * f / rate; const hi = f * 5.9 < rate * 0.42; const att = Math.floor(rate * 0.002);
  let p = 0; let e = 1; let eo = 1;
  for (let i = 0; i < n; i++) {
    let x = fsin(p) * e + 0.05 * fsin(2 * p) * e * eo + (hi ? 0.12 * fsin(5.9 * p) * eo : 0);
    if (i < rate * 0.004) x += (r() * 2 - 1) * 0.12 * (1 - i / (rate * 0.004));
    if (i < att) x *= i / att;
    d[i] = x; p += w; e *= kE; eo *= kO;
  }
  biquad(d, 'lowpass', 4200, 0.6, rate); room(d, rate, 0.22); fadeOut(d, rate, 0.25);
  return normalize(d, 0.6);
}
// Soft breathy lead (an ocarina-ish sine) with late vibrato; the player shapes its length.
function renderLead(m, rate, r) {
  const f = mtof(m); const n = Math.floor(rate * 2.6); const d = new Float32Array(n);
  let p = 0; let br = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const vd = t < 0.3 ? 0 : Math.min(1, (t - 0.3) / 0.5) * 0.0045;
    p += TAU * f * (1 + vd * fsin(TAU * 4.6 * t)) / rate;
    br += 0.08 * ((r() * 2 - 1) - br);
    const env = t < 0.08 ? Math.sin((t / 0.08) * Math.PI / 2) : t > 2.3 ? Math.max(0, Math.cos(((t - 2.3) / 0.3) * Math.PI / 2)) : 1;
    d[i] = (fsin(p) + 0.2 * fsin(2 * p) + 0.06 * fsin(3 * p) + br * 0.35) * env;
  }
  biquad(d, 'lowpass', 3000, 0.6, rate); room(d, rate, 0.22);
  return normalize(d, 0.5);
}
// Round sub bass with a tiny pitch drop at the start.
function renderBass(m, rate) {
  const f = mtof(m); const n = Math.floor(rate * 2.4); const d = new Float32Array(n);
  const kE = Math.exp(-1 / (1.5 * rate)); const att = Math.floor(rate * 0.006);
  let p = 0; let e = 1;
  for (let i = 0; i < n; i++) {
    const t = i / rate; const fr = f * (1 + 0.025 * Math.exp(-t * 60));
    p += TAU * fr / rate;
    let x = (fsin(p) + 0.28 * fsin(2 * p) + 0.07 * fsin(3 * p)) * e;
    if (i < att) x *= i / att;
    d[i] = x; e *= kE;
  }
  saturate(d, 1.2); biquad(d, 'lowpass', 650, 0.7, rate); fadeOut(d, rate, 0.2);
  return normalize(d, 0.7);
}

function renderKick(rate, r, soft) {
  const n = Math.floor(rate * 0.55); const d = new Float32Array(n); const att = Math.floor(rate * 0.0015);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate; const fr = soft ? 44 + 52 * Math.exp(-t * 24) : 48 + 70 * Math.exp(-t * 32);
    p += TAU * fr / rate;
    let x = Math.sin(p) * Math.exp(-t * (soft ? 5.5 : 7)) + (r() * 2 - 1) * 0.25 * Math.exp(-t * 600);
    if (i < att) x *= i / att;
    d[i] = x;
  }
  saturate(d, 1.5); biquad(d, 'lowpass', 1800, 0.7, rate); fadeOut(d, rate, 0.05);
  return normalize(d, 0.9);
}
function renderSnare(rate, r, brush) {
  const n = Math.floor(rate * 0.45); const nz = biquad(whiteNoise(n, r), 'bandpass', brush ? 2600 : 1800, brush ? 0.5 : 0.7, rate); const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const en = brush ? Math.min(1, t / 0.008) * Math.exp(-t * 9) : Math.exp(-t * 16);
    const body = brush ? 0 : (0.7 * Math.sin(TAU * 180 * t) + 0.35 * Math.sin(TAU * 330 * t)) * Math.exp(-t * 26);
    d[i] = nz[i] * en * (brush ? 1.8 : 1.4) + body * 0.5;
  }
  biquad(d, 'lowpass', 4500, 0.7, rate); fadeOut(d, rate, 0.05);
  return normalize(d, 0.8);
}
function renderRim(rate, r) {
  const n = Math.floor(rate * 0.15); const nz = biquad(whiteNoise(n, r), 'bandpass', 3000, 0.8, rate); const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    d[i] = 0.5 * Math.sin(TAU * 1650 * t) * Math.exp(-t * 70) + 0.6 * Math.sin(TAU * 420 * t) * Math.exp(-t * 45) + nz[i] * 0.8 * Math.exp(-t * 90);
  }
  biquad(d, 'lowpass', 5000, 0.7, rate); fadeOut(d, rate, 0.02);
  return normalize(d, 0.7);
}
function renderHat(rate, r, decay, len) {
  const n = Math.floor(rate * len); const d = whiteNoise(n, r);
  biquad(d, 'highpass', 7000, 0.7, rate); biquad(d, 'lowpass', 10000, 0.7, rate);
  for (let i = 0; i < n; i++) { const t = i / rate; d[i] *= Math.min(1, t / 0.001) * Math.exp(-t * decay); }
  fadeOut(d, rate, 0.01);
  return normalize(d, 0.5);
}
// Vinyl bed: soft hiss band plus sparse crackle pops (an odd bigger one), panned, looped.
function renderVinyl(rate, r) {
  const L = Math.floor(rate * 8.4); const F = Math.floor(rate * 0.3); const N = L + F;
  const out = [];
  const crack = [new Float32Array(N), new Float32Array(N)];
  for (let i = Math.floor(rate * 0.02); ;) {
    i += Math.max(1, Math.floor(-Math.log(1 - r()) * rate / 13));
    if (i >= N) break;
    const big = r() < 0.035; const a = big ? 0.35 + r() * 0.35 : 0.03 + r() ** 2 * 0.15;
    const tau = rate * (big ? 0.0006 : 0.00025) * (0.5 + r()); const pan = r(); const gl = Math.sqrt(1 - pan); const gr = Math.sqrt(pan);
    const k = Math.exp(-1 / tau); let e = a;
    for (let j = 0; j < tau * 6 && i + j < N; j++) { const v = e * (r() * 2 - 1); crack[0][i + j] += v * gl; crack[1][i + j] += v * gr; e *= k; }
  }
  const hiss = biquad(biquad(whiteNoise(N, r, 0.05), 'lowpass', 5000, 0.7, rate), 'highpass', 1500, 0.7, rate);
  for (let c = 0; c < 2; c++) {
    biquad(crack[c], 'highpass', 900, 0.6, rate); biquad(crack[c], 'lowpass', 7500, 0.7, rate);
    const off = c ? N >> 1 : 0; // the right channel hears the same hiss half a loop later
    for (let i = 0; i < N; i++) crack[c][i] += hiss[(i + off) % N];
    out.push(loopify(crack[c], F));
  }
  const m = Math.max(...out.map((d) => d.reduce((a, x) => Math.max(a, Math.abs(x)), 0)));
  for (const d of out) for (let i = 0; i < d.length; i++) d[i] *= 0.8 / m;
  return out;
}
// Rain on the window: banded pink noise and the odd droplet, looped.
function renderRain(rate, r) {
  const L = Math.floor(rate * 7); const F = Math.floor(rate * 0.4); const N = L + F; const out = [];
  for (let c = 0; c < 2; c++) {
    const d = pinkNoise(N, r); biquad(d, 'highpass', 400, 1, rate); biquad(d, 'lowpass', 2600, 1, rate);
    for (let i = 0; i < N; i++) d[i] *= 0.5;
    for (let i = 0; ;) {
      i += Math.max(1, Math.floor(-Math.log(1 - r()) * rate / 1.4));
      if (i >= N) break;
      const f = 1500 + r() * 2200; const a = 0.012 + r() * 0.025;
      for (let k = 0; k < rate * 0.03 && i + k < N; k++) { const t = k / rate; d[i + k] += a * Math.sin(TAU * f * t * (1 + t * 8)) * Math.exp(-t / 0.006); }
    }
    out.push(loopify(d, F));
  }
  return out;
}
// Tape wow for the music: seconds of delay swing, a slow sway plus a slower drift, looping every 24 s.
function renderWow(rate) {
  const n = rate * 24; const d = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / rate; d[i] = 0.0012 * Math.sin(TAU * (11 / 24) * t) + 0.0018 * Math.sin(TAU * (2 / 24) * t + 1) + 0.0004 * Math.sin(TAU * (5 / 24) * t + 2); }
  return d;
}
// A warm room for the effects: decaying noise that darkens as it fades (stereo, 1.6 s).
function renderImpulse(rate, r, seconds = 1.6) {
  const len = Math.floor(rate * seconds); const pre = Math.floor(rate * 0.012); const out = [];
  for (let c = 0; c < 2; c++) {
    const d = new Float32Array(len); let lp = 0;
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre); const k = 0.45 - 0.4 * x;
      lp += k * ((r() * 2 - 1) - lp);
      d[i] = lp * (1 - x) ** 2.2 * Math.exp(-x * 3);
    }
    out.push(d);
  }
  return out;
}

// Every buffer is made on first use and kept, one set per sample rate (offline renders share it).
// Each item has its own seeded noise, so buffers are identical however many times they are made.
const BANKS = new Map();
const NOTE_RENDER = { keys: renderKeys, kal: renderKalimba, lead: renderLead, bass: renderBass };
class Bank {
  constructor(ctx) {
    this.ctx = ctx; this.rate = ctx.sampleRate; this.lo = this.rate >= 44100 ? this.rate / 2 : this.rate; // tonal samples at half rate
    this.items = new Map();
  }
  buffer(channels, rate) {
    const len = channels[0].length;
    const b = typeof AudioBuffer === 'function' ? new AudioBuffer({ numberOfChannels: channels.length, length: len, sampleRate: rate }) : this.ctx.createBuffer(channels.length, len, rate);
    channels.forEach((d, c) => b.getChannelData(c).set(d));
    return b;
  }
  get(name) {
    let b = this.items.get(name);
    if (!b) {
      const r = seeded(hash(name)); const R = this.rate; const lo = this.lo; // the loops have nothing above ~8 kHz: half rate
      const [chans, rate] = {
        white: () => [[whiteNoise(R * 2, r)], R], wow: () => [[renderWow(8000)], 8000], impulse: () => [renderImpulse(R, r), R], rain: () => [renderRain(lo, r), lo], vinyl: () => [renderVinyl(lo, r), lo],
        kick: () => [[renderKick(R, r, false)], R], kick2: () => [[renderKick(R, r, true)], R], snare: () => [[renderSnare(R, r, false)], R], brush: () => [[renderSnare(R, r, true)], R],
        rim: () => [[renderRim(R, r)], R], hat0: () => [[renderHat(R, r, 45, 0.12)], R], hat1: () => [[renderHat(R, r, 60, 0.1)], R], hat2: () => [[renderHat(R, r, 35, 0.14)], R], ohat: () => [[renderHat(R, r, 7, 0.6)], R],
      }[name]();
      b = this.buffer(chans, rate); this.items.set(name, b);
    }
    return b;
  }
  // Tonal instruments: one sample every 3 semitones, played within a semitone by playbackRate.
  note(kind, m) {
    const base = 3 * Math.round(m / 3); const key = kind + base;
    let b = this.items.get(key);
    if (!b) { b = this.buffer([NOTE_RENDER[kind](base, this.lo, seeded(hash(key)))], this.lo); this.items.set(key, b); }
    return { buf: b, rate: 2 ** ((m - base) / 12) };
  }
}
function bankFor(ctx) { let b = BANKS.get(ctx.sampleRate); if (!b) { b = new Bank(ctx); BANKS.set(ctx.sampleRate, b); } return b; }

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
function buildGraph(ctx, lazyReverb = false) {
  const g = { ctx, bank: bankFor(ctx) };
  g.master = ctx.createGain();
  g.comp = ctx.createDynamicsCompressor();
  g.comp.threshold.value = -16; g.comp.knee.value = 10; g.comp.ratio.value = 3;
  g.comp.attack.value = 0.002; g.comp.release.value = 0.2;
  g.clip = ctx.createWaveShaper(); g.clip.curve = makeClipCurve(); g.clip.oversample = 'none';
  g.post = ctx.createGain(); g.post.gain.value = 0.62;
  g.master.connect(g.comp); g.comp.connect(g.post); g.post.connect(g.clip); g.clip.connect(ctx.destination);
  // Effects: a gentle lowpass takes the shine off, like a warm little speaker.
  g.sfxWarm = ctx.createBiquadFilter(); g.sfxWarm.type = 'lowpass'; g.sfxWarm.frequency.value = 5200; g.sfxWarm.Q.value = 0.5;
  g.sfx = ctx.createGain(); g.sfx.connect(g.sfxWarm); g.sfxWarm.connect(g.master);
  g.musicBus = ctx.createGain(); g.musicBus.gain.value = 0; g.musicBus.connect(g.master);
  g.rainBus = ctx.createGain(); g.rainBus.gain.value = 0; g.rainBus.connect(g.master);
  g.rev = ctx.createGain();
  const conv = ctx.createConvolver();
  g.setReverb = () => { if (!conv.buffer) conv.buffer = g.bank.get('impulse'); }; // the live game sets it just after the first gesture
  if (!lazyReverb) g.setReverb();
  const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 3200;
  const wet = ctx.createGain(); wet.gain.value = 0.9;
  g.rev.connect(conv); conv.connect(warm); warm.connect(wet); wet.connect(g.master);
  // Tape: one slow LFO (in cents) that every effect tone listens to, so they wobble a hair together.
  g.tape = ctx.createGain(); g.tape.gain.value = 6;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.55; lfo.connect(g.tape); lfo.start();
  return g;
}

// ---------------------------------------------------------------- effect voice kit

// A Kit plays notes for one sound into `dry` (and `wet` -> reverb), both at the sound's level.
// When its last node ends, dry and wet are disconnected so the whole little graph can go.
class Kit {
  constructor(g, bus, level) {
    const c = g.ctx; this.g = g; this.c = c;
    this.dry = c.createGain(); this.dry.gain.value = level; this.dry.connect(bus);
    this.wet = c.createGain(); this.wet.gain.value = level; this.wet.connect(g.rev);
    this.endT = 0; this.endSrc = null; this.taped = [];
  }
  track(src, stop) { if (stop > this.endT) { this.endT = stop; this.endSrc = src; } }
  finish() {
    if (!this.endSrc) return;
    const { dry, wet, taped } = this; const tape = this.g.tape;
    this.endSrc.onended = () => { dry.disconnect(); wet.disconnect(); for (const p of taped) { try { tape.disconnect(p); } catch { /* already gone */ } } };
  }
  wobble(param) { this.g.tape.connect(param); this.taped.push(param); }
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
    osc.detune.value = (o.detune || 0) + (rnd() * 2 - 1) * 4; // a little tape imperfection
    this.wobble(osc.detune);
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
    osc.start(t); osc.stop(end + 0.05); this.track(osc, end + 0.05);
    return end;
  }
  // Filtered noise burst.
  noise(t, o = {}) {
    const c = this.c; const src = c.createBufferSource(); src.buffer = o.buf || this.g.bank.get('white');
    const f = c.createBiquadFilter(); f.type = o.type || 'bandpass'; f.frequency.setValueAtTime(o.f || 2000, t); f.Q.value = o.q ?? 1;
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide || 0.1));
    const amp = c.createGain(); const end = this.env(amp.gain, t, o);
    src.connect(f); f.connect(amp); this.route(amp, t, end, o);
    src.start(t, rnd() * 1.5); src.stop(end + 0.05); this.track(src, end + 0.05);
    return end;
  }
  // Soft bell: fundamental + gently inharmonic partials (kept low: round, not shiny).
  bell(t, m, o = {}) {
    const f = typeof m === 'number' && m < 200 ? mtof(m) : m; const g = o.g ?? 0.3; const d = o.d ?? 0.8;
    this.tone(t, f, { ...o, g, d, a: 0.003 });
    this.tone(t, f * 2.01, { ...o, g: g * 0.2, d: d * 0.4, a: 0.002 });
    this.tone(t, f * 3.02, { ...o, g: g * 0.05, d: d * 0.2, a: 0.002 });
    return t + d;
  }
  // Kalimba tine: round fundamental, a quick soft overtone and a tiny tick.
  tine(t, m, o = {}) {
    const f = mtof(m); const g = o.g ?? 0.3; const d = o.d ?? 0.7;
    this.tone(t, f, { ...o, g, d, a: 0.003 });
    this.tone(t, f * 4.07, { ...o, g: g * 0.07, d: d * 0.1, a: 0.001 });
    this.tone(t, f * 2, { ...o, g: g * 0.12, d: d * 0.3, a: 0.002 });
    return t + d;
  }
  // Warm soft brass for fanfares: two detuned saws through a lowpass that opens only a little.
  brass(t, m, dur, o = {}) {
    const c = this.c; const f = mtof(m); const g = o.g ?? 0.15;
    const amp = c.createGain(); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(f * 1.1, t); lp.frequency.linearRampToValueAtTime(f * 3.2, t + 0.07);
    lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + dur);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(g, t + 0.05);
    amp.gain.setValueAtTime(g * 0.8, t + Math.max(0.06, dur - 0.05));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur + (o.rel ?? 0.35));
    const end = t + dur + (o.rel ?? 0.35);
    for (const det of [-7, 6]) {
      const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = f; osc.detune.value = det;
      this.wobble(osc.detune);
      osc.connect(lp); osc.start(t); osc.stop(end + 0.05); this.track(osc, end + 0.05);
    }
    lp.connect(amp); this.route(amp, t, end, o);
    return end;
  }
  // Wooden knock: a dropping thump plus a short woody click.
  knock(t, o = {}) {
    const p = o.p ?? 1;
    this.tone(t, 200 * p, { f2: 115 * p, glide: 0.05, a: 0.002, d: 0.12, g: 0.7, rev: 0.12 });
    this.tone(t, 560 * p, { type: 'triangle', a: 0.001, d: 0.05, g: 0.28, rev: 0.12 });
    this.noise(t, { f: 950 * p, q: 2.5, a: 0.001, d: 0.045, g: 0.45, rev: 0.12 });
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
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 6; f2.frequency.value = 2100 * v;
    const mix = c.createGain(); mix.gain.value = 1;
    const bodyG = c.createGain(); bodyG.gain.value = 0.4;
    src.connect(roll); roll.connect(f1); roll.connect(f2); f1.connect(mix); f2.connect(mix);
    body.connect(bodyG); bodyG.connect(roll);
    const amp = c.createGain();
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(o.g ?? 0.9, t + 0.02);
    amp.gain.setValueAtTime(o.g ?? 0.9, t + len * 0.6); amp.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.06);
    mix.connect(amp); this.route(amp, t, t + len, { rev: 0.18, pan: o.pan || 0 });
    for (const n of [src, body, lfo]) { n.start(t); n.stop(t + len + 0.1); }
    this.track(src, t + len + 0.1);
  }
  // Purr: low band of noise and a soft hum, pulsed ~25 times a second, breathing in and out.
  purr(t, dur, o = {}) {
    const c = this.c; const rate = 24 * vary(0.12);
    const src = c.createBufferSource(); src.buffer = this.g.bank.get('white');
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
    this.track(src, t + dur + 0.05);
  }
  sparkle(t, n = 6, o = {}) {
    const notes = o.notes || [84, 86, 88, 91, 93, 96, 98];
    let i = Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      i = Math.min(notes.length - 1, i + (rnd() < 0.75 ? 1 : 0));
      this.tone(t + k * (o.gap ?? 0.05), mtof(notes[i]) * vary(0.004), { a: 0.003, d: 0.3, g: (o.g ?? 0.18) * (1 - k * 0.06), rev: 0.5, pan: (rnd() - 0.5) * 0.8 });
    }
    this.noise(t, { type: 'highpass', f: 5000, q: 0.5, a: 0.05, d: 0.3, g: (o.g ?? 0.18) * 0.15, rev: 0.4 });
  }
}

// ---------------------------------------------------------------- the sounds
// level: the sound's gain into the mix (tuned with tools/audio_check.mjs so every effect
// lands at a similar loudness); len: seconds rendered offline; gap: minimum seconds between two.

export const SOUNDS = {
  click: { level: 5.6, len: 0.6, gap: 0.03, fn(k, t) {
    k.tone(t, 980 * vary(0.04), { f2: 640, glide: 0.025, a: 0.002, d: 0.08, g: 0.45, rev: 0.1 });
    k.tone(t, 400, { type: 'triangle', a: 0.002, d: 0.08, g: 0.38, rev: 0.1 });
    k.noise(t, { f: 1800, q: 1.8, a: 0.001, d: 0.02, g: 0.14, rev: 0 });
  } },
  pet: { level: 5.4, len: 1.4, gap: 0.08, fn(k, t) {
    k.mrrp(t, { g: 0.85 });
    k.purr(t + 0.08, 0.62, { g: 1.1 });
  } },
  coin: { level: 6.6, len: 1, gap: 0.06, fn(k, t, o) {
    const size = Math.max(0, Math.min(1, o.size ?? (o.big ? 1 : 0)));
    const base = mtof(o.note ?? 81) * 2 ** (-size * 6 / 12);
    const pan = o.pan ?? 0;
    k.tone(t, base * 2, { f2: base, glide: 0.016, a: 0.002, d: 0.07 + size * 0.05, g: 0.48, rev: 0.12, pan });
    k.tone(t + 0.035, base * 1.335, { type: 'triangle', lp: 3600, a: 0.003, d: 0.22 + size * 0.2, g: 0.32, rev: 0.3, pan });
    if (size > 0.2) k.tone(t, base / 2, { a: 0.003, d: 0.16 + size * 0.2, g: 0.32 * size, rev: 0.1, pan });
    if (o.big) k.bell(t + 0.08, base * 2, { g: 0.14, d: 0.4, rev: 0.4, pan });
  } },
  upgrade: { level: 3.2, len: 1.6, gap: 0.06, fn(k, t) {
    k.bell(t, 72, { g: 0.32, d: 0.7, rev: 0.3, type: 'sine' });
    k.tone(t, mtof(72), { type: 'triangle', lp: 1400, a: 0.003, d: 0.5, g: 0.16, rev: 0.3 });
    k.bell(t + 0.11, 79, { g: 0.34, d: 0.9, rev: 0.35 });
    k.tone(t + 0.11, mtof(79), { type: 'triangle', lp: 1800, a: 0.003, d: 0.6, g: 0.14, rev: 0.3 });
  } },
  milestone: { level: 4.8, len: 2.4, gap: 0.3, fn(k, t) {
    // a rolled Cmaj9, like a little Rhodes flourish
    [72, 76, 79, 83, 86, 91].forEach((m, i) => k.tine(t + i * 0.075, m, { g: 0.28 - i * 0.015, d: 0.9, rev: 0.45, pan: (i - 2.5) * 0.12 }));
    k.tine(t + 0.55, 88, { g: 0.16, d: 1.1, rev: 0.6 });
    k.tine(t + 0.55, 84, { g: 0.16, d: 1.1, rev: 0.6 });
  } },
  build: { level: 3.5, len: 1.8, gap: 0.1, fn(k, t) {
    k.knock(t); k.knock(t + 0.13, { p: 1.12 });
    k.bell(t + 0.27, 79, { g: 0.28, d: 0.8, rev: 0.35 });
    k.bell(t + 0.33, 84, { g: 0.26, d: 1, rev: 0.4 });
  } },
  adopt: { level: 4.3, len: 1.8, gap: 0.2, fn(k, t) {
    k.bell(t, 86, { g: 0.26, d: 0.9, rev: 0.4 });
    k.bell(t + 0.07, 91, { g: 0.2, d: 1, rev: 0.45 });
    k.mrrp(t + 0.16, { happy: true, pitch: 1.12 * vary(0.05), g: 0.8 });
  } },
  room: { level: 2.7, len: 3.2, gap: 0.5, fn(k, t) {
    [[67, 0], [72, 0.18], [76, 0.36]].forEach(([m, d]) => { k.brass(t + d, m, 0.16, { g: 0.12, rev: 0.3 }); k.tine(t + d, m + 12, { g: 0.14, d: 0.4, rev: 0.4 }); });
    k.brass(t + 0.54, 79, 0.34, { g: 0.13, rev: 0.35 }); k.tine(t + 0.54, 91, { g: 0.14, d: 0.6, rev: 0.45 });
    for (const m of [60, 64, 67, 71]) k.brass(t + 0.95, m, 0.95, { g: 0.075, rev: 0.4, rel: 0.6 });
    k.tone(t + 0.95, mtof(48), { a: 0.02, hold: 0.6, d: 0.6, g: 0.25, rev: 0.1 });
    [83, 86, 88, 91].forEach((m, i) => k.tine(t + 1.0 + i * 0.09, m, { g: 0.13, d: 0.9, rev: 0.55, pan: (i - 1.5) * 0.25 }));
  } },
  decor: { level: 11, len: 1.6, gap: 0.12, fn(k, t) {
    k.sparkle(t, 7, { g: 0.22 });
    k.tone(t, mtof(79), { type: 'triangle', lp: 2000, a: 0.004, d: 0.35, g: 0.16, rev: 0.3 });
  } },
  hat: { level: 3.7, len: 1.4, gap: 0.1, fn(k, t) {
    k.tone(t, 260, { f2: 760, glide: 0.06, a: 0.004, d: 0.14, g: 0.32, rev: 0.2 });
    k.noise(t, { f: 1300, q: 1.2, a: 0.002, d: 0.03, g: 0.08, rev: 0 });
    k.sparkle(t + 0.07, 5, { g: 0.24 });
  } },
  bird: { level: 16, len: 1.1, gap: 0.4, fn(k, t) {
    const v = vary(0.06);
    const chirp = (tt, f, pan) => k.tone(tt, f, { f1: f * 1.5, mid: 0.025, f2: f * 1.05, glide: 0.08, a: 0.006, d: 0.08, g: 0.34, vib: 0.04, vibRate: 45, rev: 0.12, pan });
    chirp(t, 2400 * v, -0.3); chirp(t + 0.14, 2700 * v, -0.2); chirp(t + 0.24, 3000 * v, -0.25);
  } },
  gift: { level: 7.4, len: 1.8, gap: 0.2, fn(k, t) {
    [79, 83, 86, 91, 95].forEach((m, i) => k.bell(t + i * 0.06, m, { g: 0.2, d: 0.6, rev: 0.45, pan: (i - 2) * 0.2 }));
    k.sparkle(t + 0.3, 5, { g: 0.14 });
  } },
  party: { level: 6.6, len: 2, gap: 0.5, fn(k, t) {
    const mel = [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36], [79, 0.54], [81, 0.66], [84, 0.8]];
    mel.forEach(([m, d], i) => k.tine(t + d, m, { g: 0.26, d: i === mel.length - 1 ? 0.8 : 0.3, rev: 0.25, pan: i % 2 ? 0.2 : -0.2 }));
    [[48, 0], [55, 0.36], [48, 0.8]].forEach(([m, d]) => k.tone(t + d, mtof(m), { type: 'triangle', lp: 600, a: 0.004, d: 0.22, g: 0.4, rev: 0.05 }));
    k.noise(t + 0.8, { f: 2400, q: 0.6, a: 0.002, d: 0.12, g: 0.14, rev: 0.3 });
    k.sparkle(t + 0.82, 4, { g: 0.12 });
  } },
  festival: { level: 3.1, len: 4.4, gap: 1, fn(k, t) {
    const chords = [[[60, 64, 67, 71], 0, 0.85], [[65, 69, 72, 76], 0.9, 0.65], [[67, 71, 74, 77], 1.6, 0.55], [[60, 64, 67, 71, 74], 2.2, 1.2]];
    for (const [notes, d, len] of chords) for (const m of notes) k.brass(t + d, m, len, { g: 0.05, rev: 0.45, rel: 0.6 });
    for (const [m, d] of [[48, 0], [53, 0.9], [55, 1.6], [48, 2.2]]) k.tone(t + d, mtof(m), { a: 0.02, hold: 0.3, d: 0.6, g: 0.2, rev: 0.1 });
    const mel = [[79, 0], [84, 0.3], [88, 0.6], [86, 0.9], [84, 1.2], [88, 1.6], [91, 2.2]];
    mel.forEach(([m, d], i) => k.bell(t + d, m, { g: 0.2, d: i === mel.length - 1 ? 1.6 : 0.6, rev: 0.5 }));
    k.sparkle(t + 2.25, 7, { g: 0.13 });
  } },
  error: { level: 4.4, len: 0.8, gap: 0.15, fn(k, t) {
    k.tone(t, 290, { type: 'triangle', f2: 195, glide: 0.14, lp: 800, a: 0.01, d: 0.2, g: 0.6, rev: 0.08 });
    k.tone(t, 145, { f2: 98, glide: 0.14, a: 0.01, d: 0.18, g: 0.35, rev: 0 });
  } },
  // Extras (not in the contract list, used by handle): a tiny chime for hearts and friendship.
  heart: { level: 2.4, len: 1, gap: 0.25, fn(k, t) {
    k.bell(t, 88, { g: 0.2, d: 0.45, rev: 0.45, pan: (rnd() - 0.5) * 0.6 });
    k.bell(t + 0.06, 95, { g: 0.14, d: 0.5, rev: 0.5 });
  } },
};

export const SOUND_NAMES = Object.keys(SOUNDS);

// ---------------------------------------------------------------- music: generative lofi
// Tunes of ~1.5-2.5 minutes, each with its own key, tempo (70-80 bpm), swing, progression(s),
// drum pattern, comping style and lead instrument, in sections: intro (filtered keys, hats), A
// (drums, bass, keys), B (+ a sparse melody), break (drums drop, kalimba), A2, outro (filter
// closes), then a bar or two of just vinyl. Chords are voice-led; drums are swung and lazy,
// with fills at section ends. Bars are planned one at a time and started a fraction of a second
// ahead on the audio clock, so nothing drifts and each batch is small.

// Chord tones above the root (4 voices, rootless where it sounds nicer: the bass has the root).
const QUAL = {
  maj7: [0, 4, 7, 11], maj9: [4, 7, 11, 14], '6/9': [4, 7, 9, 14], m7: [0, 3, 7, 10], m9: [3, 7, 10, 14], m11: [3, 10, 14, 17],
  9: [4, 7, 10, 14], 13: [4, 10, 14, 21], '9sus': [5, 7, 10, 14], m6: [3, 7, 9, 14], '7b9': [4, 7, 10, 13],
};
// [degree in semitones from the key, quality, beats]; each loops every 4 bars.
const PROGS = [
  { name: 'ii-V-I', chords: [[2, 'm9', 4], [7, '13', 4], [0, 'maj9', 4], [0, '6/9', 4]] },
  { name: 'IV-iii-vi', chords: [[5, 'maj9', 4], [4, 'm7', 4], [9, 'm9', 4], [9, 'm11', 4]] },
  { name: 'vi-ii-V-I', chords: [[9, 'm9', 4], [2, 'm9', 4], [7, '9sus', 2], [7, '13', 2], [0, 'maj9', 4]] },
  { name: 'I-vi-IV-iv', chords: [[0, 'maj9', 4], [9, 'm9', 4], [5, 'maj9', 4], [5, 'm6', 4]] },
  { name: 'IV-III7-vi-v-I7', chords: [[5, 'maj9', 4], [4, '7b9', 4], [9, 'm9', 2], [7, 'm7', 2], [0, '9', 4]] },
  { name: 'turnaround', chords: [[0, 'maj9', 2], [9, 'm9', 2], [2, 'm9', 2], [7, '13', 2], [4, 'm7', 2], [9, 'm9', 2], [2, 'm9', 2], [7, '9sus', 2]] },
  { name: 'vi-IV-ii-III7', chords: [[9, 'm9', 4], [5, 'maj9', 4], [2, 'm11', 4], [4, '9sus', 2], [4, '7b9', 2]] },
  { name: 'ii-iii-IV', chords: [[2, 'm9', 4], [4, 'm7', 4], [5, 'maj9', 4], [4, 'm7', 2], [2, 'm9', 2]] },
];
for (const p of PROGS) {
  p.bars = []; let beat = 0;
  for (const [deg, q, beats] of p.chords) { (p.bars[Math.floor(beat / 4)] ||= []).push({ beat: beat % 4, beats, deg, q }); beat += beats; }
}
const KEYS = [0, 2, 3, 5, 7, 8, 10]; // C D Eb F G Ab Bb
const KICKS = ['x.........x.....', 'x......x..x.....', 'x.........x..x..', 'x..x......x.....', 'x.....x...x.....'];
const HATS = ['x.x.x.x.x.x.x.x.', 'x.xxx.x.x.xxx.x.', 'x.x.x.xxx.x.x.xx', 'x.x.x.x.x.x.x.x.'];
const GHOSTS = [[], [7], [7, 15], [9], [15]];
const FIRST = [['intro', 2], ['A', 8], ['B', 8], ['break', 4], ['A2', 8], ['outro', 4]];
const TEMPLATES = [
  [['intro', 4], ['A', 8], ['B', 8], ['break', 4], ['A2', 8], ['outro', 4]],
  [['intro', 2], ['A', 8], ['B', 8], ['A2', 8], ['outro', 4]],
  [['intro', 4], ['B', 8], ['break', 4], ['B', 8], ['outro', 2]],
  [['intro', 2], ['A', 8], ['break', 4], ['B', 8], ['A2', 4], ['outro', 4]],
  [['intro', 4], ['A', 4], ['B', 8], ['break', 2], ['B', 8], ['outro', 4]],
];
const DRUMS = new Set(['A', 'B', 'A2']);

function planTune(prev) {
  let a = pick(PROGS); for (let k = 0; prev && a === prev.prog && k < 8; k++) a = pick(PROGS);
  const b = rnd() < 0.5 ? a : pick(PROGS.filter((p) => p !== a));
  const T = {
    prog: a, progB: b, key: pick(KEYS), bpm: 70 + Math.floor(rnd() * 11), swing: 0.16 + rnd() * 0.14, lay: 0.01 + rnd() * 0.02,
    kick: pick(KICKS), kick2: rnd() < 0.5, hats: pick(HATS), ghosts: pick(GHOSTS), snare: pick(['snare', 'snare', 'brush', 'rim']),
    comp: pick(['whole', 'push', 'stabs']), bassPat: Math.floor(rnd() * 3), lead: pick(['kal', 'lead', 'keys']), wall: 2900 + rnd() * 1300,
  };
  T.beat = 60 / T.bpm;
  T.map = [];
  for (const [kind, n] of prev ? pick(TEMPLATES) : FIRST) for (let i = 0; i < n; i++) T.map.push({ kind, i, n, prog: kind === 'B' ? b : a, last: i === n - 1 });
  const rest = rnd() < 0.4 ? 2 : 1;
  for (let i = 0; i < rest; i++) T.map.push({ kind: 'rest', i, n: rest, prog: a, last: i === rest - 1 });
  T.scale = []; for (let m = 62; m <= 88; m++) if ([0, 2, 4, 7, 9].includes((m - T.key + 120) % 12)) T.scale.push(m);
  T.mid = T.scale.reduce((bi, m, i) => (Math.abs(m - 74) < Math.abs(T.scale[bi] - 74) ? i : bi), 0);
  return T;
}

const segsOf = (info) => (info.kind === 'outro' && info.last ? [{ beat: 0, beats: 4, deg: 0, q: 'maj9', end: true }] : info.prog.bars[info.i % info.prog.bars.length]);
const pcsOf = (T, sg) => QUAL[sg.q].map((iv) => (T.key + sg.deg + iv) % 12);

// Voice leading: of the close-position stacks that fit the middle of the keyboard, take the one
// that moves least from the last chord (and avoids muddy seconds down low).
function voice(T, sg, prev) {
  const pcs = pcsOf(T, sg); let best = null; let bestS = Infinity;
  for (let lo = 50; lo <= 61; lo++) {
    if (!pcs.includes(lo % 12)) continue;
    const notes = [lo, ...pcs.filter((p) => p !== lo % 12).map((p) => lo + ((p - lo + 120) % 12)).sort((x, y) => x - y)];
    if (notes[notes.length - 1] > 77) continue;
    let s = rnd() * 0.6;
    for (let i = 1; i < notes.length; i++) if (notes[i] - notes[i - 1] < 2 && notes[i - 1] < 60) s += 3;
    const mid = notes.reduce((x, y) => x + y, 0) / notes.length;
    if (prev) { for (let i = 0; i < notes.length; i++) s += Math.abs(notes[i] - prev[Math.min(i, prev.length - 1)]); s += 0.2 * Math.abs(mid - 63); } else s += Math.abs(mid - 62);
    if (s < bestS) { bestS = s; best = notes; }
  }
  return best;
}

function makeMotif(T) {
  const notes = []; let step = pick([0, 0, 2, 3, 4, 6]); let d = T.mid + Math.round((rnd() * 2 - 1) * 2);
  const count = 3 + Math.floor(rnd() * 4);
  for (let i = 0; i < count && step < 26; i++) {
    const len = i === count - 1 ? 6 + Math.floor(rnd() * 6) : pick([2, 2, 3, 4, 6]);
    notes.push({ step, d: Math.max(0, Math.min(T.scale.length - 1, d)), len });
    step += len + (rnd() < 0.25 ? 2 : 0); d += pick([-2, -1, -1, 0, 1, 1, 2]);
  }
  return notes;
}
const vary2 = (T, mo) => mo.map((n, i) => (i >= mo.length - 2 ? { ...n, d: Math.max(0, Math.min(T.scale.length - 1, n.d + pick([-2, -1, 1, 2]))) } : n));

// The music's instruments and buses in one context.
class Music {
  constructor(g) {
    const c = g.ctx; this.g = g; this.c = c; this.bank = g.bank;
    this.in = c.createGain();
    this.wobble = c.createDelay(0.05); this.wobble.delayTime.value = 0.014; // tape wow: a slowly swaying delay bends the pitch
    this.wow = c.createBufferSource(); this.wow.buffer = this.bank.get('wow'); this.wow.loop = true; // a pre-rendered LFO
    this.wow.connect(this.wobble.delayTime); this.wow.start();
    this.wall = c.createBiquadFilter(); this.wall.type = 'lowpass'; this.wall.frequency.value = 700; this.wall.Q.value = 0.75;
    this.in.connect(this.wobble); this.wobble.connect(this.wall); this.wall.connect(g.musicBus);
    const bus = (level, pan) => {
      const b = c.createGain(); b.gain.value = level;
      if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; b.connect(p); p.connect(this.in); } else b.connect(this.in);
      return b;
    };
    this.buses = { keys: bus(0.95, -0.12), lead: bus(1.0, 0.22), bass: bus(0.38), drums: bus(0.53), hats: bus(1.25, -0.25) };
    this.vinylGain = c.createGain(); this.vinylGain.gain.value = 0.22; this.vinylGain.connect(g.musicBus);
    this.vinyl = null;
  }
  solo(name) { for (const [k, b] of Object.entries(this.buses)) b.gain.value = k === name ? b.gain.value : 0; if (name !== 'vinyl') this.vinylGain.gain.value = 0; }
  startVinyl(t) { if (this.vinyl) return; const s = this.c.createBufferSource(); s.buffer = this.bank.get('vinyl'); s.loop = true; s.connect(this.vinylGain); s.start(t, rnd() * 8); this.vinyl = s; }
  stopVinyl(t) { if (!this.vinyl) return; const s = this.vinyl; this.vinyl = null; s.stop(t); s.onended = () => s.disconnect(); }
  // One buffer voice: source -> gain -> bus. dur/rel shape a release; the gain is dropped when it ends.
  hit(dest, buf, t, g, rate = 1, dur, rel = 0.3) {
    const c = this.c; const s = c.createBufferSource(); s.buffer = buf; if (rate !== 1) s.playbackRate.value = rate;
    const a = c.createGain(); a.gain.value = g;
    let end = t + buf.duration / rate;
    if (dur !== undefined && t + dur + rel < end) { a.gain.setValueAtTime(g, t + dur); a.gain.setTargetAtTime(0, t + dur, rel / 4); end = t + dur + rel; }
    s.connect(a); a.connect(dest); s.start(Math.max(0, t)); s.stop(end + 0.02);
    s.onended = () => a.disconnect();
  }
  note(kind, bus, m, t, g, dur, rel) { const { buf, rate } = this.bank.note(kind, m); this.hit(this.buses[bus], buf, t, g, rate, dur, rel); }
  drum(name, bus, t, g, rate = 1) { this.hit(this.buses[bus], this.bank.get(name), t, g, rate); }
  // "Through the wall": the lowpass opens over the intro, dips for the break, closes in the outro.
  automate(T, info, t0, len) {
    let f = T.wall;
    if (info.kind === 'intro') f = 700 * (T.wall / 700) ** ((info.i + 1) / info.n);
    else if (info.kind === 'break') f = 1500;
    else if (info.kind === 'outro') f = T.wall * (650 / T.wall) ** ((info.i + 1) / info.n);
    else if (info.kind === 'rest') f = 600;
    this.wall.frequency.setTargetAtTime(f, Math.max(0, t0), len / 3);
  }
}

function newMusicState(t) { return { barT: t, bar: 0, tune: null, queue: [], qi: 0, voicing: null, pushed: null, motif: null, motif2: null, a2: false }; }

// Plans the next bar: decisions now, node creation later (queued events, started just in time).
function planBar(mu, s) {
  if (!s.tune || s.bar >= s.tune.map.length) { s.tune = planTune(s.tune); s.bar = 0; s.pushed = null; }
  const T = s.tune; const info = T.map[s.bar]; const next = T.map[s.bar + 1] || null;
  const t0 = s.barT; const B = T.beat; const q = B / 4;
  const st = (k) => t0 + k * q + (k % 2 ? T.swing * q : 0);
  const ev = []; const at = (t, fn) => ev.push({ t, fn });
  mu.automate(T, info, t0, 4 * B);
  const kind = info.kind;
  if (kind !== 'rest') {
    const segs = segsOf(info);
    // keys
    const strum = (v, t, dur, vel) => {
      const roll = 0.01 + rnd() * 0.012; // rolled a little, bottom to top
      v.forEach((m, i) => { const tt = t + i * roll; const g = vel * (i === v.length - 1 ? 1.1 : 1) * vary(0.1); at(tt, () => mu.note('keys', 'keys', m, tt, g, dur - i * roll, 0.5)); });
    };
    const nextSegs = next && next.kind !== 'rest' ? segsOf(next) : null;
    const push = T.comp === 'push' && nextSegs && nextSegs[0].beat === 0 && segs[segs.length - 1].beats >= 2 && rnd() < 0.65;
    for (const [n, sg] of segs.entries()) {
      const t = st(sg.beat * 4) + (rnd() - 0.5) * 0.01; const lastSeg = n === segs.length - 1;
      let v; let skip = false;
      if (sg.beat === 0 && s.pushed) { v = s.pushed; skip = true; } else v = voice(T, sg, s.voicing);
      s.voicing = v;
      let dur = sg.end ? 4 * B + 1.2 : sg.beats * B - 0.06;
      if (lastSeg && push) dur = st(14) - t - 0.03;
      const vel = kind === 'intro' || kind === 'outro' ? 0.2 : 0.22;
      if (!skip) {
        if (T.comp === 'stabs' && sg.beats === 4 && !sg.end) { strum(v, t, 1.5 * B, vel); strum(v.slice(1), st(rnd() < 0.5 ? 10 : 6), 0.9 * B, vel * 0.6); } else strum(v, t, dur, vel);
      }
      // bass
      const bassOn = kind !== 'intro' || info.i > 0;
      if (bassOn) {
        const root = (T.key + sg.deg) % 12; const bm = 33 + ((root - 9 + 12) % 12);
        const sparse = kind === 'intro' || kind === 'break' || kind === 'outro' || sg.beats < 4;
        const b = (tt, m, d, g) => at(tt, () => mu.note('bass', 'bass', m, tt, g * vary(0.06), d, 0.12));
        if (sparse) b(t, bm, sg.end ? 3.5 * B : sg.beats * B * 0.85, 0.8);
        else if (T.bassPat === 0) { b(t, bm, 1.6 * B, 0.8); b(st(10), bm, 1.2 * B, 0.62); } else if (T.bassPat === 1) { b(t, bm, 1.7 * B, 0.8); b(st(8), bm + 7 > 46 ? bm - 5 : bm + 7, 1.5 * B, 0.65); } else {
          b(t, bm, 2.8 * B, 0.8);
          const nr = nextSegs ? (T.key + nextSegs[0].deg) % 12 : root; const nb = 33 + ((nr - 9 + 12) % 12);
          b(st(14), nb + (rnd() < 0.5 ? -1 : 1), 0.4 * B, 0.5);
        }
      }
    }
    s.pushed = null;
    if (push) { const v2 = voice(T, nextSegs[0], s.voicing); const t = st(14); strum(v2, t, 4 * B - (t - t0) + nextSegs[0].beats * B - 0.06, 0.21); s.pushed = v2; s.voicing = v2; }
    // drums
    const drums = DRUMS.has(kind) || (kind === 'outro' && info.i < info.n / 2);
    if (drums || kind === 'intro') {
      let fill = null;
      if (drums && info.last && next && next.kind !== kind) fill = pick(['stop', 'roll', 'tom', 'drop']);
      else if (drums && info.i % 4 === 3 && rnd() < 0.3) fill = pick(['roll', 'ohat']);
      const kick = T.kick2 ? 'kick2' : 'kick'; const hatsOnly = kind === 'intro';
      for (let k = 0; k < (fill === 'stop' ? 8 : 16); k++) {
        const t = st(k);
        if (!hatsOnly && T.kick[k] === 'x' && fill !== 'drop') at(t, () => mu.drum(kick, 'drums', t, 0.85 * vary(0.08)));
        if (!hatsOnly && (k === 4 || k === 12)) { const tt = t + T.lay; at(tt, () => mu.drum(T.snare, 'drums', tt, 0.62 * vary(0.08))); }
        if (!hatsOnly && T.ghosts.includes(k) && rnd() < 0.7) at(t, () => mu.drum('snare', 'drums', t, 0.13 * vary(0.2)));
        if (T.hats[k] === 'x') {
          const open = k === 14 && (fill === 'ohat' || (!hatsOnly && info.i % 4 === 3 && rnd() < 0.4));
          const vel = (k % 4 === 0 ? 0.55 : k % 2 === 0 ? 0.42 : 0.26) * (hatsOnly ? 0.55 : 1) * vary(0.15);
          const tt = t + (rnd() - 0.5) * 0.008;
          at(tt, () => mu.drum(open ? 'ohat' : pick(['hat0', 'hat1', 'hat2']), 'hats', tt, open ? vel * 0.7 : vel));
        }
      }
      if (fill === 'roll') [13, 14, 15].forEach((k, i) => { const t = st(k); at(t, () => mu.drum('snare', 'drums', t, 0.2 + i * 0.12)); });
      if (fill === 'tom') [12, 13, 14].forEach((k, i) => { const t = st(k); at(t, () => mu.drum('kick2', 'drums', t, 0.5, 2.4 - i * 0.4)); });
    }
    // melody: a motif in two-bar phrases with long rests (B), now and then in A2; kalimba in the break
    const chordAt = (step) => segs.filter((sg) => sg.beat * 4 <= step).pop() || segs[0];
    const play = (mo, half, inst, g) => {
      for (const n of mo) {
        if (Math.floor(n.step / 16) !== half) continue;
        let d = n.d; const pcs = pcsOf(T, chordAt(n.step % 16)); pcs.push((T.key + chordAt(n.step % 16).deg) % 12);
        if (n.step % 4 === 0 && !pcs.includes(T.scale[d] % 12)) { for (const dd of [d - 1, d + 1]) if (T.scale[dd] !== undefined && pcs.includes(T.scale[dd] % 12)) { d = dd; break; } }
        const m = T.scale[d]; const t = st(n.step % 16) + (rnd() - 0.5) * 0.012;
        at(t, () => mu.note(inst, 'lead', m, t, g * vary(0.12), inst === 'kal' ? undefined : n.len * q * 0.95, 0.35));
      }
    };
    const ph = Math.floor(info.i / 2); const half = info.i % 2;
    if (kind === 'B' || kind === 'A2') {
      if (info.i === 0 || !s.motif) { s.motif = makeMotif(T); s.motif2 = vary2(T, s.motif); }
      if (half === 0) s.a2 = rnd() < 0.45;
      const inst = T.lead; const g = inst === 'kal' ? 0.5 : inst === 'lead' ? 0.36 : 0.32;
      if (kind === 'B' && ph % 2 === 0) play(ph % 4 === 2 ? s.motif2 : s.motif, half, inst, g);
      if (kind === 'A2' && ph % 2 === 1 && s.a2) play(s.motif2, half, inst, g * 0.8);
    }
    if (kind === 'break' && (info.i % 2 === 0 || rnd() < 0.5)) {
      const sg = segs[0]; const pcs = pcsOf(T, sg); const tones = T.scale.filter((m) => m >= 69 && m <= 86 && pcs.includes(m % 12));
      const steps = pick([[0, 3, 6, 10], [2, 6, 10], [0, 4, 7, 11, 14]]);
      steps.forEach((k, i) => { if (!tones.length) return; const m = tones[Math.min(tones.length - 1, i + Math.floor(rnd() * 2))]; const t = st(k); at(t, () => mu.note('kal', 'lead', m, t, 0.4 * vary(0.15))); });
    }
    if (kind === 'intro' && info.last && rnd() < 0.5) { const m = T.scale[T.mid]; const t = st(12); at(t, () => mu.note('kal', 'lead', m, t, 0.35)); }
  }
  s.barT += 4 * B; s.bar++;
  ev.sort((x, y) => x.t - y.t); s.queue = ev; s.qi = 0;
}

// Starts every queued music event before `until` (skipping ones already in the past).
function scheduleMusic(mu, s, until, now = 0) {
  for (let guard = 0; guard < 4096; guard++) {
    while (s.qi < s.queue.length && s.queue[s.qi].t < until) { const e = s.queue[s.qi++]; if (e.t >= now - 0.03) e.fn(); }
    if (s.qi < s.queue.length || s.barT >= until) return;
    planBar(mu, s);
  }
}

// The arrangement over `minutes` without making a sound (for tools/audio_check.mjs).
export function musicPlan(minutes = 20, seed = 7) {
  const keep = rnd; rnd = seeded(seed);
  try {
    const tunes = []; let sec = 0; let T = null;
    while (sec < minutes * 60) { T = planTune(T); tunes.push(T); sec += T.map.length * 4 * T.beat; }
    const bars = tunes.flatMap((x) => x.map);
    const drumless = bars.filter((b) => !(DRUMS.has(b.kind) || (b.kind === 'outro' && b.i < b.n / 2))).length;
    return {
      tunes: tunes.length, seconds: Math.round(sec), progressions: new Set(tunes.flatMap((x) => [x.prog.name, x.progB.name])).size,
      keys: new Set(tunes.map((x) => x.key)).size, tempos: new Set(tunes.map((x) => x.bpm)).size, leads: new Set(tunes.map((x) => x.lead)).size,
      drumlessShare: drumless / bars.length,
    };
  } finally { rnd = keep; }
}

// Rain: one pre-rendered loop (banded noise and droplets) into the rain bus.
function startRain(g, t = 0) {
  const src = g.ctx.createBufferSource(); src.buffer = g.bank.get('rain'); src.loop = true;
  src.connect(g.rainBus); src.start(t, rnd() * 6);
  return src;
}

// ---------------------------------------------------------------- offline rendering (measurement)

function offlineGraph(seconds, volume) {
  const ctx = new OfflineAudioContext(2, Math.ceil(44100 * seconds), 44100);
  const g = buildGraph(ctx);
  g.master.gain.value = volume;
  return g;
}

// Renders one sound (or 'music' / 'rain') through the real mix into an AudioBuffer.
// Music options: solo ('keys' | 'lead' | 'bass' | 'drums' | 'hats' | 'vinyl'), rain (adds the rain bed).
export async function renderOffline(name, opts = {}, { seconds, volume = DEFAULT_VOLUME, seed = 7 } = {}) {
  const keep = rnd; rnd = seeded(seed);
  try {
    if (name === 'music' || name === 'rain') {
      const sec = seconds || 20; const g = offlineGraph(sec, volume);
      if (name === 'music') {
        g.musicBus.gain.value = MUSIC_LEVEL;
        const mu = new Music(g); if (opts.solo) mu.solo(opts.solo);
        mu.startVinyl(0.05);
        scheduleMusic(mu, newMusicState(0.05), sec - 2);
      }
      if (name === 'rain' || opts.rain) { g.rainBus.gain.value = RAIN_LEVEL; startRain(g); }
      return await g.ctx.startRendering();
    }
    const def = SOUNDS[name]; if (!def) throw new Error(`no sound ${name}`);
    const g = offlineGraph(seconds || def.len + 1.2, volume);
    const k = new Kit(g, g.sfx, def.level); def.fn(k, 0.02, opts); k.finish();
    return await g.ctx.startRendering();
  } finally { rnd = keep; }
}

// ---------------------------------------------------------------- the real-time player

const DEFAULT_VOLUME = 0.8;
const MUSIC_LEVEL = 0.34;
const RAIN_LEVEL = 0.11;
const STATION_INDEX = Object.fromEntries(STATIONS.map((s, i) => [s.id, i]));
const COIN_NOTES = [79, 81, 84, 86, 88, 91]; // pentatonic pops, so a flurry sounds like a tune

function loadSettings() {
  try { return { muted: false, volume: DEFAULT_VOLUME, music: true, rain: true, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return { muted: false, volume: DEFAULT_VOLUME, music: true, rain: true }; }
}

class Audio {
  constructor() {
    this.ctx = null; this.g = null; this.mu = null;
    this.settings = typeof window === 'undefined' ? { muted: false, volume: DEFAULT_VOLUME, music: true, rain: true } : loadSettings();
    this.last = {}; // name -> ctx time of the last play (per-sound gap)
    this.coinTimes = []; // recent coin pops, for the dish throttle
    this.musicState = null; this.musicTimer = null; this.rainNode = null; this.rainSoon = null;
    this.lastPlay = null; // { name, called, start } for the latency check
  }
  get muted() { return !!this.settings.muted; }
  get volume() { return this.settings.volume; }
  get musicOn() { return !!this.settings.music; }
  get rainOn() { return !!this.settings.rain; }
  get unlocked() { return !!this.ctx && this.ctx.state === 'running'; }
  save() { try { localStorage.setItem(STORE, JSON.stringify(this.settings)); } catch { /* storage may be blocked */ } }

  // Call from the first user gesture. Synchronous: creates (or resumes) the context and builds
  // the effect buffers now, so play() never waits on anything. The music and rain start right
  // after the gesture (their samples are rendered then, off the click's critical path).
  unlock() {
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch { this.ctx = new AC(); }
      this.g = buildGraph(this.ctx, true);
      this.g.bank.get('white');
      this.applyGain(true);
      // iOS: play one silent sample inside the gesture.
      const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate); s.connect(this.ctx.destination); s.start();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.resume(); });
      // Then, in tasks of their own (short, so no frame hitches): the reverb, the music, the rain.
      setTimeout(() => this.g.setReverb(), 0);
      setTimeout(() => this.syncMusic(), 40);
    }
    this.resume();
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
    const k = new Kit(this.g, this.g.sfx, def.level * (opts.gain ?? 1));
    def.fn(k, t, opts); k.finish();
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

  // Starts or stops the music and rain to match the settings (only once unlocked). Stopped loops
  // really stop (no silent sources left running).
  syncMusic() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime; const play = this.musicOn && !this.muted;
    const bus = this.g.musicBus.gain; bus.cancelScheduledValues(now); bus.setValueAtTime(bus.value, now);
    if (play) {
      bus.linearRampToValueAtTime(MUSIC_LEVEL, now + 2.5);
      if (!this.mu) this.mu = new Music(this.g);
      this.mu.startVinyl(now);
      if (!this.musicTimer) {
        this.musicState = newMusicState(now + 0.3);
        const tick = () => {
          const c = this.ctx.currentTime; const s = this.musicState;
          if (s.barT < c - 0.1) { s.qi = s.queue.length; s.barT = c + 0.1; } // the tab slept: rejoin the clock
          scheduleMusic(this.mu, s, c + (document.hidden ? 1.6 : 0.5), c);
        };
        setTimeout(tick, 0); this.musicTimer = setInterval(tick, 200);
      }
    } else {
      bus.linearRampToValueAtTime(0, now + 0.8);
      if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
      if (this.mu) this.mu.stopVinyl(now + 0.9);
    }
    const rain = this.g.rainBus.gain; rain.cancelScheduledValues(now); rain.setValueAtTime(rain.value, now);
    if (play && this.rainOn) {
      if (!this.rainNode && !this.rainSoon) {
        this.rainSoon = setTimeout(() => { this.rainSoon = null; if (!this.rainNode && this.musicOn && !this.muted && this.rainOn) this.rainNode = startRain(this.g, this.ctx.currentTime); }, 120);
      }
      rain.linearRampToValueAtTime(RAIN_LEVEL, now + 4);
    } else {
      rain.linearRampToValueAtTime(0, now + 1);
      if (this.rainNode) { const r = this.rainNode; this.rainNode = null; r.stop(now + 1.1); r.onended = () => r.disconnect(); }
    }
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
