// Kettle Cats sprites: loads the Fluent Emoji 3D PNGs, makes the cat coats (per-pixel
// HSL tints, no ctx.filter so it works in Safari), sleepy "loaf" cats for napping, UI
// portraits, and draws sprites mirrored by FACING. Browser only (uses the DOM).
import { COATS, FACING, mustFlip } from './data.js';

// Every PNG in game/assets/sprites (the playtest/smoke test can compare this list to the folder).
export const SPRITE_IDS = [
  'basket', 'bell', 'bird', 'blossom', 'books', 'bread', 'candle', 'cat', 'cat_black', 'clock',
  'coin', 'couch', 'croissant', 'crown', 'cupcake', 'dango', 'door', 'dumpling', 'face', 'face_grin',
  'face_kiss', 'face_love', 'fish', 'fishing', 'floppy', 'gear', 'gift', 'heart', 'house', 'lantern',
  'leaf', 'moon', 'mooncake', 'mushroom', 'mute', 'noodles', 'pancakes', 'paws', 'picture', 'pie',
  'plant', 'rain', 'ribbon', 'shortcake', 'sparkles', 'speaker', 'star', 'sun', 'sunflower', 'sunhat',
  'tea', 'teacup', 'teddy', 'tophat', 'tulip', 'yarn',
];

// Cat sprite geometry, in the 256 px source (both cats share it). Used for hats, eyes, loaves.
export const CAT_GEO = {
  size: 256,
  body: { x: 16, y: 24, w: 224, h: 216 }, // opaque bounds
  head: { x: 66, y: 60 }, // top of the head (where a hat sits), cat looking left
  eye: { x: 50, y: 93 },
  chest: { x: 92, y: 150 },
  feet: 240,
  loafCut: 184, // napping cats are cut here (legs tucked under)
};

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('sprite failed to load: ' + src));
    img.src = src;
  });
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// ---- colour helpers (per pixel) ----
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hue2rgb(p, q, t) {
  if (t < 0) t += 1; if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}
function hslToRgb(h, s, l) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3) * 255, hue2rgb(p, q, h) * 255, hue2rgb(p, q, h - 1 / 3) * 255];
}

// Lightness scale that keeps the shading: above 1 it lifts toward white but never clips flat.
function scaleLight(l, k) {
  if (k <= 1) return l * k;
  const lifted = l * k;
  // soft knee: compress everything above 0.78 into 0.78..0.97
  if (lifted <= 0.78) return lifted;
  const over = lifted - 0.78;
  return 0.78 + 0.19 * (1 - Math.exp(-over / 0.19));
}

export function tintCanvas(img, tint) {
  const w = img.width, h = img.height;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  if (!tint) return c;
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const dh = (tint.hue || 0) / 360;
  const ks = tint.sat ?? 1;
  const kl = tint.light ?? 1;
  const sepia = tint.sepia || 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    let [hh, ss, ll] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
    hh = (hh + dh + 1) % 1;
    ss = Math.min(1, ss * ks);
    ll = Math.min(1, scaleLight(ll, kl));
    let [r, g, b] = hslToRgb(hh, ss, ll);
    if (sepia) {
      const sr = r * 0.393 + g * 0.769 + b * 0.189;
      const sg = r * 0.349 + g * 0.686 + b * 0.168;
      const sb = r * 0.272 + g * 0.534 + b * 0.131;
      r += (sr - r) * sepia; g += (sg - g) * sepia; b += (sb - b) * sepia;
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
  }
  ctx.putImageData(data, 0, 0);
  return c;
}

// A napping cat: the standing cat cut above the legs (a loaf, paws tucked), tail lowered,
// eye closed. Same 256 px frame, looking the same way as its base sprite.
function makeLoaf(coat) {
  const S = CAT_GEO.size;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const cut = CAT_GEO.loafCut;
  // body without legs and tail tip
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, S, cut);
  ctx.clip();
  ctx.drawImage(coat, 0, 0);
  ctx.restore();
  // erase the tail that sticks up (x > 200 above y 150, x > 170 above y 80)
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.moveTo(150, 0); ctx.lineTo(S, 0); ctx.lineTo(S, 150);
  ctx.lineTo(222, 150); ctx.bezierCurveTo(214, 120, 205, 98, 178, 86);
  ctx.lineTo(160, 70); ctx.closePath();
  ctx.fill();
  // round the cut-off belly into a soft base
  const g = ctx.createLinearGradient(0, cut - 10, 0, cut);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, cut - 10, S, 10);
  ctx.restore();
  // sample the coat colours near the eye and the back
  const sample = (x, y) => {
    const d = ctx.getImageData(x, y, 1, 1).data;
    return `rgb(${d[0]},${d[1]},${d[2]})`;
  };
  const cheek = sample(68, 100);
  const back = sample(190, 128);
  const backDark = sample(212, 165);
  // a tail curled along the side of the loaf
  ctx.save();
  ctx.lineCap = 'round';
  const tg = ctx.createLinearGradient(140, 150, 240, 185);
  tg.addColorStop(0, back);
  tg.addColorStop(1, backDark);
  ctx.strokeStyle = tg;
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(220, 150);
  ctx.bezierCurveTo(250, 170, 220, 186, 170, 180);
  ctx.bezierCurveTo(150, 178, 132, 176, 120, 170);
  ctx.stroke();
  ctx.restore();
  // closed eye: cover the open eye, draw a sleepy curve
  ctx.save();
  ctx.fillStyle = cheek;
  ctx.beginPath();
  ctx.ellipse(CAT_GEO.eye.x, CAT_GEO.eye.y, 9, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,36,30,0.85)';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(CAT_GEO.eye.x, CAT_GEO.eye.y - 2, 8, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.restore();
  return c;
}

const portraitCache = {};

export async function loadSprites() {
  const base = new URL('../assets/sprites/', import.meta.url);
  const img = {};
  await Promise.all(SPRITE_IDS.map(async (id) => {
    img[id] = await loadImage(new URL(id + '.png', base).href);
  }));
  const coat = {};
  const loaf = {};
  for (const [cid, def] of Object.entries(COATS)) {
    coat[cid] = tintCanvas(img[def.base], def.tint);
    loaf[cid] = makeLoaf(coat[cid]);
  }
  const sprites = {
    img, coat, loaf, ids: SPRITE_IDS,
    // A data URL of the tinted cat for <img> in the UI (looks the way FACING[COATS[c].base] says).
    portrait(coatId) {
      if (!portraitCache[coatId]) {
        const c = coat[coatId] || coat.ginger;
        portraitCache[coatId] = c.toDataURL('image/png');
      }
      return portraitCache[coatId];
    },
    facingOf(spriteOrCoatId) { return facingOf(spriteOrCoatId); },
  };
  return sprites;
}

// The FACING of a sprite id, or of a coat id (its base sprite).
export function facingOf(id) {
  if (COATS[id]) return FACING[COATS[id].base];
  return FACING[id];
}

// Draw a sprite (image or canvas) into the box x, y, w, h (top-left and size), mirrored when
// it looks the wrong way for `want` ('left' or 'right'; leave out to draw it as it is).
export function drawSprite(ctx, img, spriteId, x, y, w, h, want) {
  if (!img) return;
  const flip = want ? mustFlip(facingOf(spriteId), want) : false;
  if (!flip) { ctx.drawImage(img, x, y, w, h); return; }
  ctx.save();
  ctx.translate(x + w, y);
  ctx.scale(-1, 1);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
}
