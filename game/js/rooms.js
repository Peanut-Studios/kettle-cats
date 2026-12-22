// Kettle Cats rooms: the four 320x180 pixel dioramas (layouts, station props, the static room
// painter), the time of day and the weather. Every piece is real pixel art from the atlas
// (tools/import_pixel_art.py, credits in CREDITS.md); only the sky, water shimmer, rain and
// light are drawn in code. scene.js caches each painted room in an offscreen canvas.
import { ROOMS, THEME } from './data.js';
import { ATLAS, drawA, drawAt } from './sprites.js';

export const W = 320, H = 180;
export const WALL_B = 96; // indoor rooms: where the back wall meets the floor
export const BACK = 128; // the default floor line of the station props
export const FRAME = '#1d1418'; // the dark warm frame around the room (and the page behind it)

const frameOf = (t, fps, n) => Math.floor(t * fps) % n;

// ---------------- station props ----------------
// w, h: the prop's box (left x, standing on its spot's `base`), dish: where its dish cooks and
// pops (dx, dy from the box top-left), light: its warm pool at night (dx, dy, r), badge: the
// upgrade arrow, plus: the build "+". paint(): the static prop (room layer, also its faint ghost
// before it is built); live(): what moves while it works (every frame).
// A dish shows on its prop while it cooks; one that is done in under a second stays (no flicker).
const cooking = (info, p) => info.working && (info.prog > p || info.dishTime < 1);

export const PROP = {
  // ---- Kitchen Nook ----
  stove: {
    w: 64, h: 128, dish: [28, 90], light: [48, 112, 30], badge: [42, 76], plus: [32, 96],
    paint(ctx, sp, s, b) { drawAt(ctx, sp, 'stove', s.x + 32, b); },
    live(ctx, sp, s, b) { drawAt(ctx, sp, 'teapot', s.x + 28, b - 29); },
  },
  counter: {
    w: 64, h: 64, dish: [16, 6], light: [16, 40, 20], badge: [4, 0], plus: [32, 34],
    paint(ctx, sp, s, b) {
      drawA(ctx, sp, 'ctr_stove_top', s.x, b - 64);
      drawA(ctx, sp, 'ctr_oven', s.x, b - 32);
      drawA(ctx, sp, 'ctr_sink_top', s.x + 32, b - 64);
      drawA(ctx, sp, 'ctr_front', s.x + 32, b - 32);
    },
    live(ctx, sp, s, b, info) { if (cooking(info, 0.15)) drawAt(ctx, sp, 'dish_pancakes', s.x + 16, b - 44); },
  },
  oven: {
    w: 64, h: 95, dish: [32, 50], light: [33, 82, 36], badge: [52, 18], plus: [33, 70],
    paint(ctx, sp, s, b) { drawAt(ctx, sp, 'oven', s.x + 32, b); },
    live(ctx, sp, s, b, info, t) { if (info.working) drawAt(ctx, sp, `ovenfire_${frameOf(t, 6, 2)}`, s.x + 33, b - 41); },
  },
  // ---- Bakery Window ----
  tier: { // the croissant rack: a two-tier market rack, croissants on both tiers
    w: 64, h: 56, dish: [32, 4], light: [32, 34, 30], badge: [56, -6], plus: [32, 30],
    paint(ctx, sp, s, b, built) {
      drawAt(ctx, sp, 'tier', s.x + 32, b);
      if (!built) return;
      for (const [dx, dy] of [[19, 23], [45, 24], [19, 50], [45, 51]]) drawAt(ctx, sp, 'dish_croissant', s.x + dx, b - 56 + dy);
    },
  },
  counter_shop: { // Cupcake Corner: the shop counter under the window, cupcakes on top
    w: 96, h: 46, dish: [30, 2], light: [48, 24, 36], badge: [90, -8], plus: [48, 24],
    paint(ctx, sp, s, b, built) {
      drawAt(ctx, sp, 'counter_dark', s.x + 48, b);
      if (!built) return;
      for (const dx of [18, 34, 50]) drawAt(ctx, sp, 'dish_cupcake', s.x + dx, b - 33);
    },
  },
  pietable: { // the Pie Shelf: a long table by the window where the pies cool
    w: 96, h: 31, dish: [48, -6], light: [48, 16, 34], badge: [90, -12], plus: [48, 14],
    paint(ctx, sp, s, b, built) {
      drawAt(ctx, sp, 'pietable', s.x + 48, b);
      if (!built) return;
      for (const dx of [16, 36, 58, 80]) drawAt(ctx, sp, 'dish_pie', s.x + dx, b - 20 - (dx % 3));
    },
  },
  // ---- Riverside Deck ----
  grill: { // the Fish Grill: a stone fire pit with an iron grill over the fire
    w: 40, h: 46, dish: [20, 6], light: [20, 30, 34], badge: [36, -2], plus: [20, 26],
    paint(ctx, sp, s, b) { drawAt(ctx, sp, 'firepit', s.x + 20, b); },
    live(ctx, sp, s, b, info, t) {
      if (info.working) drawAt(ctx, sp, `grill_${frameOf(t, 5, 2)}`, s.x + 20, b - 12);
      if (cooking(info, 0.1)) drawAt(ctx, sp, 'dish_fish', s.x + 20, b - 24);
    },
  },
  steamer: { // the Dumpling Steamer: a steaming pot on a brick fire ring
    w: 64, h: 44, dish: [32, 2], light: [32, 34, 30], badge: [56, -4], plus: [32, 24],
    paint(ctx, sp, s, b) { drawAt(ctx, sp, 'brickring_1', s.x + 32, b); drawAt(ctx, sp, 'stockpot_0', s.x + 32, b - 9); },
    live(ctx, sp, s, b, info, t) {
      if (!info.working) return;
      drawAt(ctx, sp, `brickring_${frameOf(t, 4, 2)}`, s.x + 32, b);
      drawAt(ctx, sp, `stockpot_${frameOf(t, 5, 3)}`, s.x + 32, b - 9);
      if (cooking(info, 0.2)) drawAt(ctx, sp, 'dish_dumpling', s.x + 56, b - 2);
    },
  },
  noodlepot: { // the Noodle Pot: a big pot on a brick fire
    w: 64, h: 62, dish: [32, 4], light: [32, 50, 34], badge: [58, -2], plus: [32, 36],
    paint(ctx, sp, s, b) { drawAt(ctx, sp, 'brickring_1', s.x + 32, b); drawAt(ctx, sp, 'pot_big', s.x + 32, b - 7); },
    live(ctx, sp, s, b, info, t) {
      if (!info.working) return;
      drawAt(ctx, sp, `brickring_${frameOf(t, 4, 2)}`, s.x + 32, b);
      drawAt(ctx, sp, 'pot_big', s.x + 32, b - 7);
      if (cooking(info, 0.2)) drawAt(ctx, sp, 'dish_noodles', s.x + 60, b - 1);
    },
  },
  // ---- Moon Garden ----
  dgrill: { // the Dango Grill: dango skewers over the fire pit
    w: 40, h: 46, dish: [20, 6], light: [20, 30, 26], badge: [36, -2], plus: [20, 26],
    paint(ctx, sp, s, b) { drawAt(ctx, sp, 'firepit', s.x + 20, b); },
    live(ctx, sp, s, b, info, t) {
      if (info.working) drawAt(ctx, sp, `grill_${frameOf(t, 5, 2)}`, s.x + 20, b - 12);
      if (cooking(info, 0.1)) { drawAt(ctx, sp, 'dish_dango', s.x + 14, b - 24); drawAt(ctx, sp, 'dish_dango', s.x + 27, b - 25); }
    },
  },
  gtable: { // the Shortcake Table: a round garden table, a shortcake and tea
    w: 64, h: 43, dish: [32, 0], light: [32, 22, 14], badge: [58, -6], plus: [32, 20],
    paint(ctx, sp, s, b, built) {
      drawAt(ctx, sp, 'round_table', s.x + 32, b);
      if (!built) return;
      drawAt(ctx, sp, 'dish_shortcake', s.x + 24, b - 26);
      drawAt(ctx, sp, 'dish_tea', s.x + 46, b - 28);
    },
  },
  moonoven: { // the Mooncake Oven: a stone oven with a hood, fire in its arch
    w: 66, h: 70, dish: [33, 2], light: [33, 56, 30], badge: [60, -4], plus: [33, 40],
    paint(ctx, sp, s, b, built) {
      drawAt(ctx, sp, 'stonestove', s.x + 33, b);
      if (!built) return;
      drawAt(ctx, sp, 'dish_mooncake', s.x + 9, b - 42);
      drawAt(ctx, sp, 'dish_mooncake', s.x + 57, b - 42);
    },
    live(ctx, sp, s, b, info, t) { if (info.working) drawAt(ctx, sp, `ovenfire_${frameOf(t, 6, 2)}`, s.x + 33, b - 1); },
  },
};

export function propOf(spot) { return PROP[spot.prop]; }

// ---------------- the four rooms ----------------
// spots: 3 stations (prop, x = left of the prop, base = its floor line, cat = the cat's centre,
// want = the way the cat looks: at its station). decor: [slot] = { x, y top-left, glow? }.
// lounge: nap spots (cat centre and feet line), kept clear of the dock (x 82-238, below y 163). lamps: warm light pools at night.
// sky: where the live sky shows (a window, or the open sky). nightBias: how night-leaning;
// night: the room's own full-night tint (default NIGHT in scene.js).

// Tiles an atlas tile over a rectangle.
function tile(ctx, sp, id, x0, y0, w, h) {
  const r = ATLAS[id];
  for (let y = y0; y < y0 + h; y += r[3]) {
    for (let x = x0; x < x0 + w; x += r[2]) {
      const cw = Math.min(r[2], x0 + w - x), ch = Math.min(r[3], y0 + h - y);
      ctx.drawImage(sp.atlas, r[0], r[1], cw, ch, x, y, cw, ch);
    }
  }
}
function shade(ctx, y, a = 0.24) { // the floor sits a little in shadow, so cats read on it
  ctx.fillStyle = `rgba(52, 26, 22, ${a})`;
  ctx.fillRect(0, y, W, H - y);
  ctx.fillStyle = 'rgba(30, 14, 12, 0.45)';
  ctx.fillRect(0, y, W, 2);
  ctx.fillStyle = 'rgba(30, 14, 12, 0.18)';
  ctx.fillRect(0, y + 2, W, 3);
}
function indoorShell(ctx, sp, wall, floor) {
  tile(ctx, sp, wall, 0, 0, W, 64);
  tile(ctx, sp, 'wainscot', 0, 64, W, 32);
  tile(ctx, sp, floor, 0, WALL_B, W, H - WALL_B);
  shade(ctx, WALL_B);
}

const KITCHEN = {
  spots: [
    { prop: 'stove', x: 56, cat: 40, want: 'right' }, // tea: kettle on the iron stove
    { prop: 'oven', x: 256, cat: 240, want: 'right' }, // bread: the brick oven
    { prop: 'counter', x: 152, cat: 136, want: 'right' }, // pancakes: the griddle under the window
  ],
  sky: { x: 152, y: 0, w: 64, h: 64 },
  beam: 152,
  motes: 152,
  decor: [
    { x: 290, y: 116 }, // Potted Fern, front right
    { x: 98, y: 14 }, // Mantel Clock, on the wall by the stove pipe
    { x: 186, y: 52, glow: [8, 8, 40] }, // Honey Candle, on the counter
    { x: 2, y: 18 }, // Meadow Painting, over the kettle corner
  ],
  lounge: [
    { x: 150, y: 160 }, { x: 182, y: 162 }, { x: 120, y: 163 }, { x: 206, y: 152 },
    { x: 84, y: 160 }, { x: 250, y: 172 }, { x: 70, y: 174 }, { x: 268, y: 160 },
  ],
  lamps: [{ x: 242, y: 54, r: 40 }],
  paint(ctx, sp) {
    indoorShell(ctx, sp, 'wall_kitchen', 'floor');
    ctx.clearRect(152, 0, 64, 64);
    drawA(ctx, sp, 'window', 152, 0);
    drawA(ctx, sp, 'rug', 122, 120);
    drawA(ctx, sp, 'herbs', 220, 0);
    drawA(ctx, sp, 'herbs2', 236, 0);
    drawA(ctx, sp, 'lantern', 226, 40);
    drawA(ctx, sp, 'logs_small', 6, 132); // firewood in the front corner, by the stove
  },
};

const BAKERY = {
  spots: [
    { prop: 'tier', x: 236, base: 166, cat: 220, want: 'right' }, // Croissant Rack: on the shop floor
    { prop: 'pietable', x: 222, cat: 210, want: 'right' }, // Pie Shelf: the long table by the window
    { prop: 'counter_shop', x: 92, base: 134, cat: 76, want: 'right' }, // Cupcake Corner: the counter
  ],
  sky: { x: 76, y: 0, w: 128, h: 96 },
  beam: 92,
  motes: 92,
  decor: [
    { x: 4, y: 138 }, // Reading Couch, front left (cats nap on it)
    { x: 6, y: 64 }, // Recipe Books: the bookcase on the back wall
    { x: 98, y: 56, under: true }, // Window Tulips: the planter on the window ledge, behind the counter
    { x: 168, y: 82 }, // Counter Bell, on the counter
  ],
  lounge: [
    { x: 30, y: 158 }, { x: 150, y: 162 }, { x: 122, y: 156 }, { x: 186, y: 156 },
    { x: 92, y: 162 }, { x: 254, y: 176 }, { x: 60, y: 176 }, { x: 300, y: 178 },
  ],
  lamps: [{ x: 296, y: 46, r: 34 }, { x: 185, y: 42, r: 16 }, { x: 50, y: 40, r: 28 }],
  paint(ctx, sp) {
    indoorShell(ctx, sp, 'wall_bakery', 'floor_bakery');
    // the lane through the shop window: the cafe across the way, a street lamp, our awning
    const sx = 76, sw = 128;
    ctx.clearRect(sx, 0, sw, 96);
    ctx.save();
    ctx.beginPath(); ctx.rect(sx, 0, sw, 96); ctx.clip();
    tile(ctx, sp, 'grass', sx, 62, sw, 34); // the green across the lane
    for (const [id, x, b] of [['hedge', -14, 80], ['tree_round', 30, 82], ['bush', 74, 80]]) drawAt(ctx, sp, id, sx + x + 32, b);
    drawA(ctx, sp, 'streetlamp', sx + 100, 34);
    ctx.fillStyle = '#7a6e6a'; // the lane
    ctx.fillRect(sx, 80, sw, 16);
    ctx.fillStyle = '#8c807a';
    for (let x = sx; x < sx + sw; x += 6) ctx.fillRect(x + ((x / 6) % 2) * 3, 84, 3, 1);
    ctx.restore();
    drawA(ctx, sp, 'shopwin', sx, 0);
    drawA(ctx, sp, 'valance', sx + 16, -2);
    drawA(ctx, sp, 'curtain_l', sx - 14, 0);
    drawA(ctx, sp, 'curtain_r', sx + sw - 13, 0);
    drawA(ctx, sp, 'rug', 116, 124);
    drawA(ctx, sp, 'hanging_plant', 24, 0);
    drawA(ctx, sp, 'lantern', 290, 36);
    drawA(ctx, sp, 'lantern', 44, 30);
  },
};

const RIVER = {
  outdoor: true,
  spots: [
    { prop: 'grill', x: 34, base: 134, cat: 18, want: 'right' }, // Fish Grill
    { prop: 'steamer', x: 108, base: 132, cat: 92, want: 'right' }, // Dumpling Steamer
    { prop: 'noodlepot', x: 196, base: 134, cat: 180, want: 'right' }, // Noodle Pot
  ],
  sky: { x: 0, y: 0, w: W, h: 48 },
  water: { y0: 50, y1: 98 },
  decor: [
    { x: 46, y: 50, under: true }, // Fishing Rod, propped in the moored boat (behind the grill)
    { x: 4, y: 144 }, // Picnic Basket
    { x: 288, y: 144 }, // Toadstool Stool
    { x: 260, y: 82 }, // Sunflowers, in a planter by the rail
  ],
  lounge: [
    { x: 100, y: 160 }, { x: 150, y: 160 }, { x: 60, y: 168 }, { x: 226, y: 160 },
    { x: 262, y: 152 }, { x: 30, y: 176 }, { x: 246, y: 174 }, { x: 290, y: 176 },
  ],
  lamps: [{ x: 110, y: 80, r: 30 }, { x: 206, y: 80, r: 30 }, { x: 302, y: 80, r: 26 }],
  paint(ctx, sp) {
    ctx.clearRect(0, 0, W, H);
    // the far bank: grass, hedges and trees against the sky
    tile(ctx, sp, 'grass', 0, 42, W, 10);
    for (const [id, x, b] of [['tree_slim', 8, 64], ['tree_slim', 128, 64], ['tree_slim', 270, 64], ['shrub_b', -14, 50], ['shrub_a', 30, 50], ['shrub_c', 92, 50], ['shrub_b', 150, 50], ['shrub_a', 206, 50], ['shrub_c', 236, 50], ['shrub_b', 290, 50]]) drawAt(ctx, sp, id, x + 32, b);
    // the river
    tile(ctx, sp, 'water', 0, 50, W, 48);
    ctx.fillStyle = 'rgba(20, 40, 60, 0.25)';
    ctx.fillRect(0, 50, W, 3);
    drawA(ctx, sp, 'boat', 10, 58);
    drawA(ctx, sp, 'lilies', 170, 62);
    drawA(ctx, sp, 'reeds', 270, 40);
    // the deck
    tile(ctx, sp, 'deck', 0, 98, W, H - 98);
    shade(ctx, 98, 0.16);
    for (let x = -10; x < W; x += 72) drawA(ctx, sp, 'fence', x, 82);
    for (const x of [104, 200, 296]) drawA(ctx, sp, 'lantern', x, 70);
  },
};

const GARDEN = {
  outdoor: true,
  nightBias: 0.42,
  moon: { x: 232, y: 24, r: 12 },
  fireflies: true,
  spots: [
    { prop: 'dgrill', x: 46, base: 138, cat: 30, want: 'right' }, // Dango Grill
    { prop: 'gtable', x: 136, base: 142, cat: 120, want: 'right' }, // Shortcake Table
    { prop: 'moonoven', x: 230, base: 132, cat: 214, want: 'right' }, // Mooncake Oven
  ],
  sky: { x: 0, y: 0, w: W, h: 72 },
  decor: [
    { x: 4, y: 86, glow: [14, 22, 34] }, // Paper Lantern, on a post
    { x: 70, y: -6 }, // Cherry Blossom, a tree over the wall
    { x: 44, y: 146 }, // Yarn Basket
    { x: 290, y: 140 }, // Old Teddy
  ],
  lounge: [
    { x: 162, y: 160 }, { x: 100, y: 160 }, { x: 70, y: 176 }, { x: 256, y: 166 },
    { x: 240, y: 156 }, { x: 34, y: 172 }, { x: 306, y: 178 }, { x: 186, y: 162 },
  ],
  lamps: [{ x: 47, y: 74, r: 16 }, { x: 143, y: 74, r: 16 }, { x: 239, y: 74, r: 16 }],
  night: '#34366f', // a deeper, bluer moonlit night than the rooms indoors
  paint(ctx, sp) {
    ctx.clearRect(0, 0, W, H);
    tile(ctx, sp, 'grass', 0, 70, W, H - 70);
    // hedges and blossom along the back, the low stone wall, paper lanterns on a rope
    for (const [id, x, b] of [['hedge', -20, 76], ['bush', 36, 74], ['hedge', 92, 76], ['bush', 150, 74], ['hedge', 196, 76], ['bush', 262, 74]]) drawAt(ctx, sp, id, x + 32, b);
    drawAt(ctx, sp, 'tree_round', 14, 84);
    drawAt(ctx, sp, 'blossom', 300, 88);
    for (let x = 0; x < W; x += 96) drawA(ctx, sp, 'stonewall', x, 74);
    for (let x = 0; x < W; x += 96) drawA(ctx, sp, 'rope', x + 12, 56);
    for (const x of [40, 136, 232]) drawA(ctx, sp, 'paper_lantern_s', x, 68);
    // a stepping-stone path and some flowers
    for (const [id, x, y] of [['stone_a', 150, 96], ['stone_b', 160, 116], ['stone_a', 150, 138], ['stone_b', 164, 158]]) drawA(ctx, sp, id, x, y);
    drawA(ctx, sp, 'pinkbush', 70, 94);
    drawA(ctx, sp, 'petals', 196, 102);
    drawA(ctx, sp, 'petals', 20, 150);
    drawA(ctx, sp, 'grass_fl', 100, 100);
    drawA(ctx, sp, 'grass_fl', 282, 150);
  },
};

export const LAYOUT = [KITCHEN, BAKERY, RIVER, GARDEN];
if (LAYOUT.length !== ROOMS.length) throw new Error('rooms.js: one layout per room');

// ---------------- time of day ----------------
// p: 0..1 through the day. day -> dusk -> night -> dawn.
export function timeOfDay(time, bias = 0) {
  const L = THEME.dayLength;
  const p = ((time % L) + L) % L / L;
  const seg = [[0.0, 0], [0.44, 0], [0.54, 0.45], [0.62, 1], [0.9, 1], [0.96, 0.45], [1.0, 0]];
  let a = seg[0], b = seg[1];
  for (let i = 0; i < seg.length - 1; i++) if (p >= seg[i][0] && p <= seg[i + 1][0]) { a = seg[i]; b = seg[i + 1]; break; }
  const t = b[0] > a[0] ? (p - a[0]) / (b[0] - a[0]) : 0;
  const s = t * t * (3 - 2 * t);
  const night = bias + (1 - bias) * (a[1] + (b[1] - a[1]) * s);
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

// The sky in a few flat bands (pixel style), with stars and the moon at night.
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
// Everything that never moves: walls or the far bank, the floor, furniture and the station
// props (built or as a faint ghost). Drawn once into a 320x180 canvas; the sky is left clear.
// `under`: bought decor that stands behind a station prop (drawn here, between room and props).
export function paintRoom(ctx, sp, room, built, under = []) {
  const L = LAYOUT[room];
  ctx.clearRect(0, 0, W, H);
  L.paint(ctx, sp);
  for (const d of under) drawA(ctx, sp, d.sprite, d.x, d.y);
  L.spots.forEach((s, i) => paintProp(ctx, sp, s, built[i]));
}

export function paintProp(ctx, sp, s, built) {
  ctx.save();
  if (!built) ctx.globalAlpha = 0.28;
  PROP[s.prop].paint(ctx, sp, s, s.base ?? BACK, built);
  ctx.restore();
}
