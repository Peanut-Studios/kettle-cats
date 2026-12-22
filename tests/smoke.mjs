// Browser smoke test: serves the game, lets the playtest bot play a whole tea house
// (up to the Moon Festival) by clicking the real page, fails on any script error,
// checks saving and the away card, and saves screenshots to build/screens/.
// Run: node tests/smoke.mjs [dir]   (dir defaults to game/; verify.sh passes build/web)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from '../tools/serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const dir = process.argv[2] || 'game';
const OUT = 'build/screens';
const SAVE_KEY = 'kettle-cats.save.v1';
const MAX_MS = (Number(process.env.SMOKE_MAX_S) || 360) * 1000; // wall-clock cap for the bot run
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (f.startsWith('fail-')) fs.rmSync(`${OUT}/${f}`);

const server = await serve(dir);
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
const failures = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };
const shot = (name, opts = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
const ev = (fn, arg) => page.evaluate(fn, arg);

// A fingerprint of everything a click can change: a click that changes nothing missed.
const sig = () => ev(() => {
  const g = window.__pw.game;
  return JSON.stringify([g.coins, g.hearts, g.rooms, g.decor.length, Object.entries(g.hats), g.stats.birds,
    g.cats.map((c) => [c.id, c.station, c.hat, c.pets]), Object.values(g.stations).map((s) => s.level)]);
});

// The room fills the screen; the dock's pips switch rooms and its buttons open the sheet.
async function viewRoom(room) {
  if ((await ev(() => window.__pw.state.view)) === room) return;
  await page.click(`[data-act="view"][data-room="${room}"]`, { timeout: 3000 });
}
async function openTab(tab) {
  if (await page.isVisible(`#sheet.on[data-tab="${tab}"]`)) return;
  await page.click(`.dock [data-tab="${tab}"]`, { timeout: 3000 });
}
// A player folds the sheet (and any station card) away before tapping something in the room.
async function clearRoom() {
  if (await page.isVisible('#sheet.on')) await page.click('#sheet [data-act="close-sheet"]', { timeout: 3000 });
  if (await page.isVisible('#pop.on')) await page.click('#pop [data-act="close-pop"]', { timeout: 3000 });
}
async function clickCanvas(p) {
  if (!p) return false;
  await clearRoom();
  const box = await page.locator('#scene').boundingBox();
  await page.mouse.click(box.x + p.x, box.y + p.y);
  return true;
}

// Performs one bot action through the page, the way a player would.
async function perform(a) {
  const roomOf = (id) => ev((s) => window.__pw.game.stationInfo(s).def.room, id);
  switch (a.type) {
    case 'pet': {
      const st = await ev((id) => window.__pw.game.cat(id).station, a.cat);
      if (st) await viewRoom(await roomOf(st));
      await clearRoom();
      return clickCanvas(await ev((id) => window.__pw.catPoint(id), a.cat));
    }
    case 'bird': {
      await clearRoom();
      const bp = await ev(() => window.__pw.birdPoint());
      if (process.env.SMOKE_DEBUG) console.log('  bird at', JSON.stringify(bp), await ev((q) => JSON.stringify([window.__pw.scene().hit(q.x, q.y, window.__pw.game), document.elementFromPoint(q.x, q.y)?.id, window.__pw.game.bird.active]), bp));
      return clickCanvas(bp);
    }
    case 'room': await page.click(`[data-act="room"][data-room="${a.room}"]`, { timeout: 3000 }); return true;
    case 'build': await viewRoom(await roomOf(a.station)); await openTab('stations'); await page.click(`[data-act="build"][data-station="${a.station}"]`, { timeout: 3000 }); return true;
    case 'upgrade':
      await viewRoom(await roomOf(a.station));
      await openTab('stations');
      await page.click(`[data-act="mult"][data-mult="${a.n}"]`, { timeout: 3000 });
      await page.click(`[data-act="upgrade"][data-station="${a.station}"]`, { timeout: 3000 });
      return true;
    case 'adopt': await openTab('cats'); await page.click('[data-act="adopt"]', { timeout: 3000 }); return true;
    case 'assign': await openTab('cats'); await page.selectOption(`select[data-assign="${a.cat}"]`, a.station || '', { timeout: 3000 }); return true;
    case 'decor': await openTab('decor'); await page.click(`[data-act="decor"][data-item="${a.item}"]`, { timeout: 3000 }); return true;
    case 'buyHat': await openTab('hats'); await page.click(`[data-act="buy-hat"][data-hat="${a.hat}"]`, { timeout: 3000 }); return true;
    case 'wear': await openTab('hats'); await page.selectOption(`select[data-wear="${a.hat}"]`, a.cat || '', { timeout: 3000 }); return true;
    default: return false;
  }
}

try {
  // ---------- title and the bot run ----------
  await page.goto(`${base}?manual&fresh&seed=4242`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  await page.waitForTimeout(600);
  await shot('1-title');
  check(await page.isVisible('#modal.on [data-act="start"]'), 'the title card offers to start');
  await page.click('[data-act="start"]');
  await ev(async () => { const m = await import('./js/bot.js'); window.__bot = new m.Bot({ seed: 1 }); });

  const t0 = Date.now();
  const done = {};
  const opened = {};
  const kinds = {};
  let acts = 0; let missed = 0; let loops = 0; let errs = 0;
  const roomShots = { 1: '3-bakery', 2: '4-river', 3: '5-garden' };
  let gt = 0;
  for (;;) {
    loops++;
    // Small steps early (the bot pets and reacts), bigger ones later so CI finishes in a few minutes.
    const s = await ev((sec) => { window.__pw.advance(sec); const g = window.__pw.game; return { t: g.time, rooms: g.rooms, festival: g.festival }; }, Math.min(60, Math.max(5, gt / 40)));
    gt = s.t;
    if (s.festival || Date.now() - t0 > MAX_MS || loops > 2000) break;
    for (let k = 0; k < 12; k++) {
      const a = await ev(() => (window.__pw.game.festival ? null : window.__bot.decide(window.__pw.game)));
      if (!a) break;
      const before = await sig();
      let ok = false;
      try { ok = await perform(a); } catch (e) { errs++; if (errs <= 2) await shot(`fail-${errs}`); if (errs <= 5) console.log(`  could not ${JSON.stringify(a)}: ${String(e).split('\n').slice(0, 6).join(' / ')}`); }
      acts++;
      if (ok && (await sig()) !== before) { kinds[a.type] = (kinds[a.type] || 0) + 1; continue; }
      missed++;
      if (process.env.SMOKE_DEBUG && missed < 6) console.log(`  missed ${JSON.stringify(a)} ok=${ok}`);
      break; // let time pass before asking again
    }
    if (!done.early && s.t >= 150) { done.early = true; await viewRoom(0); await openTab('stations'); await shot('2-early'); }
    for (const r of [1, 2, 3]) {
      if (s.rooms > r && opened[r] === undefined) opened[r] = s.t;
      if (opened[r] !== undefined && !done[r] && s.t >= opened[r] + 300) {
        done[r] = true;
        await viewRoom(r);
        await openTab('stations');
        await page.waitForTimeout(250);
        await shot(roomShots[r]);
      }
    }
  }
  const g = await ev(() => { const x = window.__pw.game; return { time: x.time, coins: x.coins, rooms: x.rooms, cats: x.cats.length, festival: x.festival, lifetime: x.lifetimeCoins, pets: x.stats.pets, birds: x.stats.birds }; });
  console.log(`smoke: ${loops} loops in ${((Date.now() - t0) / 1000).toFixed(0)} s, game time ${(g.time / 60).toFixed(1)} min, rooms ${g.rooms}, cats ${g.cats}, pets ${g.pets}, birds ${g.birds}, lifetime coins ${g.lifetime.toExponential(2)}`);
  console.log(`smoke: ${acts} bot actions, ${missed} missed, by kind ${JSON.stringify(kinds)}`);
  for (const r of [1, 2, 3]) if (!done[r] && g.rooms > r) { await viewRoom(r); await shot(roomShots[r]); }

  check(g.festival, 'the bot reaches the Moon Festival by clicking the real page');
  await page.waitForTimeout(500);
  check(await page.isVisible('#modal.on.festival'), 'the Moon Festival card shows');
  await shot('9-festival');
  check(acts > 0 && missed / acts < 0.15, `bot clicks land (${missed}/${acts} missed)`);
  for (const k of ['pet', 'upgrade', 'build', 'adopt', 'room', 'decor', 'buyHat']) check((kinds[k] || 0) > 0, `the bot did "${k}" through the page`);

  // ---------- a station's card from the room itself ----------
  await page.click('#modal.on [data-act="close"]');
  await viewRoom(0);
  await clearRoom();
  const sr = await ev(() => window.__pw.scene().stationRect('tea', window.__pw.game));
  const sbox = await page.locator('#scene').boundingBox();
  await page.mouse.click(sbox.x + sr.x + sr.w / 2, sbox.y + sr.y + sr.h * 0.75);
  await page.waitForTimeout(200);
  check(await page.isVisible('#pop.on [data-act="upgrade"][data-station="tea"]'), 'clicking the kettle in the room opens its card');
  await ev(() => { const g = window.__pw.game; g.coins += g.upgradeCost('tea', 1).cost; window.__pw.ui.setMult(1); });
  const lv0 = await ev(() => window.__pw.game.stations.tea.level);
  await page.click('#pop.on [data-act="upgrade"][data-station="tea"]');
  check((await ev(() => window.__pw.game.stations.tea.level)) > lv0, 'its Upgrade button works');
  await shot('6-popover');
  await page.keyboard.press('Escape');
  check(!(await page.isVisible('#pop.on')), 'Esc folds the card away');

  // ---------- the sheets ----------
  await viewRoom(3);
  for (const [tab, name] of [['cats', '7-cats-tab'], ['decor', '7-decor-tab'], ['hats', '8-hats-tab']]) {
    await openTab(tab);
    await page.waitForTimeout(200);
    await shot(name);
  }
  await page.keyboard.press('Escape');
  check(!(await page.isVisible('#sheet.on')), 'Esc folds the sheet away');
  const fits = await ev(() => document.documentElement.scrollHeight <= window.innerHeight + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(fits, 'the page fits 1280x720 without scrolling');
  const k = await ev(() => { const c = document.getElementById('scene'); return c.clientWidth / c.width; });
  check(k === 4, `the room fills 1280x720 at exactly 4x (got ${k}x)`);
  const text = await ev(() => document.title + document.body.innerText);
  check(!/slime/i.test(text), 'no template text left in the page');

  // ---------- saving: reload after 3 hours away ----------
  await ev(() => window.__pw.save());
  const before = await ev(() => { const x = window.__pw.game; return { coins: x.coins, levels: Object.values(x.stations).map((s) => s.level).join(','), cats: x.cats.length, rooms: x.rooms }; });
  await page.goto(`${base}assets/fonts/OFL-Quicksand.txt`); // leave the game (same origin) and turn the clock back 3 hours
  await ev(async (key) => {
    const shift = (txt) => { const r = JSON.parse(txt); r.savedAt -= 3 * 3600 * 1000; return JSON.stringify(r); };
    const ls = localStorage.getItem(key);
    if (ls) localStorage.setItem(key, shift(ls));
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('kettle-cats', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction('saves', 'readwrite');
        const st = tx.objectStore('saves');
        const get = st.get(key);
        get.onsuccess = () => { if (get.result) st.put(shift(get.result), key); };
        tx.oncomplete = () => { req.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, SAVE_KEY);
  await page.goto(`${base}?manual`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  check(await page.isVisible('#modal.on [data-act="new"]'), 'the title offers Continue and New tea house for a saved game');
  await page.click('[data-act="start"]');
  await page.waitForSelector('#modal.on.away', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  check(await page.isVisible('#modal.on.away'), 'the away card shows after 3 hours away');
  await shot('10-away');
  const after = await ev(() => { const x = window.__pw.game; return { coins: x.coins, levels: Object.values(x.stations).map((s) => s.level).join(','), cats: x.cats.length, rooms: x.rooms }; });
  check(after.levels === before.levels && after.cats === before.cats && after.rooms === before.rooms && after.coins > before.coins,
    `progress survives a reload and earns while away (coins ${before.coins.toExponential(2)} -> ${after.coins.toExponential(2)})`);

  // ---------- a narrow window ----------
  await page.click('#modal.on [data-act="close"]');
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(400);
  await shot('11-narrow', { fullPage: true });
  const nk = await ev(() => { const c = document.getElementById('scene'); return c.clientWidth / c.width; });
  check(Number.isInteger(nk) && nk >= 2, `a 900x700 window shows the room at a whole scale (${nk}x)`);
  await page.click('.dock [data-tab="cats"]');
  await page.waitForTimeout(350);
  check(await page.isVisible('#pane-cats [data-act="adopt"], #pane-cats .door'), 'the dock works on a narrow window');
  await shot('12-narrow-sheet');
} catch (e) {
  failures.push(String(e));
  console.log(`FAIL ${e}`);
}
check(errors.length === 0, `no script errors${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`);
await browser.close();
server.close();
if (failures.length) { console.log('SMOKE FAIL'); process.exit(1); }
console.log(`SMOKE PASS (screenshots in ${OUT}/)`);
