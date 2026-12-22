// Kettle Cats rooms: the 320x180 pixel diorama layouts, the time of day, the weather, and the
// static room layer (built once per room from the atlas into an offscreen canvas by scene.js).
// Phase 1: the Kitchen Nook has its own layout; the other rooms reuse it with their wallpaper.
import { ROOMS, THEME } from './data.js';
import { ATLAS, drawA, drawAt } from './sprites.js';

export const W = 320, H = 180;
export const WALL_B = 96; // where the back wall meets the floor
export const BACK = 128; // the floor line of furniture standing against the back wall
export const FRAME = '#1d1418'; // the dark warm frame around the room (and the page behind it)

// A station prop: what to draw, its box (x left, top, w, h, bottom on the floor), where its
// dish cooks (dx, dy from the box top-left), its light (lx, ly, lr) at night, where its upgrade
// badge and its build "+" sit.
// The cat stands beside it at catX, looking toward it.
const PROP = {
  stove: { w: 64, h: 128, dish: [28, 90], light: [48, 112, 30], badge: [42, 76], plus: [32, 96] },
  counter: { w: 64, h: 64, dish: [16, 6], light: [16, 40, 20], badge: [4, 0], plus: [32, 34] },
  oven: { w: 64, h: 95, dish: [32, 50], light: [33, 82, 36], badge: [52, 18], plus: [33, 70] },
};

// spots: 3 stations (prop, x = left of the prop, cat = cat centre, want = the way it looks)
// decor: [slot] = { x, y: top-left, z: 'wall' | 'floor' | 'counter' }
// lounge: nap spots (cat centre and feet line); wander: spots a lounging cat strolls to
const KITCHEN = {
  wall: 'wall_kitchen',
  spots: [
    { prop: 'stove', x: 56, cat: 40, want: 'right' }, // tea: kettle on the iron stove
    { prop: 'oven', x: 256, cat: 240, want: 'right' }, // bread: the brick oven
    { prop: 'counter', x: 152, cat: 136, want: 'right' }, // pancakes: the griddle under the window
  ],
  window: { x: 152, y: 0 },
  decor: [
    { id: 'plant', x: 290, y: 116, z: 'floor' }, // Potted Fern, front right
    { id: 'clock', x: 98, y: 14, z: 'wall' }, // Mantel Clock, on the wall by the stove pipe
    { id: 'candles', x: 186, y: 52, z: 'counter' }, // Honey Candle, on the counter
    { id: 'painting', x: 2, y: 18, z: 'wall' }, // Meadow Painting, over the kettle corner
  ],
  rug: { x: 122, y: 120 },
  props: [ // static furniture and things on the walls (drawn in the room layer)
    { id: 'herbs', x: 220, y: 0 },
    { id: 'herbs2', x: 236, y: 0 },
    { id: 'lantern', x: 226, y: 40 },
  ],
  lounge: [
    { x: 150, y: 160 }, { x: 182, y: 168 }, { x: 128, y: 172 }, { x: 206, y: 152 },
    { x: 84, y: 160 }, { x: 236, y: 172 }, { x: 52, y: 170 }, { x: 268, y: 160 },
  ],
  lamps: [{ x: 242, y: 54, r: 40 }],
};

const WALLS = ['wall_kitchen', 'wall_bakery', 'wall_river', 'wall_garden'];
export const LAYOUT = ROOMS.map((_, i) => ({ ...KITCHEN, wall: WALLS[i] }));

export function propOf(spot) { return PROP[spot.prop]; }

// ---------------- time of day ----------------
// p: 0..1 through the day. day -> dusk -> night -> dawn.
export function timeOfDay(time) {
  const L = THEME.dayLength;
  const p = ((time % L) + L) % L / L;
  const seg = [[0.0, 0], [0.44, 0], [0.54, 0.45], [0.62, 1], [0.9, 1], [0.96, 0.45], [1.0, 0]];
  let a = seg[0], b = seg[1];
  for (let i = 0; i < seg.length - 1; i++) if (p >= seg[i][0] && p <= seg[i + 1][0]) { a = seg[i]; b = seg[i + 1]; break; }
  const t = b[0] > a[0] ? (p - a[0]) / (b[0] - a[0]) : 0;
  const s = t * t * (3 - 2 * t);
  const night = a[1] + (b[1] - a[1]) * s;
  const dusk = Math.max(0, 1 - Math.abs(night - 0.45) / 0.55);
  return { p, night, dusk };
}

// Rain: a few showers a day, seeded from time so every player sees the same weather.
export function rainAt(time) {
  const slot = Math.floor(time / 50);
  const k = hash(slot * 3.7 + 11);
  if (k > 0.24) return 0;
  const f = (time / 50) - slot;
  return Math.min(1, f * 5, (1 - f) * 5);
}

export function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// ---------------- colours ----------------
export function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// The sky through the window, in a few flat bands (pixel style), with stars and the moon at night.
const SKY = {
  day: ['#8fc6e8', '#a9d6ee', '#c4e4f2', '#dceff5'],
  dusk: ['#5a5a9a', '#b8789a', '#eea38a', '#f8c890'],
  night: ['#1c1c3c', '#242650', '#2c3060', '#363a6c'],
};
export function skyBands(tod) {
  const n = tod.night;
  return SKY.day.map((c, i) => (n <= 0.45 ? mix(c, SKY.dusk[i], n / 0.45) : mix(SKY.dusk[i], SKY.night[i], (n - 0.45) / 0.55)));
}

// ---------------- the static room layer ----------------
// Everything that never moves: wall, window frame, floor, rug, wall props and station props
// (built or not). Drawn once into a 320x180 canvas; the window glass is left see-through.
export function paintRoom(ctx, sp, room, built) {
  const L = LAYOUT[room];
  ctx.clearRect(0, 0, W, H);
  // wall: wallpaper above, a dark wood wainscot below
  tile(ctx, sp, L.wall, 0, 0, W, 64);
  tile(ctx, sp, 'wainscot', 0, 64, W, 32);
  // floor
  tile(ctx, sp, 'floor', 0, WALL_B, W, H - WALL_B);
  ctx.fillStyle = 'rgba(52, 26, 22, 0.24)'; // the floor sits a little in shadow, so cats read on it
  ctx.fillRect(0, WALL_B, W, H - WALL_B);
  ctx.fillStyle = 'rgba(30, 14, 12, 0.45)';
  ctx.fillRect(0, WALL_B, W, 2);
  ctx.fillStyle = 'rgba(30, 14, 12, 0.18)';
  ctx.fillRect(0, WALL_B + 2, W, 3);
  // window (its glass is cleared so the live sky shows through)
  const win = ATLAS.window;
  ctx.clearRect(L.window.x, L.window.y, win[2], win[3]);
  drawA(ctx, sp, 'window', L.window.x, L.window.y);
  // rug
  drawA(ctx, sp, 'rug', L.rug.x, L.rug.y);
  // wall props
  for (const p of L.props) drawA(ctx, sp, p.id, p.x, p.y);
  // station props: built ones solid; unbuilt ones as a faint ghost (scene.js adds the "+")
  L.spots.forEach((s, i) => paintProp(ctx, sp, s, built[i]));
}

function tile(ctx, sp, id, x0, y0, w, h) {
  const r = ATLAS[id];
  for (let y = y0; y < y0 + h; y += r[3]) {
    for (let x = x0; x < x0 + w; x += r[2]) {
      const cw = Math.min(r[2], x0 + w - x), ch = Math.min(r[3], y0 + h - y);
      ctx.drawImage(sp.atlas, r[0], r[1], cw, ch, x, y, cw, ch);
    }
  }
}

export function paintProp(ctx, sp, s, built) {
  ctx.save();
  if (!built) ctx.globalAlpha = 0.28;
  if (s.prop === 'stove') {
    drawAt(ctx, sp, 'stove', s.x + 32, BACK);
  } else if (s.prop === 'oven') {
    drawAt(ctx, sp, 'oven', s.x + 32, BACK);
  } else if (s.prop === 'counter') {
    drawA(ctx, sp, 'ctr_stove_top', s.x, BACK - 64);
    drawA(ctx, sp, 'ctr_oven', s.x, BACK - 32);
    drawA(ctx, sp, 'ctr_sink_top', s.x + 32, BACK - 64);
    drawA(ctx, sp, 'ctr_front', s.x + 32, BACK - 32);
  }
  ctx.restore();
}
