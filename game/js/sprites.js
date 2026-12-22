// Kettle Cats sprites: the pixel art made by tools/import_pixel_art.py (real LPC and friends,
// see CREDITS.md). Loads the atlas, the cat coats (palette swaps of the LPC cat) and the bird,
// draws them at whole pixels, and makes small pixel portraits for the UI. Browser only.
import { COATS, FACING, mustFlip } from './data.js';
import { ATLAS, COAT_BLOCK } from './atlas.js';

export { ATLAS };
export const CAT_FRAME = 32; // cats.png and bird.png frames
// Rows of a coat block in cats.png (the LPC sheet layout). Row 0 looks right, row 3 looks left.
export const CAT_ROW = { right: 0, up: 1, down: 2, left: 3, eat: 4 };
export const CAT_FEET = 27; // feet line inside a 32 px frame (bottom of the opaque box)

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('sprite failed to load: ' + src));
    img.src = src;
  });
}

const portraitCache = {};

export async function loadSprites() {
  const base = new URL('../assets/pixel/', import.meta.url);
  const [atlas, cats, bird] = await Promise.all(['atlas', 'cats', 'bird'].map((n) => loadImage(new URL(n + '.png', base).href)));
  return {
    atlas, cats, bird,
    // A pixel portrait of a coat for <img> in the UI: the cat standing, looking right, 3x.
    portrait(coatId, pose = 'stand') {
      const key = coatId + pose;
      if (!portraitCache[key]) {
        const c = document.createElement('canvas');
        const S = 3;
        c.width = 26 * S; c.height = 22 * S;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        const col = (COAT_BLOCK[coatId] ?? 0) * 128 + (pose === 'nap' ? 96 : 0);
        ctx.drawImage(cats, col + 3, 6, 26, 22, 0, 0, 26 * S, 22 * S);
        portraitCache[key] = c.toDataURL('image/png');
      }
      return portraitCache[key];
    },
  };
}

// The FACING of a sprite id, or of a coat id (its base sprite).
export function facingOf(id) {
  if (COATS[id]) return FACING[COATS[id].base];
  return FACING[id];
}

// Draws atlas sprite `id` with its top-left at whole pixel (x, y); mirrored when `flip`.
export function drawA(ctx, sp, id, x, y, flip = false) {
  const r = ATLAS[id];
  if (!r) return;
  x = Math.round(x); y = Math.round(y);
  if (!flip) { ctx.drawImage(sp.atlas, r[0], r[1], r[2], r[3], x, y, r[2], r[3]); return; }
  ctx.save();
  ctx.translate(x + r[2], y);
  ctx.scale(-1, 1);
  ctx.drawImage(sp.atlas, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]);
  ctx.restore();
}

// Draws atlas sprite `id` standing on (cx, bottom): centred on cx, its last row on `bottom`.
export function drawAt(ctx, sp, id, cx, bottom, flip = false) {
  const r = ATLAS[id];
  if (!r) return;
  drawA(ctx, sp, id, Math.round(cx - r[2] / 2), Math.round(bottom - r[3]), flip);
}

// Draws a cat frame with its feet on (cx, feet). `want` is the way it should look ('left' or
// 'right'): the LPC sheet has real frames for both, so it picks the row instead of mirroring
// (FACING.cat says row 0 looks right; mustFlip tells which row to use). frame 0..3 of the row.
export function drawCat(ctx, sp, coatId, want, frame, cx, feet, row = null) {
  const block = (COAT_BLOCK[coatId] ?? 0) * 128;
  const r = row ?? (mustFlip(FACING.cat, want) ? CAT_ROW.left : CAT_ROW.right);
  ctx.drawImage(sp.cats, block + frame * 32, r * 32, 32, 32, Math.round(cx - 16), Math.round(feet - CAT_FEET), 32, 32);
}

// The bird: row 0 flies left (FACING.bird), row 1 flies right.
export function drawBird(ctx, sp, want, frame, cx, cy) {
  const r = mustFlip(FACING.bird, want) ? 1 : 0;
  ctx.drawImage(sp.bird, frame * 32, r * 32, 32, 32, Math.round(cx - 16), Math.round(cy - 16), 32, 32);
}
