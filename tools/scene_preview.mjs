// Screenshots every room of the scene in several states (scene owner's check, not part of verify).
// Usage: node tools/scene_preview.mjs [outDir] [filter]   (default build/scene-preview)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { serve } from './serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || 'build/scene-preview';
const only = process.argv[3] || '';
fs.mkdirSync(out, { recursive: true });

const ALL = ['tea', 'bread', 'pancakes', 'croissant', 'pie', 'cupcake', 'fish', 'dumpling', 'noodles', 'dango', 'shortcake', 'mooncake'];
const DAY = 40, DUSK = 0.52 * 360, NIGHT = 0.75 * 360;
const SHOTS = [
  { name: 'kitchen-start', view: 0, time: DAY },
  { name: 'kitchen-day', view: 0, build: ['bread', 'pancakes'], adopt: 4, decor: ['plant', 'clock', 'candle', 'picture'], hats: [['ribbon', '*']], pet: ['*'], time: DAY },
  { name: 'kitchen-night', view: 0, build: ['bread', 'pancakes'], adopt: 4, decor: ['plant', 'clock', 'candle', 'picture'], hats: [['tophat', '*']], time: NIGHT },
  { name: 'kitchen-party-bird', view: 0, build: ['bread'], adopt: 2, party: true, bird: 0.45, time: DAY },
  { name: 'bakery-locked', view: 1, time: DAY },
  { name: 'bakery-day', view: 1, rooms: 2, build: ['bread', 'pancakes', 'croissant', 'pie', 'cupcake'], adopt: 7, decor: ['couch', 'books', 'tulip', 'bell'], hats: [['crown', '*']], time: DAY },
  { name: 'bakery-dusk', view: 1, rooms: 2, build: ['bread', 'pancakes', 'croissant', 'pie'], adopt: 6, decor: ['couch', 'books', 'tulip', 'bell'], time: DUSK },
  { name: 'river-day', view: 2, rooms: 3, build: ALL.slice(1, 9), adopt: 10, decor: ['fishing', 'basket', 'mushroom', 'sunflower'], hats: [['sunhat', '*']], time: DAY },
  { name: 'river-night', view: 2, rooms: 3, build: ALL.slice(1, 9), adopt: 11, decor: ['fishing', 'basket', 'mushroom', 'sunflower'], time: NIGHT, bird: 0.6, birdDir: -1 },
  { name: 'garden-day', view: 3, rooms: 4, build: ALL.slice(1), adopt: 15, decor: ['lantern', 'blossom', 'yarn', 'teddy'], hats: [['crown', '*']], time: DAY },
  { name: 'garden-festival', view: 3, rooms: 4, build: ALL.slice(1), adopt: 13, decor: ['lantern', 'blossom', 'yarn', 'teddy'], festival: true, time: NIGHT },
  { name: 'garden-locked', view: 3, rooms: 2, time: DAY },
  { name: 'kitchen-rain', view: 0, build: ['bread', 'pancakes'], adopt: 3, decor: ['plant', 'candle'], time: 75 },
  { name: 'river-rain', view: 2, rooms: 3, build: ALL.slice(1, 9), adopt: 9, decor: ['basket', 'mushroom'], time: 1025 },
];

const server = await serve('.', 0);
const port = server.address().port;
const browser = await chromium.launch();
const errors = [];
async function shot(s, scale) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: scale });
  page.on('pageerror', (e) => errors.push(s.name + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(s.name + ': ' + m.text()); });
  await page.goto(`http://127.0.0.1:${port}/tools/scene_preview.html`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 20000 });
  const info = await page.evaluate((o) => window.setup(o), s);
  const file = `${out}/${s.name}${scale > 1 ? '@2x' : ''}.png`;
  await page.screenshot({ path: file });
  await page.close();
  return { file, info };
}
for (const s of SHOTS) {
  if (only && !s.name.includes(only)) continue;
  const r = await shot(s, 1);
  console.log(r.file, JSON.stringify(r.info.cats.filter((c) => c.p).map((c) => c.id)));
}
if (!only) console.log((await shot(SHOTS[1], 2)).file);
if (!only || only === 'events') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push('events: ' + e.message));
  await page.goto(`http://127.0.0.1:${port}/tools/scene_preview.html`);
  await page.waitForFunction(() => window.ready === true);
  console.log('events: gift', JSON.stringify(await page.evaluate(() => window.events())));
  await page.screenshot({ path: `${out}/kitchen-events.png` });
  await page.close();
}
await browser.close();
server.close();
if (errors.length) { console.log('ERRORS:\n' + errors.join('\n')); process.exit(1); }
