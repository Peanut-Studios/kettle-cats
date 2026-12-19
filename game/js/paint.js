// Kettle Cats: soft-clay drawing helpers shared by rooms.js, props.js and scene.js.
// Everything is drawn in logical 640x360 units; the caller sets the transform.

const cache = new Map();
export function rgb(hex) {
  let v = cache.get(hex);
  if (v) return v;
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  v = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  cache.set(hex, v);
  return v;
}
const toHex = (a) => '#' + a.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');

// mix two hex colours (t = 0 -> a, 1 -> b)
export function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  return toHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}
export const lighten = (c, t) => mix(c, '#fffaf0', t);
export const darken = (c, t) => mix(c, '#3a2218', t);
export function rgba(hex, a) { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; }

export function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A soft clay block: vertical gradient, a light rim on top, a darker base, a faint outline.
export function clay(ctx, x, y, w, h, r, color, o = {}) {
  const top = o.top ?? lighten(color, 0.22);
  const bot = o.bottom ?? darken(color, 0.16);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(Math.min(0.6, 8 / Math.max(h, 1)), color);
  g.addColorStop(1, bot);
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = g;
  ctx.fill();
  if (o.outline !== false) {
    ctx.lineWidth = o.lw ?? 1.2;
    ctx.strokeStyle = rgba(darken(color, 0.45), o.outlineA ?? 0.35);
    ctx.stroke();
  }
  if (o.sheen !== false && h > 6 && w > 8) {
    // glossy highlight along the top-left
    ctx.save();
    rr(ctx, x, y, w, h, r);
    ctx.clip();
    const s = ctx.createLinearGradient(x, y, x, y + Math.min(h, 14));
    s.addColorStop(0, 'rgba(255,255,255,0.45)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = s;
    rr(ctx, x + 2, y + 1.5, w - 4, Math.min(h * 0.5, 12), Math.max(1, r - 2));
    ctx.fill();
    // side shade on the right
    const sd = ctx.createLinearGradient(x + w * 0.7, 0, x + w, 0);
    sd.addColorStop(0, 'rgba(60,30,20,0)');
    sd.addColorStop(1, 'rgba(60,30,20,0.13)');
    ctx.fillStyle = sd;
    ctx.fillRect(x + w * 0.7, y, w * 0.3, h);
    ctx.restore();
  }
}

// A clay ellipse/blob (domes, pots, bowls).
export function clayEllipse(ctx, cx, cy, rx, ry, color, o = {}) {
  const g = ctx.createRadialGradient(cx - rx * 0.35, cy - ry * 0.45, Math.max(1, Math.min(rx, ry) * 0.1), cx, cy, Math.max(rx, ry) * 1.05);
  g.addColorStop(0, o.top ?? lighten(color, 0.35));
  g.addColorStop(0.55, color);
  g.addColorStop(1, o.bottom ?? darken(color, 0.22));
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  if (o.outline !== false) {
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = rgba(darken(color, 0.45), 0.3);
    ctx.stroke();
  }
}

// Soft contact shadow on the floor.
export function shadow(ctx, cx, cy, rx, ry, a = 0.28) {
  if (rx <= 0 || ry <= 0) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(70,38,24,${a})`);
  g.addColorStop(0.55, `rgba(70,38,24,${a * 0.55})`);
  g.addColorStop(1, 'rgba(70,38,24,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Soft round glow. Drawn from a cached gradient sprite per colour (cheap enough for dozens a
// frame); mode is the composite operation ('lighter' by default).
const glowCache = new Map();
function glowSprite(color) {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 128;
  const g2 = c.getContext('2d');
  const g = g2.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, rgba(color, 1));
  g.addColorStop(0.4, rgba(color, 0.45));
  g.addColorStop(1, rgba(color, 0));
  g2.fillStyle = g;
  g2.fillRect(0, 0, 128, 128);
  glowCache.set(color, c);
  return c;
}
export function glow(ctx, cx, cy, r, color, a = 0.5, mode = 'lighter') {
  if (r <= 0 || a <= 0) return;
  const prevA = ctx.globalAlpha, prevM = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = mode;
  ctx.globalAlpha = prevA * Math.min(1, a);
  ctx.drawImage(glowSprite(color), cx - r, cy - r, r * 2, r * 2);
  ctx.globalAlpha = prevA;
  ctx.globalCompositeOperation = prevM;
}

// An elliptical light pool (on a floor or wall).
export function pool(ctx, cx, cy, rx, ry, color, a = 0.35, mode = 'soft-light') {
  ctx.save();
  ctx.globalCompositeOperation = mode;
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, rgba(color, a));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Small deterministic hash noise (no Math.random so the rooms look the same every load).
export function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// A soft four-point sparkle.
export function sparkle(ctx, x, y, r, color, a = 1) {
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  const k = r * 0.28;
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(k, -k, r, 0);
  ctx.quadraticCurveTo(k, k, 0, r);
  ctx.quadraticCurveTo(-k, k, -r, 0);
  ctx.quadraticCurveTo(-k, -k, 0, -r);
  ctx.fill();
  ctx.restore();
}

// A heart path (centre x, y, size s).
export function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x - s * 0.9, y - s * 0.15, x - s * 0.45, y - s * 0.85, x, y - s * 0.35);
  ctx.bezierCurveTo(x + s * 0.45, y - s * 0.85, x + s * 0.9, y - s * 0.15, x, y + s * 0.35);
  ctx.closePath();
}

// A musical note (eighth note) drawn as clay.
export function note(ctx, x, y, s, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.16;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.32, s * 0.24, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(s * 0.27, -s * 0.05);
  ctx.lineTo(s * 0.27, -s * 0.95);
  ctx.quadraticCurveTo(s * 0.55, -s * 0.75, s * 0.62, -s * 0.45);
  ctx.stroke();
  ctx.restore();
}
