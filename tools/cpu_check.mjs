// Idle CPU of the game in headless Chromium (not part of verify): a mid-game kitchen left alone
// for 10 s. Prints the page's main-thread time (CDP TaskDuration) and the CPU time of all
// Chromium processes (Linux /proc; includes software compositing and the Web Audio thread).
// node tools/cpu_check.mjs [mute] [room]   (room 0-3; rooms 1-3 are opened and built for the test)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const mute = process.argv[2] === 'mute';
const room = Number(process.argv[3] || 0);
const server = await serve('game');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${server.address().port}/?fresh&seed=4242`);
await page.waitForSelector('body[data-ready="1"]');
await page.click('[data-act="start"]');
await page.evaluate(async (room) => {
  const m = await import('./js/bot.js'); const bot = new m.Bot({ seed: 1 }); const g = window.__pw.game;
  for (let t = 0; t < 720; t++) { window.__pw.advance(1); for (let k = 0; k < 6; k++) { const a = bot.decide(g); if (!a) break; m.applyAction(g, a); } }
  if (room > 0) {
    const { STATIONS } = await import('./js/data.js');
    g.coins = 1e30; g.hearts = 1e7;
    for (let i = 1; i <= room; i++) g.unlockRoom(i);
    for (const s of STATIONS) if (s.room === room) g.build(s.id);
    while (g.adopt());
    for (const s of STATIONS) if (s.room === room && !g.catOn(s.id)) { const c = g.cats.find((q) => !q.station); if (c) g.assign(c.id, s.id); }
  }
}, room);
await page.evaluate((room) => window.__pw.view(room), room);
if (mute) await page.click('#muteBtn');
await page.waitForTimeout(8000); // let new cats walk in
await page.evaluate(() => { const sc = window.__pw.scene(); const d = sc.draw.bind(sc); window.__draws = 0; sc.draw = (g) => { window.__draws++; d(g); }; });

const procs = () => {
  let t = 0;
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      if (!/chrom|headless_shell/i.test(fs.readFileSync(`/proc/${d}/cmdline`, 'utf8'))) continue;
      const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8').split(') ')[1].split(' ');
      t += (Number(f[11]) + Number(f[12])) / 100;
    } catch { /* gone */ }
  }
  return t;
};
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const a = await metrics(); const p0 = procs(); const t0 = Date.now();
await page.waitForTimeout(10000);
const b = await metrics(); const p1 = procs(); const wall = (Date.now() - t0) / 1000;
const pct = (k) => (100 * (b[k] - a[k]) / wall).toFixed(1);
const draws = await page.evaluate(() => window.__draws);
console.log(`${mute ? 'muted' : 'sound on'}, ${wall.toFixed(1)} s idle, ${(draws / wall).toFixed(1)} room frames/s`);
console.log(`page main thread: ${pct('TaskDuration')}% of a core (script ${pct('ScriptDuration')}%, style ${pct('RecalcStyleDuration')}%, layout ${pct('LayoutDuration')}%)`);
if (p1 > 0) console.log(`all Chromium processes: ${(100 * (p1 - p0) / wall).toFixed(1)}% of a core`);
await browser.close();
server.close();
