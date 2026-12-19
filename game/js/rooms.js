// Kettle Cats: the four rooms drawn in code (soft clay diorama). Static layers are painted once
// into offscreen canvases by scene.js; the sky, water, rain and lights are drawn live.
import { ROOMS, THEME } from './data.js';
import { rgb, mix, lighten, darken, rgba, rr, clay, clayEllipse, shadow, glow, pool, hash } from './paint.js';

export const W = 640, H = 360;
export const WALL_B = 250; // bottom of the back wall (top of the baseboard)
export const FLOOR_Y = 260; // where the floor starts

// ---------------- layout ----------------
// spots: station props (x centre, y floor contact, side the cat stands on: -1 left, 1 right)
// decor: [slot] = { x centre, y bottom, s size, z: 'back'|'floor'|'wall' }
// lounge: napping spots for cats without a station (y = floor contact)
// sky: rectangles where the sky shows through (indoor windows), or null when outdoors
const SPOTS = [
  { x: 168, y: 302, side: -1 },
  { x: 368, y: 294, side: -1 },
  { x: 494, y: 302, side: 1 },
];
const LOUNGE = [
  { x: 150, y: 352 }, { x: 330, y: 355 }, { x: 466, y: 352 }, { x: 240, y: 349 }, { x: 410, y: 349 },
];

export const LAYOUT = [
  { // Kitchen Nook
    spots: SPOTS,
    decor: [
      { x: 604, y: 358, s: 66, z: 'floor' }, // fern, front right
      { x: 160, y: 112, s: 40, z: 'wall' }, // clock on the shelf
      { x: 398, y: 160, s: 30, z: 'wall' }, // candle on the window sill
      { x: 538, y: 186, s: 54, z: 'wall' }, // painting
    ],
    lounge: LOUNGE.concat([{ x: 40, y: 352 }]),
    sky: [{ x: 252, y: 40, w: 136, h: 112 }],
    lamps: [{ x: 96, y: 58, r: 120 }],
  },
  { // Bakery Window
    spots: [{ x: 214, y: 302, side: -1 }, { x: 392, y: 296, side: -1 }, { x: 502, y: 302, side: 1 }],
    decor: [
      { x: 64, y: 294, s: 120, z: 'back' }, // couch with its lamp, back left
      { x: 72, y: 116, s: 48, z: 'wall' }, // books on the left shelf
      { x: 490, y: 176, s: 36, z: 'wall' }, // tulips on the sill
      { x: 572, y: 116, s: 36, z: 'wall' }, // bell on the right shelf
    ],
    lounge: LOUNGE.concat([{ x: 40, y: 352 }]),
    sky: [{ x: 160, y: 30, w: 320, h: 140 }],
    lamps: [{ x: 76, y: 52, r: 110 }, { x: 572, y: 52, r: 110 }],
  },
  { // Riverside Deck
    spots: SPOTS,
    decor: [
      { x: 431, y: 262, s: 70, z: 'back' }, // fishing rod against the rail
      { x: 40, y: 358, s: 56, z: 'floor' }, // picnic basket
      { x: 604, y: 358, s: 54, z: 'floor' }, // toadstool stool
      { x: 604, y: 262, s: 68, z: 'back' }, // sunflowers by the rail
    ],
    lounge: LOUNGE,
    sky: null,
    lamps: [],
  },
  { // Moon Garden
    spots: SPOTS,
    decor: [
      { x: 594, y: 130, s: 52, z: 'wall' }, // paper lantern hanging from the branch
      { x: 70, y: 96, s: 44, z: 'wall' }, // blossoms on the tree (drawn as a cluster)
      { x: 40, y: 356, s: 50, z: 'floor' }, // yarn basket
      { x: 600, y: 358, s: 58, z: 'floor' }, // teddy
    ],
    lounge: LOUNGE,
    sky: null,
    lamps: [],
  },
];

// ---------------- time of day ----------------
// p: 0..1 through the day. day -> dusk -> night -> dawn.
export function timeOfDay(time) {
  const L = THEME.dayLength;
  const p = ((time % L) + L) % L / L;
  const seg = [
    [0.0, 'day'], [0.44, 'day'], [0.54, 'dusk'], [0.62, 'night'], [0.9, 'night'], [0.96, 'dusk'], [1.0, 'day'],
  ];
  let a = seg[0], b = seg[1];
  for (let i = 0; i < seg.length - 1; i++) if (p >= seg[i][0] && p <= seg[i + 1][0]) { a = seg[i]; b = seg[i + 1]; break; }
  const t = b[0] > a[0] ? (p - a[0]) / (b[0] - a[0]) : 0;
  const s = (t * t * (3 - 2 * t));
  const val = (k) => (k === 'night' ? 1 : k === 'dusk' ? 0.45 : 0);
  const night = val(a[1]) + (val(b[1]) - val(a[1])) * s;
  const dusk = 1 - Math.abs(night - 0.45) / 0.55; // peaks at dusk
  const sky = THEME.sky;
  const col = (i) => {
    if (night <= 0.45) return mix(sky.day[i], sky.dusk[i], night / 0.45);
    return mix(sky.dusk[i], sky.night[i], (night - 0.45) / 0.55);
  };
  return { p, night, dusk: Math.max(0, dusk), top: col(0), bottom: col(1) };
}

// Rain: a few showers a day, seeded from time so every player sees the same weather.
export function rainAt(time) {
  const slot = Math.floor(time / 50);
  const k = hash(slot * 3.7 + 11);
  if (k > 0.24) return 0;
  const f = (time / 50) - slot;
  return Math.min(1, f * 5, (1 - f) * 5);
}

// ---------------- live sky (behind the room) ----------------
// o.div: a colour the sky will be multiplied by later (the evening tint over an outdoor room):
// the sky is drawn brighter by that much so it ends up right. o.moon false: leave the moon out
// (drawMoonFor draws it on top afterwards).
function divide(c, m) {
  const a = rgb(c), b = rgb(m);
  return '#' + a.map((v, i) => Math.min(255, Math.round(v * 255 / Math.max(1, b[i]))).toString(16).padStart(2, '0')).join('');
}
export function drawSky(ctx, room, tod, t, rain, garden, o = {}) {
  let top = tod.top, bot = tod.bottom, night = tod.night;
  if (garden) { // the moon garden is always a little bit evening
    night = Math.max(night, 0.62);
    top = mix(tod.top, '#5d5aa8', 0.55 - tod.night * 0.3);
    bot = mix(tod.bottom, '#d7a9d8', 0.5 - tod.night * 0.3);
  }
  if (rain > 0) { top = mix(top, '#8d97a8', rain * 0.45); bot = mix(bot, '#b8c0cc', rain * 0.45); }
  if (o.div) { top = divide(top, o.div); bot = divide(bot, o.div); }
  const g = ctx.createLinearGradient(0, 0, 0, 260);
  g.addColorStop(0, top);
  g.addColorStop(1, bot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 270);
  // stars
  if (night > 0.5) {
    const a = (night - 0.5) * 2 * (1 - rain);
    for (let i = 0; i < 46; i++) {
      const x = hash(i * 9.1) * W, y = hash(i * 4.3 + 2) * 190;
      const tw = 0.55 + 0.45 * Math.sin(t * (1 + hash(i) * 2) + i);
      ctx.fillStyle = `rgba(255,246,214,${a * tw * (0.5 + hash(i * 2.2) * 0.5)})`;
      const r = 0.6 + hash(i * 7.7) * 1.1;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  // sun or moon on an arc
  if (o.moon !== false) drawMoonFor(ctx, tod, t, rain, garden);
  if (!garden) {
    const sunA = Math.max(0, 1 - night * 1.6) * (1 - rain * 0.8);
    if (sunA > 0) {
      const sx = 120 + tod.p / 0.55 * 400, sy = 60 + Math.pow((tod.p / 0.55 - 0.5) * 2, 2) * 60 + tod.dusk * 40;
      glow(ctx, sx, sy, 70, '#fff2c2', 0.55 * sunA, 'source-over');
      ctx.fillStyle = rgba(mix('#fff6d8', '#ffb37a', tod.dusk), sunA);
      ctx.beginPath(); ctx.arc(sx, sy, 17, 0, Math.PI * 2); ctx.fill();
    }
  }
  // clouds drifting
  const ca = 0.75 - night * 0.45 + rain * 0.2;
  let cc = rain > 0 ? mix('#ffffff', '#9aa3b2', rain * 0.7) : mix('#ffffff', '#7d78b8', night * 0.8);
  if (o.div) cc = divide(cc, o.div);
  for (let i = 0; i < 6; i++) {
    const sp = 4 + hash(i * 3.3) * 6;
    const x = ((hash(i) * 900 + t * sp) % 900) - 130;
    const y = 30 + hash(i * 5.1) * 110;
    const s = 0.7 + hash(i * 2.9) * 0.7;
    cloud(ctx, x, y, s, cc, ca * (garden ? 0.6 : 1));
  }
}

export function drawMoonFor(ctx, tod, t, rain, garden) {
  if (garden) drawMoon(ctx, 478, 78, 38, 1 - rain * 0.7, t);
  else if (tod.night > 0.55) drawMoon(ctx, 470 - (tod.p - 0.62) * 400, 56, 16, (tod.night - 0.55) / 0.45 * (1 - rain * 0.7), t);
}

function drawMoon(ctx, x, y, r, a, t) {
  if (a <= 0) return;
  glow(ctx, x, y, r * 3.2, '#fff1c4', 0.38 * a, 'source-over');
  ctx.save();
  ctx.globalAlpha = a;
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#fffbe8');
  g.addColorStop(0.7, '#fbe9b0');
  g.addColorStop(1, '#efcf88');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(214,176,110,0.35)';
  for (const [dx, dy, rr2] of [[-0.3, 0.1, 0.18], [0.25, -0.3, 0.12], [0.3, 0.32, 0.15], [-0.05, -0.45, 0.08]]) {
    ctx.beginPath(); ctx.arc(x + dx * r, y + dy * r, rr2 * r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function cloud(ctx, x, y, s, color, a) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, 34 * s, 11 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(x - 14 * s, y - 6 * s, 15 * s, 12 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(x + 8 * s, y - 10 * s, 18 * s, 15 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(x + 4 * s, y - 14 * s, 10 * s, 6 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Water of the river (drawn live under the deck rail).
export const WATER = { y: 168, h: 72 };
export function drawWater(ctx, tod, t, rain) {
  const top = mix(mix('#7cc6dd', tod.bottom, 0.35), '#2b3a6a', tod.night * 0.7);
  const bot = mix('#3f93b8', '#1d2950', tod.night * 0.75);
  const g = ctx.createLinearGradient(0, WATER.y, 0, WATER.y + WATER.h);
  g.addColorStop(0, top);
  g.addColorStop(1, bot);
  ctx.fillStyle = g;
  ctx.fillRect(0, WATER.y, W, WATER.h);
  // shimmer dashes
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 34; i++) {
    const row = hash(i * 1.7);
    const y = WATER.y + 6 + row * (WATER.h - 10);
    const sp = 6 + row * 14;
    const len = 8 + hash(i * 3.1) * 22 * (0.5 + row);
    const x = ((hash(i * 7.3) * 760 + t * sp) % 760) - 60;
    const a = (0.18 + 0.25 * Math.sin(t * 1.6 + i * 2.1) ** 2) * (1 - rain * 0.4);
    ctx.strokeStyle = tod.night > 0.5 ? `rgba(255,236,170,${a * 0.9})` : `rgba(255,255,255,${a + 0.1})`;
    ctx.lineWidth = 1.2 + row * 1.4;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke();
  }
  // rain rings
  if (rain > 0) {
    for (let i = 0; i < 10; i++) {
      const ph = (t * 0.9 + hash(i * 5.5)) % 1;
      const x = hash(i * 2.3 + Math.floor(t * 0.9 + hash(i * 5.5))) * W;
      const y = WATER.y + 8 + hash(i * 8.1) * (WATER.h - 14);
      ctx.strokeStyle = `rgba(255,255,255,${(1 - ph) * 0.45 * rain})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(x, y, 2 + ph * 9, 1 + ph * 3, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawRain(ctx, t, rain, x0 = 0, y0 = 0, w = W, h = H, n = 70) {
  if (rain <= 0) return;
  ctx.save();
  ctx.strokeStyle = `rgba(236,243,255,${0.75 * rain})`;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const sp = 260 + hash(i * 1.3) * 120;
    const x = x0 + ((hash(i * 4.7) * (w + 40) + t * 30) % (w + 40)) - 20;
    const y = y0 + ((hash(i * 9.2) * (h + 40) + t * sp) % (h + 40)) - 20;
    ctx.moveTo(x, y); ctx.lineTo(x - 3.5, y + 14);
  }
  ctx.stroke();
  ctx.restore();
}

// ---------------- static room painting ----------------
// Paints room i into ctx with the sky (and river) left transparent. night: lamps lit.
export function paintRoom(ctx, i, night) {
  const theme = ROOMS[i].theme;
  if (i === 0) paintKitchen(ctx, theme, night);
  else if (i === 1) paintBakery(ctx, theme, night);
  else if (i === 2) paintRiver(ctx, theme, night);
  else paintGarden(ctx, theme, night);
}

function wallBase(ctx, theme) {
  const g = ctx.createLinearGradient(0, 0, 0, WALL_B);
  g.addColorStop(0, theme.wall[1]);
  g.addColorStop(0.35, theme.wall[0]);
  g.addColorStop(1, mix(theme.wall[0], theme.wall[1], 0.6));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, WALL_B + 2);
}

// soft ceiling shade and corner shading that make the box feel deep
function boxShade(ctx) {
  let g = ctx.createLinearGradient(0, 0, 0, 40);
  g.addColorStop(0, 'rgba(80,44,26,0.22)');
  g.addColorStop(1, 'rgba(80,44,26,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 40);
  for (const side of [0, 1]) {
    g = ctx.createLinearGradient(side ? W : 0, 0, side ? W - 60 : 60, 0);
    g.addColorStop(0, 'rgba(80,44,26,0.16)');
    g.addColorStop(1, 'rgba(80,44,26,0)');
    ctx.fillStyle = g;
    ctx.fillRect(side ? W - 60 : 0, 0, 60, H);
  }
}

function floorPlanks(ctx, theme, o = {}) {
  const y0 = FLOOR_Y;
  const g = ctx.createLinearGradient(0, y0, 0, H);
  g.addColorStop(0, lighten(theme.floor[0], 0.1));
  g.addColorStop(1, theme.floor[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, W, H - y0);
  // boards run toward the back: seams converge on a far vanishing point
  const vx = W / 2, vy = -520;
  const n = o.boards || 15;
  ctx.save();
  ctx.lineWidth = 1.3;
  for (let k = -n; k <= n; k++) {
    const xb = W / 2 + k * (W / n) * 1.05;
    const tAt = (y) => (y - vy) / (H - vy);
    const xt = vx + (xb - vx) * tAt(y0);
    ctx.strokeStyle = rgba(darken(theme.floor[1], 0.3), 0.32);
    ctx.beginPath(); ctx.moveTo(xt, y0); ctx.lineTo(xb, H); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,220,0.13)';
    ctx.beginPath(); ctx.moveTo(xt + 1.3, y0); ctx.lineTo(xb + 1.6, H); ctx.stroke();
    // butt joints, staggered
    const jy = y0 + 18 + hash(k * 3.1) * (H - y0 - 30);
    const tj = tAt(jy);
    const xa = vx + (xb - vx) * tj, xn = vx + (W / 2 + (k + 1) * (W / n) * 1.05 - vx) * tj;
    ctx.strokeStyle = rgba(darken(theme.floor[1], 0.3), 0.25);
    ctx.beginPath(); ctx.moveTo(xa, jy); ctx.lineTo(xn, jy); ctx.stroke();
  }
  ctx.restore();
  // grain
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = darken(theme.floor[1], 0.4);
  for (let i = 0; i < 140; i++) {
    const x = hash(i * 3.7) * W, y = y0 + hash(i * 1.9) * (H - y0);
    ctx.fillRect(x, y, 6 + hash(i) * 14, 0.8);
  }
  ctx.restore();
  // shade near the wall and at the front edge
  let s = ctx.createLinearGradient(0, y0, 0, y0 + 26);
  s.addColorStop(0, 'rgba(60,30,18,0.3)');
  s.addColorStop(1, 'rgba(60,30,18,0)');
  ctx.fillStyle = s;
  ctx.fillRect(0, y0, W, 26);
  s = ctx.createLinearGradient(0, H - 30, 0, H);
  s.addColorStop(0, 'rgba(60,30,18,0)');
  s.addColorStop(1, 'rgba(60,30,18,0.16)');
  ctx.fillStyle = s;
  ctx.fillRect(0, H - 30, W, 30);
}

function baseboard(ctx, theme) {
  clay(ctx, -4, WALL_B - 2, W + 8, 13, 3, lighten(theme.trim, 0.15), { outline: false });
  const g = ctx.createLinearGradient(0, WALL_B - 30, 0, WALL_B);
  g.addColorStop(0, 'rgba(80,40,24,0)');
  g.addColorStop(1, 'rgba(80,40,24,0.16)');
  ctx.fillStyle = g;
  ctx.fillRect(0, WALL_B - 30, W, 28);
}

// beadboard / wainscot panels below a chair rail
function wainscot(ctx, y, color, rail) {
  const g = ctx.createLinearGradient(0, y, 0, WALL_B);
  g.addColorStop(0, lighten(color, 0.1));
  g.addColorStop(1, darken(color, 0.06));
  ctx.fillStyle = g;
  ctx.fillRect(0, y, W, WALL_B - y);
  ctx.strokeStyle = rgba(darken(color, 0.35), 0.22);
  ctx.lineWidth = 1;
  for (let x = 6; x < W; x += 12) { ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x, WALL_B); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  for (let x = 7.2; x < W; x += 12) { ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x, WALL_B); ctx.stroke(); }
  clay(ctx, -4, y - 5, W + 8, 9, 3, rail, { outline: false });
}

// cut a window (transparent glass) with a clay frame, mullions and a sill
function windowFrame(ctx, x, y, w, h, frame, o = {}) {
  ctx.save();
  // deep reveal shadow around the opening
  ctx.shadowColor = 'rgba(70,36,20,0.28)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  rr(ctx, x - 9, y - 9, w + 18, h + 18, o.r ?? 10);
  ctx.fillStyle = frame;
  ctx.fill();
  ctx.restore();
  clay(ctx, x - 9, y - 9, w + 18, h + 18, o.r ?? 10, frame);
  // the glass hole
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  rr(ctx, x, y, w, h, 4);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
  if (o.inside) { ctx.save(); rr(ctx, x, y, w, h, 4); ctx.clip(); o.inside(); ctx.restore(); }
  // inner shade on the glass edge (semi transparent: shows over the live sky)
  ctx.save();
  rr(ctx, x, y, w, h, 4);
  ctx.clip();
  ctx.strokeStyle = 'rgba(70,40,30,0.22)';
  ctx.lineWidth = 6;
  rr(ctx, x, y, w, h, 4);
  ctx.stroke();
  // glass reflections
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.12, y + h); ctx.lineTo(x + w * 0.38, y); ctx.lineTo(x + w * 0.5, y); ctx.lineTo(x + w * 0.24, y + h);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.55, y + h); ctx.lineTo(x + w * 0.8, y); ctx.lineTo(x + w * 0.86, y); ctx.lineTo(x + w * 0.61, y + h);
  ctx.fill();
  ctx.restore();
  // mullions
  const cols = o.cols ?? 2, rows = o.rows ?? 2;
  for (let c = 1; c < cols; c++) clay(ctx, x + (w * c) / cols - 3, y, 6, h, 2, frame, { outlineA: 0.2 });
  for (let r = 1; r < rows; r++) clay(ctx, x, y + (h * r) / rows - 3, w, 6, 2, frame, { outlineA: 0.2 });
  // sill
  if (o.sill !== false) {
    ctx.save();
    ctx.shadowColor = 'rgba(70,36,20,0.3)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 4;
    clay(ctx, x - 18, y + h + 6, w + 36, 10, 4, lighten(frame, 0.1));
    ctx.restore();
    clay(ctx, x - 18, y + h + 6, w + 36, 10, 4, lighten(frame, 0.1));
  }
}

function curtain(ctx, x, y, w, h, color, side) {
  // a soft gathered curtain tied back at 60%
  const tie = y + h * 0.62;
  const inner = side < 0 ? x + w : x;
  const outer = side < 0 ? x : x + w;
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, darken(color, 0.12)); g.addColorStop(0.5, lighten(color, 0.15)); g.addColorStop(1, darken(color, 0.12));
  ctx.save();
  ctx.shadowColor = 'rgba(70,36,20,0.25)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(outer, y);
  ctx.lineTo(inner, y);
  ctx.quadraticCurveTo(inner - side * w * 0.1, tie - h * 0.25, outer + (inner - outer) * 0.35, tie);
  ctx.quadraticCurveTo(outer + (inner - outer) * 0.55, tie + h * 0.2, outer + (inner - outer) * 0.75, y + h);
  ctx.lineTo(outer, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // folds
  ctx.strokeStyle = rgba(darken(color, 0.3), 0.25);
  ctx.lineWidth = 1.2;
  for (let k = 1; k < 4; k++) {
    const fx = outer + (inner - outer) * k * 0.08;
    ctx.beginPath(); ctx.moveTo(fx, y + 2); ctx.quadraticCurveTo(fx + side * 2, tie - 10, fx + (inner - outer) * 0.05, tie); ctx.stroke();
  }
  // tie
  clayEllipse(ctx, outer + (inner - outer) * 0.36, tie, 5, 4, darken(color, 0.15));
}

function rod(ctx, x0, x1, y, color) {
  clay(ctx, x0, y - 2.5, x1 - x0, 5, 2.5, color, { outline: false });
  clayEllipse(ctx, x0, y, 5, 5, color);
  clayEllipse(ctx, x1, y, 5, 5, color);
}

function shelf(ctx, x, y, w, color) {
  ctx.save();
  ctx.shadowColor = 'rgba(70,36,20,0.3)'; ctx.shadowBlur = 7; ctx.shadowOffsetY = 5;
  clay(ctx, x, y, w, 9, 3, color);
  ctx.restore();
  clay(ctx, x, y, w, 9, 3, color);
  // brackets
  for (const bx of [x + 12, x + w - 18]) {
    ctx.fillStyle = darken(color, 0.15);
    ctx.beginPath(); ctx.moveTo(bx, y + 9); ctx.lineTo(bx + 6, y + 9); ctx.lineTo(bx + 6, y + 22); ctx.closePath(); ctx.fill();
  }
}

function jar(ctx, x, y, w, h, body, lid) {
  // y = bottom
  shadow(ctx, x, y, w * 0.6, 2.5, 0.25);
  clay(ctx, x - w / 2, y - h, w, h, w * 0.28, body, { outlineA: 0.25 });
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  rr(ctx, x - w / 2 + 3, y - h + 5, 3, h - 10, 1.5); ctx.fill();
  clay(ctx, x - w / 2 - 1.5, y - h - 5, w + 3, 6, 2.5, lid);
  clayEllipse(ctx, x, y - h - 6, 3, 2.2, darken(lid, 0.1));
}

function pendantLamp(ctx, x, y, color, night) {
  ctx.strokeStyle = 'rgba(70,44,30,0.6)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, y - 12); ctx.stroke();
  // shade: a soft dome
  ctx.fillStyle = darken(color, 0.12);
  ctx.beginPath();
  ctx.moveTo(x - 24, y + 4);
  ctx.bezierCurveTo(x - 22, y - 16, x + 22, y - 16, x + 24, y + 4);
  ctx.closePath();
  const g = ctx.createLinearGradient(x - 24, 0, x + 24, 0);
  g.addColorStop(0, lighten(color, 0.25)); g.addColorStop(0.45, color); g.addColorStop(1, darken(color, 0.25));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = rgba(darken(color, 0.4), 0.35);
  ctx.lineWidth = 1;
  ctx.stroke();
  clay(ctx, x - 25, y + 1, 50, 5, 2.5, darken(color, 0.08), { sheen: false });
  // bulb
  const b = ctx.createRadialGradient(x, y + 7, 0, x, y + 7, 9);
  b.addColorStop(0, night ? '#fffbe6' : '#fff6da'); b.addColorStop(1, night ? '#ffd58a' : '#f2d7a6');
  ctx.fillStyle = b;
  ctx.beginPath(); ctx.ellipse(x, y + 7, 7, 5, 0, 0, Math.PI); ctx.fill();
}

function hangingPot(ctx, x, y, color, kind) {
  ctx.strokeStyle = 'rgba(70,44,30,0.65)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(x, y + 3, 3, Math.PI, 0); ctx.stroke();
  if (kind === 0) { // saucepan hanging by its handle
    clay(ctx, x - 3, y + 3, 6, 26, 3, darken(color, 0.25), { outline: false });
    clayEllipse(ctx, x, y + 46, 19, 19, color);
    clayEllipse(ctx, x, y + 46, 12, 12, darken(color, 0.12), { outline: false });
    glow(ctx, x - 7, y + 39, 8, '#fff3d0', 0.5, 'source-over');
  } else if (kind === 1) { // ladle
    clay(ctx, x - 2, y + 3, 4, 34, 2, '#b98a58', { outline: false });
    clayEllipse(ctx, x, y + 42, 9, 7, '#c9cfd6');
  } else { // small pot with a lid knob, hung by a loop
    ctx.beginPath(); ctx.moveTo(x, y + 5); ctx.lineTo(x - 10, y + 22); ctx.moveTo(x, y + 5); ctx.lineTo(x + 10, y + 22); ctx.stroke();
    clay(ctx, x - 17, y + 22, 34, 24, 9, color);
    clay(ctx, x - 19, y + 20, 38, 6, 3, lighten(color, 0.1));
  }
}

function wallpaperDots(ctx, color, step, y1) {
  ctx.save();
  ctx.fillStyle = color;
  for (let y = 18; y < y1; y += step) {
    const off = (Math.round(y / step) % 2) * step / 2;
    for (let x = off; x < W + step; x += step) {
      // tiny four-petal flower
      for (let a = 0; a < 4; a++) {
        const ang = a * Math.PI / 2 + Math.PI / 4;
        ctx.beginPath(); ctx.arc(x + Math.cos(ang) * 2.2, y + Math.sin(ang) * 2.2, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  ctx.restore();
}

function paintKitchen(ctx, theme, night) {
  wallBase(ctx, theme);
  wallpaperDots(ctx, 'rgba(255,248,236,0.55)', 30, 176);
  wallpaperDots(ctx, 'rgba(232,150,110,0.0)', 30, 0);
  // little pink centres
  ctx.fillStyle = 'rgba(232,140,110,0.35)';
  for (let y = 18; y < 176; y += 30) {
    const off = (Math.round(y / 30) % 2) * 15;
    for (let x = off; x < W + 30; x += 30) { ctx.beginPath(); ctx.arc(x, y, 1.2, 0, Math.PI * 2); ctx.fill(); }
  }
  // tiled backsplash
  const ty = 182;
  ctx.fillStyle = '#fbf1e2';
  ctx.fillRect(0, ty, W, WALL_B - ty);
  for (let r = 0; r * 12 + ty < WALL_B; r++) {
    for (let c = -1; c * 18 < W + 18; c++) {
      const x = c * 18 + (r % 2) * 9, y = ty + r * 12;
      const tint = hash(r * 31 + c) < 0.07 ? '#f8dcc8' : '#fdf6ec';
      clay(ctx, x + 0.8, y + 0.8, 16.4, 10.4, 2.5, tint, { outlineA: 0.1, lw: 0.8, sheen: false });
    }
  }
  clay(ctx, -4, ty - 6, W + 8, 8, 3, lighten(theme.trim, 0.25), { outline: false });
  boxShade(ctx);
  // window with curtains
  windowFrame(ctx, 252, 40, 136, 112, '#fff4e4', { cols: 2, rows: 2 });
  rod(ctx, 214, 426, 28, theme.trim);
  curtain(ctx, 214, 30, 50, 132, '#ff9f6b', -1);
  curtain(ctx, 376, 30, 50, 132, '#ff9f6b', 1);
  // gingham check on the curtains
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.restore();
  // left shelf with jars
  shelf(ctx, 26, 112, 170, theme.trim);
  jar(ctx, 46, 112, 20, 26, '#f5e6c8', '#e07a5f');
  jar(ctx, 72, 112, 18, 34, '#e8f0e6', '#7fb069');
  jar(ctx, 98, 112, 22, 22, '#fbe4c8', '#d9a05b');
  jar(ctx, 122, 112, 14, 18, '#f7d6d6', '#e8789a');
  // a second, lower shelf with plates
  shelf(ctx, 40, 162, 110, theme.trim);
  for (let k = 0; k < 4; k++) {
    clayEllipse(ctx, 58 + k * 14, 150, 11, 11, k % 2 ? '#fdf3e4' : '#f8e2c6');
    clayEllipse(ctx, 58 + k * 14, 150, 6, 6, k % 2 ? '#f2c9a6' : '#9ec5d8', { outline: false });
  }
  // hanging rail with pots
  rod(ctx, 452, 612, 44, '#a0704c');
  hangingPot(ctx, 476, 44, '#d98a5a', 0);
  hangingPot(ctx, 510, 44, '#c9cfd6', 1);
  hangingPot(ctx, 548, 44, '#c86f4e', 2);
  hangingPot(ctx, 590, 44, '#e0a070', 0);
  // pendant lamp
  pendantLamp(ctx, 96, 58, '#7fb069', night);
  // sunlight pool from the window on the floor (day) / lamp pool (night)
  floorPlanks(ctx, theme);
  baseboard(ctx, theme);
  pool(ctx, 320, 300, 160, 40, night ? '#ffd08a' : '#fff2c8', night ? 0.35 : 0.45, 'soft-light');
  // rug
  rug(ctx, 320, 334, 150, 22, '#e88a6a', '#f6d2a8');
}

function rug(ctx, cx, cy, rx, ry, a, b) {
  ctx.save();
  ctx.shadowColor = 'rgba(70,36,20,0.18)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
  ctx.fillStyle = a;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = b; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx - 8, ry - 4, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = rgba(b, 0.6); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx - 18, ry - 8, 0, 0, Math.PI * 2); ctx.stroke();
  const g = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
  g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(80,30,20,0.12)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
}

function paintBakery(ctx, theme, night) {
  wallBase(ctx, theme);
  // stripes
  for (let x = 0; x < W; x += 24) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x, 0, 12, 190);
    ctx.fillStyle = 'rgba(200,110,130,0.08)';
    ctx.fillRect(x + 12, 0, 1.5, 190);
  }
  wainscot(ctx, 192, '#fbefe6', lighten(theme.trim, 0.25));
  boxShade(ctx);
  // the shop window: the lane outside (houses across the street), an awning over the glass
  const wx = 160, wy = 30, ww = 320, wh = 140;
  windowFrame(ctx, wx, wy, ww, wh, '#fff4ec', { cols: 3, rows: 1, r: 12, inside: () => {
    const houses = [['#f2c6a0', 60], ['#c9dcc0', 72], ['#f4d9e0', 58], ['#d6cbe9', 70], ['#f7e0b0', 64]];
    let hx = wx - 10;
    for (const [hc, hw] of houses) {
      const hy = wy + 74 + hash(hx) * 16;
      const c = mix(hc, '#8a90b8', night ? 0.45 : 0.1);
      clay(ctx, hx, hy, hw, wh, 3, c, { outlineA: 0.15 });
      ctx.fillStyle = darken(c, 0.3);
      ctx.beginPath(); ctx.moveTo(hx - 4, hy + 2); ctx.lineTo(hx + hw / 2, hy - 16); ctx.lineTo(hx + hw + 4, hy + 2); ctx.closePath(); ctx.fill();
      for (let k = 0; k < 2; k++) {
        const lit = night && hash(hx + k) > 0.3;
        clay(ctx, hx + 10 + k * (hw - 32), hy + 14, 12, 15, 2, lit ? '#ffd98a' : '#a9c9dc', { outlineA: 0.2 });
        if (lit) glow(ctx, hx + 16 + k * (hw - 32), hy + 21, 16, '#ffd98a', 0.5);
      }
      clay(ctx, hx + hw / 2 - 7, hy + 38, 14, 22, 3, darken(c, 0.2), { outlineA: 0.2 });
      hx += hw + 4;
    }
    clay(ctx, wx, wy + wh - 14, ww, 20, 0, night ? '#7d7690' : '#d6c6b6', { outline: false });
    clay(ctx, wx + 250, wy + 50, 4, 80, 2, '#4f4a5e', { outline: false });
    clayEllipse(ctx, wx + 252, wy + 48, 7, 6, night ? '#ffe7a8' : '#f2e8d0');
    if (night) glow(ctx, wx + 252, wy + 48, 34, '#ffd98a', 0.7);
    // awning (outside, over the glass)
    const n = 10, sw = ww / n;
    for (let k = 0; k < n; k++) {
      const x = wx + k * sw;
      const c = k % 2 ? '#fff4ec' : theme.accent;
      const g = ctx.createLinearGradient(0, wy, 0, wy + 26);
      g.addColorStop(0, darken(c, 0.12)); g.addColorStop(1, c);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x, wy); ctx.lineTo(x + sw, wy); ctx.lineTo(x + sw, wy + 18);
      ctx.arc(x + sw / 2, wy + 18, sw / 2, 0, Math.PI);
      ctx.closePath(); ctx.fill();
    }
    const sh = ctx.createLinearGradient(0, wy + 30, 0, wy + 44);
    sh.addColorStop(0, 'rgba(70,30,30,0.18)'); sh.addColorStop(1, 'rgba(70,30,30,0)');
    ctx.fillStyle = sh;
    ctx.fillRect(wx, wy + 30, ww, 14);
  } });
  // shelves
  shelf(ctx, 22, 116, 104, theme.trim);
  shelf(ctx, 514, 116, 104, theme.trim);
  jar(ctx, 104, 116, 16, 22, '#fbe4c8', '#e8789a');
  jar(ctx, 536, 116, 16, 26, '#f5e6c8', '#d9a05b');
  // bread baskets on the lower wall
  for (const bx of [40, 600]) {
    clay(ctx, bx - 22, 150, 44, 18, 7, '#d6a66a');
    for (let k = 0; k < 3; k++) clayEllipse(ctx, bx - 12 + k * 12, 149, 7, 6, '#e3a95e');
    ctx.strokeStyle = 'rgba(120,70,30,0.35)'; ctx.lineWidth = 1;
    for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.moveTo(bx - 20 + k * 10, 152); ctx.lineTo(bx - 16 + k * 10, 167); ctx.stroke(); }
  }
  pendantLamp(ctx, 76, 52, '#e8789a', night);
  pendantLamp(ctx, 572, 52, '#e8789a', night);
  floorPlanks(ctx, theme, { boards: 18 });
  // checker tiles near the front
  baseboard(ctx, theme);
  pool(ctx, 320, 296, 200, 44, night ? '#ffd08a' : '#fff2c8', night ? 0.3 : 0.5, 'soft-light');
  rug(ctx, 320, 336, 160, 20, '#e8789a', '#fde0e6');
}

function railPost(ctx, x, top, color) {
  clay(ctx, x - 6, top, 12, WALL_B + 8 - top, 3, color);
  clayEllipse(ctx, x, top, 8, 5, lighten(color, 0.1));
}

function paintRiver(ctx, theme, night) {
  // far bank: hills and round trees, painted over the sky (the sky stays transparent above)
  ctx.fillStyle = mix('#9cc7a8', '#4e6a8a', night ? 0.55 : 0);
  ctx.beginPath();
  ctx.moveTo(0, 150);
  ctx.bezierCurveTo(90, 108, 180, 120, 260, 138);
  ctx.bezierCurveTo(340, 118, 430, 96, 520, 126);
  ctx.bezierCurveTo(570, 138, 610, 128, 640, 132);
  ctx.lineTo(640, 172); ctx.lineTo(0, 172); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = rgba('#ffffff', 0.12);
  ctx.fill();
  // trees
  for (let i = 0; i < 14; i++) {
    const x = hash(i * 2.1) * 660 - 10, y = 150 + hash(i * 3.3) * 10;
    const r = 12 + hash(i * 5.7) * 12;
    clay(ctx, x - 2, y - 4, 4, 14, 2, '#7b5b3f', { outline: false, sheen: false });
    clayEllipse(ctx, x, y - r * 0.6, r * 0.8, r, mix(i % 3 ? '#7fb47c' : '#9ac46e', '#3d5a74', night ? 0.55 : 0));
  }
  // bank edge
  ctx.fillStyle = mix('#b7d68a', '#4c6a72', night ? 0.5 : 0);
  ctx.beginPath(); ctx.moveTo(0, 166);
  for (let x = 0; x <= W; x += 20) ctx.quadraticCurveTo(x + 10, 162 + hash(x) * 4, x + 20, 166);
  ctx.lineTo(W, 174); ctx.lineTo(0, 174); ctx.closePath(); ctx.fill();
  // cut the water band (drawn live)
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillRect(0, WATER.y + 4, W, WATER.h);
  ctx.restore();
  // deck rail
  const rc = theme.trim;
  const posts = [20, 130, 240, 350, 460, 570];
  for (const x of posts) railPost(ctx, x, 196, lighten(rc, 0.2));
  clay(ctx, -6, 194, W + 12, 9, 4, lighten(rc, 0.3));
  clay(ctx, -6, 222, W + 12, 6, 3, lighten(rc, 0.2));
  // balusters
  for (let x = 0; x < W; x += 22) {
    if (posts.some((p) => Math.abs(p - x) < 10)) continue;
    clay(ctx, x - 2, 203, 4, 46, 2, lighten(rc, 0.25), { outlineA: 0.2, sheen: false });
  }
  // the deck itself
  ctx.save();
  ctx.fillStyle = lighten(rc, 0.1);
  ctx.fillRect(0, WALL_B, W, 12);
  ctx.restore();
  floorPlanks(ctx, theme, { boards: 12 });
  clay(ctx, -4, WALL_B - 2, W + 8, 12, 3, lighten(rc, 0.15), { outline: false });
  // pergola beam with string lights
  clay(ctx, -6, -4, W + 12, 18, 4, lighten(rc, 0.15));
  for (const x of [80, 320, 560]) clay(ctx, x - 7, -4, 14, 26, 3, lighten(rc, 0.05));
  pool(ctx, 320, 300, 240, 50, night ? '#ffd08a' : '#fff6d8', night ? 0.32 : 0.35, 'soft-light');
}

function paintGarden(ctx, theme, night) {
  // far hills (night-ish lavender)
  const hill = (y, c) => {
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(0, y);
    ctx.bezierCurveTo(120, y - 40, 220, y - 10, 320, y - 26);
    ctx.bezierCurveTo(420, y - 44, 540, y - 6, 640, y - 30);
    ctx.lineTo(640, 270); ctx.lineTo(0, 270); ctx.closePath(); ctx.fill();
  };
  hill(170, night ? '#5c5a96' : '#8a86c4');
  hill(196, night ? '#4d6a7a' : '#7fa39a');
  // a little pagoda roof far away
  ctx.fillStyle = night ? '#4a4478' : '#6d64a8';
  const roof = (y, w) => { ctx.beginPath(); ctx.moveTo(500 - w, y); ctx.quadraticCurveTo(500 - w * 0.5, y - 4, 500, y - 12); ctx.quadraticCurveTo(500 + w * 0.5, y - 4, 500 + w, y); ctx.closePath(); ctx.fill(); };
  ctx.fillRect(488, 150, 24, 30); roof(152, 24); ctx.fillRect(492, 130, 16, 20); roof(134, 19); ctx.fillRect(498, 112, 4, 12);
  if (night) { glow(ctx, 500, 164, 14, '#ffd36b', 0.7); glow(ctx, 500, 142, 10, '#ffd36b', 0.6); }
  // hedge row with flowers
  for (let i = 0; i < 16; i++) {
    const x = i * 44 - 10 + hash(i) * 10;
    clayEllipse(ctx, x, 230, 32, 26, mix('#7fb07a', '#3e6a64', night ? 0.45 : 0.1));
  }
  for (let i = 0; i < 26; i++) {
    const x = hash(i * 3.9) * W, y = 214 + hash(i * 1.3) * 26;
    clayEllipse(ctx, x, y, 3.2, 3.2, ['#ffd6e7', '#fff3c2', '#e9b8ff'][i % 3], { outline: false });
  }
  // cherry tree on the left (branches; blossoms come from decor)
  ctx.save();
  ctx.lineCap = 'round';
  const bark = '#6b4a5a';
  ctx.strokeStyle = bark;
  ctx.lineWidth = 16;
  ctx.beginPath(); ctx.moveTo(14, 262); ctx.bezierCurveTo(20, 190, 6, 140, 40, 96); ctx.stroke();
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(36, 104); ctx.bezierCurveTo(70, 80, 110, 78, 150, 70); ctx.stroke();
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(32, 140); ctx.bezierCurveTo(60, 150, 80, 140, 104, 126); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(42, 96); ctx.bezierCurveTo(40, 60, 60, 40, 84, 28); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(10, 250); ctx.bezierCurveTo(16, 190, 2, 140, 34, 100); ctx.stroke();
  ctx.restore();
  for (const [x, y, r] of [[60, 86, 22], [108, 70, 20], [146, 66, 16], [84, 34, 18], [96, 128, 16], [30, 100, 18]]) {
    clayEllipse(ctx, x, y, r, r * 0.8, mix('#f7b8cf', '#b88ab8', night ? 0.35 : 0));
  }
  // a branch from the right for the lantern
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = bark; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(650, 52); ctx.bezierCurveTo(620, 60, 600, 62, 560, 70); ctx.stroke();
  ctx.restore();
  for (const [x, y, r] of [[630, 50, 14], [604, 62, 11], [574, 64, 10]]) clayEllipse(ctx, x, y, r * 1.3, r, mix('#86b47f', '#4a6e6a', night ? 0.4 : 0));
  // grass floor
  const g = ctx.createLinearGradient(0, WALL_B, 0, H);
  g.addColorStop(0, mix(theme.floor[0], '#4d6a6a', night ? 0.4 : 0));
  g.addColorStop(1, mix(theme.floor[1], '#3c5656', night ? 0.4 : 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, 248);
  for (let x = 0; x <= W; x += 32) ctx.quadraticCurveTo(x + 16, 242 + hash(x * 0.3) * 6, x + 32, 248);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  // tufts
  ctx.strokeStyle = rgba(lighten(theme.floor[0], 0.25), 0.55);
  ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = hash(i * 7.1) * W, y = 262 + hash(i * 2.7) * 96;
    ctx.beginPath();
    ctx.moveTo(x - 3, y); ctx.lineTo(x - 5, y - 6);
    ctx.moveTo(x, y); ctx.lineTo(x, y - 8);
    ctx.moveTo(x + 3, y); ctx.lineTo(x + 5, y - 6);
    ctx.stroke();
  }
  // stepping stones
  for (const [x, y, rx] of [[120, 336, 26], [250, 344, 22], [390, 340, 26], [520, 346, 22]]) {
    shadow(ctx, x, y + 4, rx + 4, 8, 0.25);
    clayEllipse(ctx, x, y, rx, rx * 0.32, '#cfc8dc');
  }
  // shade near the hedge
  const s = ctx.createLinearGradient(0, 248, 0, 280);
  s.addColorStop(0, 'rgba(40,30,60,0.28)'); s.addColorStop(1, 'rgba(40,30,60,0)');
  ctx.fillStyle = s; ctx.fillRect(0, 248, W, 32);
  pool(ctx, 320, 300, 240, 50, night ? '#ffe3a0' : '#fff6d8', 0.3, 'soft-light');
}

// lantern positions per room (drawn live so they can glow and sway)
export const LANTERNS = [
  [],
  [],
  [{ x: 20, y: 214, c: '#ff9f6b' }, { x: 240, y: 214, c: '#ffd36b' }, { x: 622, y: 214, c: '#ff9f6b' }],
  [],
];

// string lights per room (catenary between two points, bulbs on it)
export const STRINGS = [
  [],
  [],
  [{ x0: -10, y0: 12, x1: 320, y1: 12, sag: 26, n: 9 }, { x0: 320, y0: 12, x1: 650, y1: 12, sag: 26, n: 9 }],
  [{ x0: 150, y0: 66, x1: 560, y1: 70, sag: 40, n: 7, paper: true }],
];
