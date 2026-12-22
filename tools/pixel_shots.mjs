// Screenshots of the pixel view in a few states (not part of verify): build/pixel-shots/.
// node tools/pixel_shots.mjs [outdir] [rooms]
// With "rooms": every room by day, by night in the rain, with all decor and with none, with
// working cats, nappers and the bird (r<room>-*.png), plus the Decor sheet.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] || 'build/pixel-shots';
const ROOMS_ONLY = process.argv[3] === 'rooms';
fs.mkdirSync(OUT, { recursive: true });
const server = await serve('game');
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const errors = [];

async function open(w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${base}?manual&fresh&seed=4242`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  await page.click('[data-act="start"]');
  // a mid-game kitchen: the bot plays ~12 minutes, then we arrange a nice scene
  await page.evaluate(async () => {
    const m = await import('./js/bot.js');
    const bot = new m.Bot({ seed: 1 });
    const g = window.__pw.game;
    for (let t = 0; t < 720; t += 1) {
      window.__pw.advance(1);
      for (let k = 0; k < 6; k++) { const a = bot.decide(g); if (!a) break; m.applyAction(g, a); }
    }
    window.__pw.advance(0.1);
    window.__pw.view(0);
    const sc = window.__pw.scene(); if (sc.fresh) sc.fresh.clear(); // settled: no walk-ins from the door
    sc.actors = {};
  });
  return page;
}
const wait = (p, ms) => p.waitForTimeout(ms);
const setTime = (p, frac) => p.evaluate((f) => { const g = window.__pw.game; const L = 360; let want = Math.floor(g.time / L) * L + f * L; if (want <= g.time) want += L; window.__pw.advance(want - g.time + 4.4); }, frac); // +4.4 s: dishes mid-cook, not all just done

// a late tea house: every room open, every station built, every cat adopted
async function late(w = 1280, h = 720) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${base}?manual&fresh&seed=4242`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  await page.click('[data-act="start"]');
  await page.evaluate(async () => {
    const { STATIONS, DECOR, HATS } = await import('./js/data.js');
    const g = window.__pw.game;
    g.coins = 1e30; g.hearts = 1e7;
    for (let i = 1; i < 4; i++) g.unlockRoom(i);
    for (const s of STATIONS) g.build(s.id);
    while (g.adopt());
    const free = () => STATIONS.filter((s) => !g.catOn(s.id));
    for (const c of g.cats) { if (!c.station && free().length) g.assign(c.id, free()[0].id); }
    for (const d of DECOR) g.buyDecor(d.id);
    for (const hh of HATS) g.buyHat(hh.id);
    HATS.forEach((hh, i) => g.wearHat(hh.id, g.cats[i * 3 + 1].id));
    for (const s of STATIONS) g.upgrade(s.id, 10);
    g.bird.next = 999;
    window.__pw.advance(0.2);
    const sc = window.__pw.scene(); if (sc.fresh) sc.fresh.clear(); sc.actors = {};
  });
  return page;
}
const NIGHT_RAIN = () => { const g = window.__pw.game; const t = g.time; for (let i = 0; i < 4000; i++) { const tt = t + i; const p = (tt % 360) / 360; const slot = Math.floor(tt / 50); const x = Math.sin((slot * 3.7 + 11) * 127.1 + 311.7) * 43758.5453; const k = x - Math.floor(x); if (p > 0.66 && p < 0.86 && k <= 0.24 && (tt / 50 - slot) > 0.3 && (tt / 50 - slot) < 0.7) { window.__pw.advance(tt - g.time); return tt; } } return null; };
if (ROOMS_ONLY) {
  const p = await late();
  for (let r = 0; r < 4; r++) {
    await p.evaluate((r) => { window.__pw.view(r); const sc = window.__pw.scene(); sc.actors = {}; }, r);
    await setTime(p, 0.2);
    // one cat purring, a few nappers (cats without a station lounge)
    await p.evaluate((r) => { const g = window.__pw.game; const c = g.cats.find((q) => q.station && q.cd <= 0); if (c) g.pet(c.id); window.__pw.advance(0.05); const sc = window.__pw.scene(); sc.actors = {}; }, r);
    await wait(p, 700);
    await p.screenshot({ path: `${OUT}/r${r}-day.png` });
    await p.evaluate(() => { const g = window.__pw.game; g.bird.next = 0.01; window.__pw.advance(0.05); g.bird.active.ttl = 4.5; g.bird.active.y = 0.3; });
    await wait(p, 300);
    await p.screenshot({ path: `${OUT}/r${r}-bird.png` });
    await p.evaluate(() => { const g = window.__pw.game; g.bird.active = null; g.bird.next = 999; });
    await p.evaluate(NIGHT_RAIN);
    await wait(p, 700);
    await p.screenshot({ path: `${OUT}/r${r}-night.png` });
    await p.evaluate(() => { const g = window.__pw.game; window.__keep = g.decor.slice(); g.decor = []; window.__pw.scene().light = null; });
    await setTime(p, 0.3);
    await wait(p, 600);
    await p.screenshot({ path: `${OUT}/r${r}-bare.png` });
    await p.evaluate(() => { const g = window.__pw.game; g.decor = window.__keep; window.__pw.scene().light = null; });
  }
  await p.evaluate(() => { const g = window.__pw.game; g.decor = ['plant', 'clock', 'couch']; window.__pw.view(2); });
  await p.setViewportSize({ width: 2400, height: 1900 });
  await p.click('[data-tab="decor"]');
  await wait(p, 800);
  await p.locator('.sheet.on').screenshot({ path: `${OUT}/r-decor-sheet.png` });
  await p.setViewportSize({ width: 1280, height: 720 });
  console.log(errors.length ? `ERRORS: ${errors.join(' | ')}` : 'no errors');
  await browser.close();
  server.close();
  process.exit(0);
}

// the first minute: one cat, the kettle, two stations still to build
{
  const p0 = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  p0.on('pageerror', (e) => errors.push(String(e)));
  await p0.goto(`${base}?manual&fresh&seed=4242`);
  await p0.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  await p0.screenshot({ path: `${OUT}/0-title.png` });
  await p0.click('[data-act="start"]');
  await p0.evaluate(() => window.__pw.advance(40));
  await wait(p0, 400);
  await p0.screenshot({ path: `${OUT}/0-start.png` });
  await p0.close();
}
const page = await open(1280, 720);
await setTime(page, 0.2);
console.log(await page.evaluate(() => { const g = window.__pw.game; return JSON.stringify({ t: g.time, rooms: g.rooms, cats: g.cats.map((c) => [c.id, c.station]), lv: Object.fromEntries(Object.entries(g.stations).map(([k, v]) => [k, v.level])), decor: g.decor, hats: g.hats }); }));
await wait(page, 600);
await page.screenshot({ path: `${OUT}/1-kitchen.png` });
// pet one cat (hearts, purring)
await page.evaluate(() => { const g = window.__pw.game; const c = g.cats.find((q) => q.station && q.cd <= 0); if (c) g.pet(c.id); window.__pw.advance(0.05); });
await wait(page, 500);
await page.screenshot({ path: `${OUT}/1b-pet.png` });
// the bird
await page.evaluate(() => { const g = window.__pw.game; g.bird.next = 0.01; window.__pw.advance(0.05); g.bird.active.ttl = 4.5; g.bird.active.y = 0.3; });
await wait(page, 300);
await page.screenshot({ path: `${OUT}/1c-bird.png` });
// night with rain
await page.evaluate(() => { const g = window.__pw.game; g.bird.active = null; });
await page.evaluate(() => { const g = window.__pw.game; let t = g.time; for (let i = 0; i < 4000; i++) { const tt = t + i; const p = (tt % 360) / 360; const slot = Math.floor(tt / 50); const x = Math.sin((slot * 3.7 + 11) * 127.1 + 311.7) * 43758.5453; const k = x - Math.floor(x); if (p > 0.66 && p < 0.86 && k <= 0.24 && (tt / 50 - slot) > 0.3 && (tt / 50 - slot) < 0.7) { window.__pw.advance(tt - g.time); return tt; } } return null; });
await wait(page, 600);
await page.screenshot({ path: `${OUT}/2-night.png` });
// the sheet
await page.click('[data-tab="stations"]');
await wait(page, 500);
await page.screenshot({ path: `${OUT}/3-sheet.png` });
await page.click('[data-tab="cats"]');
await wait(page, 400);
await page.screenshot({ path: `${OUT}/3b-cats.png` });
await page.keyboard.press('Escape');
await setTime(page, 0.3);
// a station popover
const pt = await page.evaluate(() => { const r = window.__pw.scene().stationRect('bread', window.__pw.game); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; });
const box = await page.locator('#scene').boundingBox();
await page.mouse.click(box.x + pt.x, box.y + pt.y);
await wait(page, 400);
await page.screenshot({ path: `${OUT}/4-popover.png` });
await page.close();

const narrow = await open(900, 700);
await setTime(narrow, 0.25);
await wait(narrow, 500);
await narrow.screenshot({ path: `${OUT}/5-narrow.png` });
await narrow.close();
const phone = await open(390, 844);
await wait(phone, 3200);
await phone.screenshot({ path: `${OUT}/6-phone.png` });
await phone.close();

console.log(errors.length ? `ERRORS: ${errors.join(' | ')}` : 'no errors');
await browser.close();
server.close();
