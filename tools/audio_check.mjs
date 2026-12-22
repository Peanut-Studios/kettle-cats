// Measures every synthesized sound and checks that play() is instant.
// Renders each sound offline through the real mix (game/js/audio.js), prints peak / RMS / loudest
// 100 ms in dBFS and fails if a sound is silent (< -30 dBFS peak) or clips (> 0 dBFS), or if
// effects drift more than 8 dB apart in loudness. Then it clicks the page (a real gesture),
// plays every sound on the live AudioContext and checks each one starts at ctx.currentTime.
// The music is also checked for variety (a 20 minute arrangement), for every stem being audible,
// and for lightness: live, it only starts pre-rendered buffer sources (no oscillators), a few a second.
// Usage: node tools/audio_check.mjs            (the checks)
//        node tools/audio_check.mjs --wav out.wav [seconds]   (a mono 16-bit WAV of the music + rain, for listening)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await serve('.');
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${server.address().port}/tools/audio_check.html`);
await page.waitForSelector('body[data-ready="1"]');

const wavAt = process.argv.indexOf('--wav');
if (wavAt > 0) {
  const file = process.argv[wavAt + 1]; const seconds = Number(process.argv[wavAt + 2]) || 60;
  const { b64, gainDb } = await page.evaluate(([sec]) => window.wav(sec, { rain: true }), [seconds]);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  console.log(`wrote ${file}: ${seconds} s of music + rain, mono 16-bit, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB (normalized +${gainDb.toFixed(1)} dB for listening)`);
  await browser.close(); server.close(); process.exit(0);
}

let fail = 0;
const bad = (msg) => { console.log(`FAIL ${msg}`); fail++; };
const f = (x) => x.toFixed(1).padStart(6);

console.log('sound        peak dB  rms dB  loud100ms  length');
const names = await page.evaluate(() => window.SOUND_NAMES);
const rows = [];
for (const name of names) {
  const r = await page.evaluate((n) => window.measure(n), name);
  rows.push(r);
  console.log(`${name.padEnd(12)} ${f(r.peak)}  ${f(r.rms)}  ${f(r.st)}     ${r.dur.toFixed(2)} s`);
  if (r.peak < -30) bad(`${name} is silent (${r.peak.toFixed(1)} dBFS peak)`);
  if (r.peak > 0) bad(`${name} clips (${r.peak.toFixed(1)} dBFS peak)`);
}
for (const [label, opts] of [['coin small', { size: 0 }], ['coin big', { size: 1, big: true }]]) {
  const r = await page.evaluate(([o]) => window.measure('coin', o), [opts]);
  console.log(`${label.padEnd(12)} ${f(r.peak)}  ${f(r.rms)}  ${f(r.st)}     ${r.dur.toFixed(2)} s`);
}
const fx = rows.filter((r) => r.name !== 'heart'); // the heart chime is deliberately quiet (it is ambient)
const sts = fx.map((r) => r.st);
const spread = Math.max(...sts) - Math.min(...sts);
const peaks = fx.map((r) => r.peak);
console.log(`effects loudness spread: ${spread.toFixed(1)} dB (max 8); peaks ${Math.min(...peaks).toFixed(1)} .. ${Math.max(...peaks).toFixed(1)} dBFS`);
if (spread > 8) bad(`effects loudness spread ${spread.toFixed(1)} dB > 8 dB`);

for (const name of ['music', 'rain']) {
  const r = await page.evaluate((n) => window.measure(n), name);
  console.log(`${name.padEnd(12)} ${f(r.peak)}  ${f(r.rms)}  ${f(r.st)}     ${r.dur.toFixed(2)} s`);
  if (r.peak < -40) bad(`${name} is silent`);
  if (r.peak > 0) bad(`${name} clips`);
  const avgFx = sts.reduce((a, b) => a + b, 0) / sts.length;
  if (name === 'music' && r.rms > avgFx - 10) bad(`music too loud next to the effects (${r.rms.toFixed(1)} vs effects ${avgFx.toFixed(1)})`);
}
{
  const r = await page.evaluate(() => window.measure('music', { rain: true }, { seconds: 45 }));
  console.log(`${'music+rain'.padEnd(12)} ${f(r.peak)}  ${f(r.rms)}  ${f(r.st)}     ${r.dur.toFixed(2)} s`);
  if (r.peak > 0) bad('music with rain clips');
}
// Every part of the lofi bed is there (45 s reaches the first melody section).
for (const solo of ['keys', 'bass', 'drums', 'hats', 'lead', 'vinyl']) {
  const r = await page.evaluate(([o]) => window.measure('music', { solo: o }, { seconds: 45 }), [solo]);
  console.log(`  ${solo.padEnd(10)} ${f(r.peak)}  ${f(r.rms)}  ${f(r.st)}`);
  if (r.peak < -50) bad(`music stem ${solo} is silent`);
  if (r.peak > 0) bad(`music stem ${solo} clips`);
}
// A 20 minute session does not loop the same thing.
const plan = await page.evaluate(() => window.musicPlan(20, 7));
console.log(`music plan, 20 min: ${plan.tunes} tunes, ${plan.progressions} progressions, ${plan.keys} keys, ${plan.tempos} tempos, ${plan.leads} lead sounds, ${(plan.drumlessShare * 100).toFixed(0)}% of bars without drums`);
if (plan.tunes < 6) bad('fewer than 6 tunes in 20 minutes');
if (plan.progressions < 4) bad('fewer than 4 chord progressions in 20 minutes');
if (plan.keys < 3 || plan.tempos < 3) bad('music keys or tempos do not vary');
if (plan.drumlessShare < 0.1 || plan.drumlessShare > 0.5) bad(`drumless share ${(plan.drumlessShare * 100).toFixed(0)}% outside 10-50%`);

// Live latency: a real click unlocks, then every play() must start its first node at currentTime.
await page.click('#unlock');
await page.waitForFunction(() => window.audio.ctx && window.audio.ctx.state === 'running', null, { timeout: 5000 }).catch(() => bad('AudioContext did not start after a click'));
const live = await page.evaluate(() => {
  const out = [];
  for (const n of window.SOUND_NAMES) {
    window.__starts.length = 0;
    const t0 = performance.now();
    const ret = window.audio.play(n, { force: true });
    const ms = performance.now() - t0;
    const lag = Math.min(...window.__starts.map((s) => (s.when === 0 ? 0 : s.when - s.now)));
    out.push({ n, ms, lag, nodes: window.__starts.length, promise: ret instanceof Promise });
  }
  // Fifty dishes finishing in one frame make at most one pop; a second of frames at most 5.
  window.__starts.length = 0;
  window.audio.coinTimes = [];
  const before = window.audio.ctx.currentTime;
  window.audio.handle(Array.from({ length: 50 }, (_, i) => ({ type: 'dish', station: ['tea', 'bread', 'mooncake'][i % 3], coins: 5, count: 1 })));
  const burst = window.__starts.length;
  return { out, burst, before, latency: { base: window.audio.ctx.baseLatency, sampleRate: window.audio.ctx.sampleRate } };
});
let worst = 0;
for (const r of live.out) {
  worst = Math.max(worst, r.lag);
  if (r.nodes === 0) bad(`${r.n} started no sound on the live context`);
  if (r.promise) bad(`${r.n}: play() returned a promise`);
  if (r.lag > 0.002) bad(`${r.n} starts ${(r.lag * 1000).toFixed(1)} ms after play()`);
  if (r.ms > 15) bad(`${r.n}: play() took ${r.ms.toFixed(1)} ms of main thread`);
}
console.log(`live play(): worst start offset ${(worst * 1000).toFixed(2)} ms, slowest call ${Math.max(...live.out.map((r) => r.ms)).toFixed(2)} ms, context baseLatency ${((live.latency.base || 0) * 1000).toFixed(1)} ms`);
console.log(`50 dishes in one frame -> ${live.burst} source nodes (one coin pop)`);
if (live.burst > 8) bad('a burst of dishes played more than one pop');

// Music runs on its own clock once unlocked; settings persist.
const extra = await page.evaluate(async () => {
  window.__starts.length = 0;
  await new Promise((r) => setTimeout(r, 2500));
  const music = window.__starts.length;
  const oscs = window.__starts.filter((s) => s.type !== 'AudioBufferSourceNode').length;
  window.audio.setVolume(0.55); window.audio.setMuted(true);
  const saved = JSON.parse(localStorage.getItem('kettle-cats.audio'));
  window.__starts.length = 0; window.audio.play('coin', { force: true });
  const mutedNodes = window.__starts.length;
  window.audio.setMuted(false); window.audio.setVolume(0.8);
  return { music, oscs, saved, mutedNodes };
});
console.log(`music: ${extra.music} notes scheduled in 2.5 s (${extra.oscs} oscillators); settings saved: ${JSON.stringify(extra.saved)}; play() while muted started ${extra.mutedNodes} nodes`);
if (extra.music < 5) bad('music did not start after unlock');
if (extra.oscs > 0) bad('music started oscillators (it should only play pre-rendered buffers)');
if (extra.music / 2.5 > 40) bad(`music starts ${(extra.music / 2.5).toFixed(0)} sources a second (max 40)`);
if (!extra.saved || extra.saved.volume !== 0.55 || extra.saved.muted !== true) bad('audio settings not saved to localStorage');
if (extra.mutedNodes) bad('muted play() still made sound');

if (errors.length) bad(`page errors: ${errors.join('; ')}`);
await browser.close();
server.close();
console.log(fail ? `AUDIO CHECK FAIL (${fail})` : 'AUDIO CHECK PASS');
process.exit(fail ? 1 : 0);
