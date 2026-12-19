// Kettle Cats: the station props (stove, oven, griddle, grill ...) drawn in code as soft clay.
// drawProp(ctx, id, x, y, o) with x = centre, y = floor contact. PROPS[id].top = how high the
// dish sits above the floor, PROPS[id].dx = dish offset from the centre.
import { lighten, darken, mix, rr, clay, clayEllipse, shadow, glow, rgba } from './paint.js';

export const PROPS = {
  tea: { w: 84, top: 60, dx: 0, dish: 46, heat: [0, -58, 22, '#ff8a3a'] },
  bread: { w: 84, top: 66, dx: 0, dish: 46, heat: [0, -34, 26, '#ffb055'] },
  pancakes: { w: 92, top: 56, dx: 0, dish: 48, heat: [0, -56, 26, '#ff8a3a'] },
  croissant: { w: 84, top: 70, dx: 0, dish: 46 },
  pie: { w: 90, top: 66, dx: 0, dish: 46 },
  cupcake: { w: 80, top: 66, dx: 0, dish: 44 },
  fish: { w: 84, top: 58, dx: 0, dish: 50, heat: [0, -56, 30, '#ff7a2a'] },
  dumpling: { w: 82, top: 74, dx: 0, dish: 44, heat: [0, -18, 20, '#ff7a2a'] },
  noodles: { w: 100, top: 54, dx: 18, dish: 44 },
  dango: { w: 92, top: 50, dx: 0, dish: 50, heat: [0, -48, 32, '#ff6a2a'] },
  shortcake: { w: 88, top: 46, dx: 0, dish: 46 },
  mooncake: { w: 86, top: 68, dx: 0, dish: 44, heat: [0, -28, 26, '#ffb055'] },
};

function knob(ctx, x, y, c = '#5b4636') { clayEllipse(ctx, x, y, 3.2, 3.2, c); }

function cabinet(ctx, x, y, w, h, body, o = {}) {
  clay(ctx, x - w / 2, y - h, w, h, 7, body);
  const doors = o.doors ?? 2;
  const dw = (w - 14 - (doors - 1) * 4) / doors;
  for (let k = 0; k < doors; k++) {
    const dx = x - w / 2 + 7 + k * (dw + 4);
    clay(ctx, dx, y - h + (o.inset ?? 10), dw, h - (o.inset ?? 10) - 7, 4, lighten(body, 0.06), { outlineA: 0.25 });
    knob(ctx, k % 2 ? dx + 6 : dx + dw - 6, y - h + (h + (o.inset ?? 10)) / 2 - 2, o.knob);
  }
  // little feet
  for (const fx of [x - w / 2 + 8, x + w / 2 - 8]) clay(ctx, fx - 4, y - 3, 8, 4, 2, darken(body, 0.3), { sheen: false, outline: false });
}

function countertop(ctx, x, y, w, color, h = 9) {
  clay(ctx, x - w / 2 - 4, y - h, w + 8, h, 4, color);
}

// o: { t time, work 0..1 (working glow), night 0..1 }
export function drawProp(ctx, id, x, y, o = {}) {
  const t = o.t || 0, work = o.work || 0;
  const P = PROPS[id];
  shadow(ctx, x, y + 1, P.w * 0.62, 8, 0.32);
  switch (id) {
    case 'tea': { // cream enamel stove
      cabinet(ctx, x, y, 80, 52, '#f3e2c6', { doors: 1, inset: 14, knob: '#c0583e' });
      // oven window
      clay(ctx, x - 22, y - 34, 44, 18, 6, '#5a4038', { sheen: false });
      if (work) glow(ctx, x, y - 25, 26, '#ff9a4a', 0.35 * work);
      // knobs row
      for (let k = 0; k < 3; k++) knob(ctx, x - 14 + k * 14, y - 45, '#c0583e');
      // top
      clay(ctx, x - 44, y - 60, 88, 9, 4, '#6b5a52');
      clayEllipse(ctx, x, y - 58, 20, 4, '#3c302c', { outline: false });
      if (work) glow(ctx, x, y - 58, 22, '#ff8a3a', 0.45 * work * (0.85 + 0.15 * Math.sin(t * 9)));
      break;
    }
    case 'bread': { // mint enamel oven with a round glowing window
      clay(ctx, x - 40, y - 60, 80, 60, 10, '#9fcfb8');
      clay(ctx, x - 30, y - 16, 60, 10, 4, darken('#9fcfb8', 0.08), { sheen: false });
      const g = ctx.createRadialGradient(x, y - 34, 2, x, y - 34, 16);
      g.addColorStop(0, work ? '#ffd27a' : '#6e5a4e'); g.addColorStop(1, work ? '#e0703a' : '#4c3c34');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y - 34, 15, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#e9f4ee'; ctx.stroke();
      if (work) glow(ctx, x, y - 34, 30, '#ffb055', 0.4 * work * (0.85 + 0.15 * Math.sin(t * 5)));
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.ellipse(x - 5, y - 40, 5, 3, -0.6, 0, Math.PI * 2); ctx.fill();
      knob(ctx, x - 30, y - 50, '#e9f4ee'); knob(ctx, x + 30, y - 50, '#e9f4ee');
      // wooden board on top
      clay(ctx, x - 44, y - 66, 88, 8, 4, '#c98b5a');
      break;
    }
    case 'pancakes': { // wooden counter with a griddle plate
      cabinet(ctx, x, y, 88, 46, '#d9a873', { doors: 2, knob: '#7a4b2a' });
      countertop(ctx, x, y - 46, 88, '#f1e6d6');
      clayEllipse(ctx, x, y - 56, 30, 5, '#3d3532');
      if (work) glow(ctx, x, y - 56, 30, '#ff8a3a', 0.25 * work);
      // butter crock
      clay(ctx, x + 30, y - 66, 12, 11, 4, '#f6efe2');
      clayEllipse(ctx, x + 36, y - 66, 6, 2.5, '#ffe58a', { outline: false });
      break;
    }
    case 'croissant': { // two tier wooden rack with baskets
      const c = '#b77a4c';
      clay(ctx, x - 40, y - 70, 6, 70, 3, c);
      clay(ctx, x + 34, y - 70, 6, 70, 3, c);
      clay(ctx, x - 44, y - 36, 88, 7, 3, lighten(c, 0.1));
      clay(ctx, x - 44, y - 72, 88, 8, 3, lighten(c, 0.1));
      // wicker basket on the lower shelf with buns
      clay(ctx, x - 30, y - 56, 60, 20, 8, '#d9a86a');
      ctx.strokeStyle = 'rgba(120,70,30,0.35)'; ctx.lineWidth = 1;
      for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.moveTo(x - 26 + k * 9, y - 54); ctx.lineTo(x - 22 + k * 9, y - 38); ctx.stroke(); }
      for (let k = 0; k < 3; k++) clayEllipse(ctx, x - 16 + k * 16, y - 57, 9, 6, '#e8a957');
      // a paper bag in the bottom
      clay(ctx, x - 26, y - 22, 18, 22, 3, '#e6cfa6');
      clay(ctx, x + 6, y - 18, 22, 18, 4, '#f6d7c8');
      break;
    }
    case 'pie': { // glass display counter, cake stand on top
      clay(ctx, x - 44, y - 30, 88, 30, 6, '#c98b6a');
      clay(ctx, x - 38, y - 24, 76, 18, 4, lighten('#c98b6a', 0.1), { outlineA: 0.2 });
      // glass case
      rr(ctx, x - 42, y - 60, 84, 30, 6);
      ctx.fillStyle = 'rgba(215,240,250,0.55)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2; ctx.stroke();
      // goodies inside
      for (let k = 0; k < 3; k++) {
        clayEllipse(ctx, x - 24 + k * 24, y - 38, 10, 5, ['#f2c48d', '#e88aa6', '#d9a05b'][k]);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.moveTo(x - 36, y - 32); ctx.lineTo(x - 26, y - 58); ctx.lineTo(x - 18, y - 58); ctx.lineTo(x - 28, y - 32); ctx.fill();
      clay(ctx, x - 46, y - 66, 92, 7, 3, '#f6ece0');
      break;
    }
    case 'cupcake': { // round pink pedestal table with a tiered stand
      clay(ctx, x - 7, y - 50, 14, 50, 4, '#f1b3c4');
      clayEllipse(ctx, x, y - 2, 24, 5, darken('#f1b3c4', 0.1));
      clayEllipse(ctx, x, y - 52, 40, 9, '#f7c7d4');
      // scalloped cloth edge
      for (let k = -4; k <= 4; k++) clayEllipse(ctx, x + k * 9, y - 46, 5, 4, '#fde6ec', { outline: false });
      clay(ctx, x - 2, y - 66, 4, 14, 2, '#f6efe2');
      clayEllipse(ctx, x, y - 60, 26, 4, '#fff8ee');
      clayEllipse(ctx, x, y - 66, 18, 3, '#fff8ee');
      break;
    }
    case 'fish': { // round charcoal grill on legs
      ctx.strokeStyle = '#3b3333'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - 20, y - 30); ctx.lineTo(x - 30, y); ctx.moveTo(x + 20, y - 30); ctx.lineTo(x + 30, y); ctx.moveTo(x, y - 30); ctx.lineTo(x, y - 2); ctx.stroke();
      clayEllipse(ctx, x - 30, y - 1, 5, 4, '#3b3333'); clayEllipse(ctx, x + 30, y - 1, 5, 4, '#3b3333');
      ctx.beginPath();
      ctx.moveTo(x - 40, y - 56);
      ctx.bezierCurveTo(x - 40, y - 22, x + 40, y - 22, x + 40, y - 56);
      ctx.closePath();
      const g = ctx.createLinearGradient(x - 40, 0, x + 40, 0);
      g.addColorStop(0, '#e46b50'); g.addColorStop(0.4, '#c9452f'); g.addColorStop(1, '#8e2c20');
      ctx.fillStyle = g; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath(); ctx.ellipse(x - 24, y - 46, 6, 9, 0.4, 0, Math.PI * 2); ctx.fill();
      clayEllipse(ctx, x, y - 56, 40, 6, '#4a3a36');
      if (work) {
        glow(ctx, x, y - 56, 34, '#ff7a2a', 0.5 * work * (0.8 + 0.2 * Math.sin(t * 7)));
        for (let k = 0; k < 5; k++) clayEllipse(ctx, x - 24 + k * 12, y - 56, 4, 2, '#ff9a4a', { outline: false });
      }
      ctx.strokeStyle = '#c7c0bc'; ctx.lineWidth = 1.2;
      for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(x + k * 10 - 3, y - 61); ctx.lineTo(x + k * 10 + 3, y - 52); ctx.stroke(); }
      break;
    }
    case 'dumpling': { // little stove with bamboo steamers
      clay(ctx, x - 38, y - 34, 76, 34, 7, '#a7b5c4');
      clay(ctx, x - 14, y - 26, 28, 16, 6, '#3d3532', { sheen: false });
      if (work) glow(ctx, x, y - 18, 22, '#ff7a2a', 0.5 * work * (0.8 + 0.2 * Math.sin(t * 8)));
      const bam = '#e0b878';
      clay(ctx, x - 34, y - 50, 68, 16, 6, bam);
      clay(ctx, x - 32, y - 64, 64, 15, 6, lighten(bam, 0.05));
      ctx.strokeStyle = 'rgba(140,90,40,0.4)'; ctx.lineWidth = 1;
      for (const yy of [y - 42, y - 56]) { ctx.beginPath(); ctx.moveTo(x - 32, yy); ctx.lineTo(x + 32, yy); ctx.stroke(); }
      clay(ctx, x - 30, y - 74, 60, 10, 6, lighten(bam, 0.12));
      break;
    }
    case 'noodles': { // food cart with a big pot
      const c = '#c88a5a';
      for (const wx of [x - 30, x + 30]) {
        clayEllipse(ctx, wx, y - 9, 10, 10, '#6b4a3a');
        clayEllipse(ctx, wx, y - 9, 4, 4, '#d9b07a', { outline: false });
      }
      clay(ctx, x - 48, y - 50, 96, 36, 6, c);
      // noren-like cloth
      for (let k = 0; k < 4; k++) clay(ctx, x - 44 + k * 22, y - 46, 20, 18, 3, k % 2 ? '#e8789a' : '#f6e2d0', { outlineA: 0.2 });
      clay(ctx, x - 52, y - 56, 104, 8, 4, lighten(c, 0.15));
      // the pot
      clay(ctx, x - 44, y - 88, 36, 34, 8, '#9aa6b2');
      clay(ctx, x - 47, y - 92, 42, 7, 3, lighten('#9aa6b2', 0.12));
      if (work) glow(ctx, x - 26, y - 94, 20, '#ffffff', 0.25 * work);
      break;
    }
    case 'dango': { // low charcoal brazier on legs
      const c = '#8a5a3a';
      for (const lx of [x - 38, x + 32]) clay(ctx, lx, y - 22, 6, 22, 2, darken(c, 0.15));
      clay(ctx, x - 46, y - 46, 92, 26, 6, c);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(x - 40, y - 40, 80, 2);
      clay(ctx, x - 40, y - 50, 80, 8, 3, '#3d3532');
      if (work) {
        glow(ctx, x, y - 48, 36, '#ff6a2a', 0.45 * work * (0.8 + 0.2 * Math.sin(t * 6)));
        for (let k = 0; k < 7; k++) clayEllipse(ctx, x - 33 + k * 11, y - 48, 4, 2, '#ff8a3a', { outline: false });
      }
      break;
    }
    case 'shortcake': { // low round table with a lace cloth
      clay(ctx, x - 5, y - 34, 10, 34, 3, '#a8785a');
      clayEllipse(ctx, x, y - 2, 18, 4, '#8a5a3a');
      clayEllipse(ctx, x, y - 38, 44, 10, '#fdf6ee');
      ctx.save();
      for (let k = -5; k <= 5; k++) clayEllipse(ctx, x + k * 8, y - 30 + Math.abs(k) * -0.6, 5, 5, '#fffaf4', { outline: false });
      ctx.restore();
      clayEllipse(ctx, x, y - 44, 28, 5, '#ffffff');
      clayEllipse(ctx, x, y - 45, 22, 3.5, '#f3e8ff', { outline: false });
      break;
    }
    case 'mooncake': { // round clay kiln with a glowing mouth
      const c = '#d8a26a';
      clay(ctx, x - 40, y - 22, 80, 22, 6, '#b8b0c8');
      ctx.beginPath();
      ctx.moveTo(x - 36, y - 20);
      ctx.bezierCurveTo(x - 40, y - 70, x + 40, y - 70, x + 36, y - 20);
      ctx.closePath();
      const g = ctx.createRadialGradient(x - 12, y - 56, 4, x, y - 36, 44);
      g.addColorStop(0, lighten(c, 0.35)); g.addColorStop(0.6, c); g.addColorStop(1, darken(c, 0.25));
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = rgba(darken(c, 0.4), 0.3); ctx.lineWidth = 1.2; ctx.stroke();
      // mouth
      ctx.beginPath(); ctx.moveTo(x - 14, y - 20); ctx.bezierCurveTo(x - 14, y - 44, x + 14, y - 44, x + 14, y - 20); ctx.closePath();
      ctx.fillStyle = work ? '#ff9a4a' : '#4c3c34'; ctx.fill();
      if (work) glow(ctx, x, y - 28, 30, '#ffb055', 0.55 * work * (0.85 + 0.15 * Math.sin(t * 5)));
      // gold band and a flat stone top
      ctx.strokeStyle = '#ffd36b'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(x, y - 48, 31, 4, 0, 0, Math.PI); ctx.stroke();
      clayEllipse(ctx, x, y - 64, 26, 6, '#cfc4dc');
      break;
    }
    default:
      clay(ctx, x - 40, y - 50, 80, 50, 8, '#d9a873');
  }
}

// A faint dashed ghost where a station can be built.
export function drawGhost(ctx, x, y, color, a = 1) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = rgba(color, 0.08);
  ctx.beginPath(); ctx.ellipse(x, y, 46, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = rgba(color, 0.4);
  ctx.stroke();
  rr(ctx, x - 36, y - 56, 72, 52, 10);
  ctx.fillStyle = rgba(color, 0.06);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.32);
  ctx.stroke();
  ctx.setLineDash([]);
  // a soft plus
  ctx.strokeStyle = rgba(color, 0.42);
  ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 9, y - 30); ctx.lineTo(x + 9, y - 30); ctx.moveTo(x, y - 39); ctx.lineTo(x, y - 21); ctx.stroke();
  ctx.restore();
}

export { mix };
