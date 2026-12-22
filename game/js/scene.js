// Kettle Cats scene: the room on view as a 320x180 pixel diorama, drawn with smoothing off into
// a 320x180 canvas that CSS scales by a whole number (image-rendering: pixelated). The static
// room is cached per room (rooms.js); cats, dishes, the bird and small effects are drawn per
// frame; numbers float up as crisp HTML (fx.js). See docs/ARCHITECTURE.md ("Scene").
import { ROOMS, STATIONS, DECOR, RULES, CAT_BY_ID, fmt } from './data.js';
import { ATLAS, drawA, drawAt, drawCat, drawBird } from './sprites.js';
import { W, H, BACK, LAYOUT, propOf, paintRoom, timeOfDay, rainAt, skyBands, hash, mix } from './rooms.js';
import { Floaters } from './fx.js';

export { W, H };
const MAX_PARTICLES = 70;
const DAY = '#f3e6da'; // a soft warm grade over the room by day (lofi, never glaring)
const NIGHT = '#463e7c'; // ... and this at full night
const WALK = 34; // px per second
const STATIONS_OF = ROOMS.map((_, i) => STATIONS.filter((s) => s.room === i));
const FLOAT_TOP = 78; // floating numbers start below this line (never up in the window or sky)
const FLOAT_BOT = 132;

export class Scene {
  constructor(canvas, sprites, fxLayer) {
    this.canvas = canvas;
    canvas.width = W; canvas.height = H;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.sp = sprites;
    this.fx = new Floaters(fxLayer);
    this.view = 0;
    this.t = 0;
    this.k = 1; // CSS px per scene pixel (a whole number)
    this.particles = [];
    this.actors = {}; // cat id -> { x, y, want, walking, room, spot }
    this.stA = {}; // station id -> { pop, hop }
    this.layers = new Map(); // room -> { key, canvas }
    this.light = null; // { key, tint, glow }
    this.lastBird = null;
    this.spawnT = 0;
  }

  // ---------- size: the biggest whole-number scale that fits ----------
  // Largest whole scale that fits; on a phone (tall: under 2x across) the
  // room is drawn at 2x and the stage pans sideways instead.
  fit(availW, availH, tall = false) {
    let k = Math.max(1, Math.floor(Math.min(availW / W, availH / H)));
    if (tall && k < 2 && availH >= H * 2) k = 2;
    if (k !== this.k || !this.canvas.style.width) {
      this.k = k;
      this.canvas.style.width = `${W * k}px`;
      this.canvas.style.height = `${H * k}px`;
      this.fx.resize(W * k, H * k, k);
    }
    return k;
  }

  setView(i) {
    i = Math.max(0, Math.min(ROOMS.length - 1, i | 0));
    if (i !== this.view) { this.view = i; this.particles.length = 0; this.fx.clear(); this.actors = {}; }
  }

  toCss(x, y) { return { x: x * this.k, y: y * this.k }; }
  toLogical(x, y) { return { x: x / this.k, y: y / this.k }; }

  // ---------- where things are in the room on view ----------
  layout(game, room = this.view) {
    const L = LAYOUT[room];
    const out = { stations: [], cats: [], decor: [] };
    STATIONS_OF[room].forEach((def, i) => {
      const sp = L.spots[i];
      const P = propOf(sp);
      const built = game.stations[def.id].level > 0;
      const base = sp.base ?? BACK;
      out.stations.push({ def, sp, P, built, base, x: sp.x, y: base - P.h, w: P.w, h: P.h });
      const cat = game.cats.find((c) => c.station === def.id);
      if (cat && built) out.cats.push({ cat, x: sp.cat, y: base, want: sp.want, station: def.id, nap: cat.purr <= 0 && cat.cd > 0 });
    });
    // lounging cats: spread over the open rooms in order
    const open = Math.max(1, game.rooms);
    const nappers = game.cats.filter((c) => !c.station || !game.stations[c.station] || game.stations[c.station].level === 0);
    let n = 0;
    nappers.forEach((cat, j) => {
      if (j % open !== room) return;
      const idx = n++;
      const sp = L.lounge[idx % L.lounge.length];
      const off = Math.floor(idx / L.lounge.length) * 10;
      out.cats.push({ cat, x: sp.x + off, y: sp.y - off / 2, want: sp.x < W / 2 ? 'right' : 'left', lounge: idx, nap: true });
    });
    for (const d of DECOR) {
      if (d.room !== room || !game.decor.includes(d.id)) continue;
      out.decor.push({ def: d, ...L.decor[d.slot] });
    }
    return out;
  }

  // ---------- the cached static room ----------
  roomLayer(game, lay = this.layout(game)) {
    const built = STATIONS_OF[this.view].map((s) => game.stations[s.id].level > 0);
    const under = lay.decor.filter((d) => d.under).map((d) => ({ sprite: d.def.sprite, x: d.x, y: d.y }));
    const key = `${built.join()}|${under.map((d) => d.sprite).join()}`;
    let l = this.layers.get(this.view);
    if (!l || l.key !== key) {
      const c = l ? l.canvas : document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      paintRoom(ctx, this.sp, this.view, built, under);
      l = { key, canvas: c };
      this.layers.set(this.view, l);
    }
    return l.canvas;
  }

  // Night tint (multiplied over the room) and warm light (added), redrawn only when the time of
  // day moves a step, a station is built or the room changes.
  lights(game, tod, lay) {
    const L = LAYOUT[this.view];
    const step = Math.round(tod.night * 40);
    const key = `${this.view}|${step}|${lay.stations.map((s) => (s.built ? 1 : 0)).join('')}|${lay.decor.length}`;
    if (this.light && this.light.key === key) return this.light;
    const night = step / 40;
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    const tint = this.light ? this.light.tint : mk();
    const glow = this.light ? this.light.glow : mk();
    const tc = tint.getContext('2d');
    tc.globalCompositeOperation = 'source-over';
    tc.fillStyle = mix(DAY, L.night || NIGHT, night);
    tc.fillRect(0, 0, W, H);
    const v = tc.createRadialGradient(W / 2, H * 0.55, H * 0.45, W / 2, H * 0.55, W * 0.62); // a soft vignette
    v.addColorStop(0, 'rgba(60,40,70,0)');
    v.addColorStop(1, `rgba(60,40,70,${(0.28 + 0.2 * night).toFixed(2)})`);
    tc.fillStyle = v;
    tc.fillRect(0, 0, W, H);
    const gc = glow.getContext('2d');
    gc.clearRect(0, 0, W, H);
    const pools = [];
    for (const s of lay.stations) if (s.built) pools.push({ x: s.x + s.P.light[0], y: s.y + s.P.light[1], r: s.P.light[2] * 2.2, a: 1 });
    for (const l of L.lamps) pools.push({ x: l.x, y: l.y, r: l.r * 2.2, a: 1 });
    for (const d of lay.decor) if (d.glow) pools.push({ x: d.x + d.glow[0], y: d.y + d.glow[1], r: d.glow[2], a: 0.8 });
    const radial = (ctx, x, y, r, col, a) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, col.replace('A', a));
      g.addColorStop(1, col.replace('A', 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if (night > 0.02) {
      for (const p of pools) radial(tc, p.x, p.y, p.r, 'rgba(255,226,180,A)', Math.min(1, night * 1.1) * p.a);
      gc.globalCompositeOperation = 'lighter';
      for (const p of pools) radial(gc, p.x, p.y, p.r * 0.6, 'rgba(255,150,70,A)', 0.22 * night * p.a);
    }
    // a soft day beam from the window onto the floor
    const day = 1 - night;
    if (day > 0.05 && L.beam !== undefined) {
      const wx = L.beam;
      gc.globalCompositeOperation = 'lighter';
      gc.fillStyle = `rgba(255,240,200,${(0.07 * day).toFixed(3)})`;
      gc.beginPath();
      gc.moveTo(wx + 4, 64); gc.lineTo(wx + 60, 64); gc.lineTo(wx + 84, H); gc.lineTo(wx + 14, H);
      gc.closePath(); gc.fill();
    }
    this.light = { key, tint, glow };
    return this.light;
  }

  // ---------- events ----------
  handle(events, game) {
    if (!events || !events.length) return;
    const lay = this.layout(game);
    const st = (id) => lay.stations.find((s) => s.def.id === id);
    const catOf = (id) => lay.cats.find((c) => c.cat.id === id);
    // After a long jump (a hidden tab, offline time) hearts come in a heap: show at most one per
    // cat and a few in all, each at its own height and time, so they never line up in a row.
    const hearted = new Set();
    let hearts = 0;
    for (const e of events) {
      switch (e.type) {
        case 'dish': {
          const s = st(e.station);
          if (!s) break;
          const a = this.sa(e.station);
          a.pop = 1;
          a.hop = 1;
          const fy = Math.max(FLOAT_TOP, Math.min(FLOAT_BOT, s.y + s.P.dish[1] - 12));
          this.fx.coins(e.station, (s.x + s.P.dish[0]) * this.k, fy * this.k, e.coins);
          break;
        }
        case 'pet': case 'friend': {
          const c = catOf(e.cat);
          if (!c || hearted.has(e.cat) || hearts >= 6) break;
          hearted.add(e.cat); hearts++;
          const n = e.type === 'friend' ? 6 : 3;
          for (let k = 0; k < n; k++) this.add({ icon: 'heart', x: c.x + (k - (n - 1) / 2) * 6, y: c.y - 24, vx: (k - (n - 1) / 2) * 6, vy: -16 - k * 2, life: 1.4, delay: k * 0.12 });
          break;
        }
        case 'purrHeart': {
          const c = catOf(e.cat);
          if (!c || hearted.has(e.cat) || hearts >= 4) break;
          hearted.add(e.cat);
          const j = hash(this.t * 3.1 + hearts * 7.7 + c.x);
          this.add({ icon: 'heart', x: c.x + (j - 0.5) * 8, y: c.y - 20 - j * 6, vx: 2 - j * 4, vy: -10 - j * 4, life: 1.6, delay: hearts * 0.35 + j * 0.2 });
          hearts++;
          break;
        }
        case 'upgrade': case 'milestone': case 'build': {
          const s = st(e.station);
          if (!s) break;
          const n = e.type === 'upgrade' ? 3 : 8;
          for (let k = 0; k < n; k++) this.add({ icon: 'spark', x: s.x + 8 + hash(k + this.t) * (s.w - 16), y: s.y + 10 + hash(k * 3 + this.t) * 30, vx: 0, vy: -10, life: 0.8, delay: k * 0.06 });
          break;
        }
        case 'decor': {
          if (e.room !== this.view) break;
          const d = lay.decor.find((q) => q.def.id === e.item);
          if (d) for (let k = 0; k < 6; k++) this.add({ icon: 'spark', x: d.x + hash(k) * 30, y: d.y + hash(k + 9) * 20, vx: 0, vy: -8, life: 0.9, delay: k * 0.08 });
          break;
        }
        case 'gift': {
          const b = this.lastBird;
          if (!b) break;
          const icon = e.kind === 'hearts' ? 'heart' : 'spark';
          for (let k = 0; k < 8; k++) {
            const an = (k / 8) * Math.PI * 2;
            this.add({ icon, x: b.x, y: b.y + 6, vx: Math.cos(an) * 30, vy: Math.sin(an) * 22 - 10, life: 1, g: 30 });
          }
          if (e.kind === 'coins') this.fx.text(`+${fmt(e.amount)}`, b.x * this.k, b.y * this.k, 'gift');
          break;
        }
        case 'adopt': this.arrive(e.cat); break;
        default: break;
      }
    }
  }

  sa(id) { return this.stA[id] || (this.stA[id] = { pop: 0, hop: 0 }); }

  add(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    p.age = -(p.delay || 0);
    this.particles.push(p);
  }

  // ---------- animation ----------
  update(dt, game) {
    this.t += dt;
    this.fx.tick();
    if (!game) return;
    for (const a of Object.values(this.stA)) {
      if (a.pop > 0) a.pop = Math.max(0, a.pop - dt / 0.9);
      if (a.hop > 0) a.hop = Math.max(0, a.hop - dt / 0.2);
    }
    for (const p of this.particles) {
      p.age += dt;
      if (p.age < 0) continue;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.g) p.vy += p.g * dt;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
    const lay = this.layout(game);
    this.walk(dt, lay);
    // little ambient things: steam over a working stove, notes over purring cats, zz over nappers
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 0.35;
      for (const s of lay.stations) {
        if (!s.built) continue;
        const info = game.stationInfo(s.def.id);
        if (info.working && hash(this.t * 7 + s.x) < 0.6) this.add({ px: '#f4ece4', x: s.x + s.P.dish[0] + (hash(this.t + s.x) - 0.5) * 6, y: s.y + s.P.dish[1] - 4, vx: 1, vy: -9, life: 1.4, fade: 1 });
      }
      for (const c of lay.cats) {
        const a = this.actors[c.cat.id];
        if (!a || a.walking) continue;
        if (c.cat.purr > 0 && hash(this.t * 3 + c.x) < 0.45) this.add({ icon: 'note', x: c.x + (c.want === 'right' ? 6 : -6), y: c.y - 24, vx: c.want === 'right' ? 4 : -4, vy: -10, life: 1.3 });
        else if (c.nap && hash(this.t * 5 + c.x * 1.3) < 0.12) this.add({ icon: 'zz', x: c.x + 6, y: c.y - 16, vx: 3, vy: -6, life: 1.8 });
      }
    }
  }

  // How often the room needs drawing: 30 fps while something crosses the room (a cat walking,
  // the bird, a gift bursting), 15 fps when it only simmers (steam, hearts, motes, cooking loops).
  fps(game) {
    if (game && game.bird.active) return 30;
    if (Object.values(this.actors).some((a) => a.walking)) return 30;
    if (this.particles.some((p) => p.g)) return 30;
    return 15;
  }

  // Cats walk to where they belong (a new station, a nap spot) instead of jumping there.
  walk(dt, lay) {
    const seen = new Set();
    for (const c of lay.cats) {
      const id = c.cat.id;
      seen.add(id);
      let a = this.actors[id];
      // loungers wander now and then: another nap spot, picked from a timer seeded by the cat
      let tx = c.x, ty = c.y;
      if (c.lounge !== undefined) {
        const L = LAYOUT[this.view].lounge;
        const slot = Math.floor((this.t + hash(id.length * 9.1) * 40) / 45);
        const pick = (c.lounge + Math.floor(hash(slot * 1.7 + id.charCodeAt(0)) * 3) * 3) % L.length;
        const taken = lay.cats.some((o) => o !== c && o.lounge !== undefined && this.actors[o.cat.id] && this.actors[o.cat.id].spot === pick);
        const sp = L[taken ? c.lounge % L.length : pick];
        tx = sp.x; ty = sp.y;
        if (a) a.spot = taken ? c.lounge % L.length : pick;
      }
      if (!a) {
        a = this.actors[id] = { x: tx, y: ty, want: c.want, walking: false, f: 0 };
        if (this.fresh && this.fresh.has(id)) { this.fresh.delete(id); a.x = 6; a.y = 150; } // a new cat walks in from the door
      }
      const dx = tx - a.x, dy = ty - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.6) {
        const s = Math.min(d, WALK * dt);
        a.x += (dx / d) * s; a.y += (dy / d) * s;
        a.walking = true;
        if (Math.abs(dx) > 0.5) a.want = dx > 0 ? 'right' : 'left';
        a.f += dt * 8;
      } else {
        a.x = tx; a.y = ty; a.walking = false; a.want = c.want;
      }
    }
    for (const id of Object.keys(this.actors)) if (!seen.has(id)) delete this.actors[id];
  }

  // ---------- drawing ----------
  draw(game) {
    const ctx = this.ctx;
    if (!game) return;
    const lay = this.layout(game);
    const L = LAYOUT[this.view];
    const tod = timeOfDay(game.time, L.nightBias || 0);
    const rain = rainAt(game.time);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.drawSky(ctx, L, tod, rain);
    ctx.drawImage(this.roomLayer(game, lay), 0, 0);
    if (L.water) this.drawWater(ctx, L.water, tod, rain);
    // living parts of the stations
    for (const s of lay.stations) this.drawStation(ctx, game, s);
    // decor
    for (const d of lay.decor) if (!d.under) this.drawDecor(ctx, d);
    // cats, back to front
    const cats = lay.cats.slice().sort((a, b) => (this.actors[a.cat.id]?.y ?? a.y) - (this.actors[b.cat.id]?.y ?? b.y));
    for (const c of cats) this.drawCatOn(ctx, c);
    // light and night
    const li = this.lights(game, tod, lay);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(li.tint, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(li.glow, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    this.drawMotes(ctx, tod);
    if (L.fireflies) this.drawFireflies(ctx, tod);
    if (L.outdoor && rain > 0) this.drawRain(ctx, 0, 0, W, H, rain, 26);
    // over the light: dish pops, bubbles, particles, the bird
    for (const s of lay.stations) this.drawOver(ctx, game, s);
    this.drawParticles(ctx);
    this.drawBirdNow(ctx, game);
  }

  // The live sky: a window's glass or the open sky over an outdoor room (L.sky).
  drawSky(ctx, L, tod, rain) {
    const sk = L.sky;
    const bands = skyBands(tod);
    const bh = Math.ceil(sk.h / 4);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = rain ? mix(bands[i], '#8a90a8', rain * 0.45) : bands[i];
      ctx.fillRect(sk.x, sk.y + i * bh, sk.w, bh);
    }
    if (tod.night > 0.5) {
      const a = Math.min(1, (tod.night - 0.5) * 2.4) * (1 - rain);
      ctx.fillStyle = `rgba(255,248,220,${a.toFixed(2)})`;
      const n = Math.round(sk.w * sk.h / 450) + 4;
      for (let i = 0; i < n; i++) {
        if (hash(i * 7.3 + Math.floor(this.t * 0.7 + i)) <= 0.2) continue;
        ctx.fillRect(sk.x + 3 + Math.floor(hash(i * 3.1) * (sk.w - 6)), sk.y + 2 + Math.floor(hash(i * 5.7) * (sk.h * 0.6)), 1, 1);
      }
      const m = L.moon || { x: sk.x + sk.w - 18, y: sk.y + 14, r: 4 };
      this.drawMoon(ctx, m, Math.min(1, (tod.night - 0.5) * 3) * (1 - rain * 0.6));
    } else if (tod.night < 0.4 && !rain) {
      // a few slow clouds
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      const n = Math.max(1, Math.round(sk.w / 90));
      for (let i = 0; i < n; i++) {
        const span = sk.w + 40;
        const cx = sk.x + ((this.t * (2 + i * 0.7) + hash(i * 4.1) * span) % span) - 20;
        const cy = sk.y + 8 + Math.floor(hash(i * 2.9) * Math.min(20, sk.h * 0.35));
        ctx.fillRect(Math.round(cx), cy + 2, 16, 3); ctx.fillRect(Math.round(cx) + 3, cy, 8, 2);
      }
    }
    if (rain > 0 && !L.outdoor) this.drawRain(ctx, sk.x, sk.y, sk.w, sk.h, rain, 14);
  }

  // A pixel moon: a round disc, a few soft craters and a faint halo (big over the Moon Garden).
  drawMoon(ctx, m, a) {
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a * 0.18;
    ctx.fillStyle = '#fff4cc';
    for (const g of [m.r + 6, m.r + 3]) this.disc(ctx, m.x, m.y, g);
    ctx.globalAlpha = a;
    this.disc(ctx, m.x, m.y, m.r);
    if (m.r >= 6) {
      ctx.fillStyle = '#eadcae';
      this.disc(ctx, m.x - m.r * 0.35, m.y - m.r * 0.2, m.r * 0.28);
      this.disc(ctx, m.x + m.r * 0.3, m.y + m.r * 0.35, m.r * 0.2);
      this.disc(ctx, m.x + m.r * 0.4, m.y - m.r * 0.45, m.r * 0.12);
    }
    ctx.restore();
  }

  disc(ctx, cx, cy, r) {
    for (let y = -Math.floor(r); y <= Math.floor(r); y++) {
      const w = Math.floor(Math.sqrt(r * r - y * y));
      ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1);
    }
  }

  drawRain(ctx, x0, y0, w, h, rain, n) {
    ctx.fillStyle = `rgba(210,225,255,${(0.55 * rain).toFixed(2)})`;
    const count = Math.round(n * Math.max(1, w * h / 9000));
    for (let i = 0; i < count; i++) {
      const sx = hash(i * 13.1) * w;
      const sy = ((this.t * 80 + hash(i * 4.7) * h) % (h + 6)) - 6;
      const x = Math.floor(x0 + ((sx - sy * 0.3) % w + w) % w), y = Math.floor(y0 + sy);
      ctx.fillRect(x, y, 1, 3);
    }
  }

  // The river: slow light glints drifting on the water, rain rings when it rains.
  drawWater(ctx, wv, tod, rain) {
    const light = tod.night > 0.6 ? 'rgba(255,226,170,0.5)' : 'rgba(235,250,255,0.6)';
    ctx.fillStyle = light;
    for (let i = 0; i < 16; i++) {
      const y = wv.y0 + 4 + Math.floor(hash(i * 5.3) * (wv.y1 - wv.y0 - 8));
      const x = Math.floor(((hash(i * 2.1) * W + this.t * (3 + hash(i) * 4)) % (W + 10)) - 5);
      const on = hash(i * 9.7 + Math.floor(this.t * 1.5 + i)) > 0.35;
      if (on) ctx.fillRect(x, y, 2 + (i % 3), 1);
    }
    if (rain > 0) {
      ctx.fillStyle = `rgba(220,235,255,${(0.5 * rain).toFixed(2)})`;
      for (let i = 0; i < 10; i++) {
        const k = Math.floor(this.t * 3 + i * 0.37);
        const x = Math.floor(hash(k * 3.3 + i) * W), y = wv.y0 + 3 + Math.floor(hash(k * 1.9 + i) * (wv.y1 - wv.y0 - 6));
        const u = (this.t * 3 + i * 0.37) % 1;
        const r = 1 + Math.floor(u * 3);
        ctx.fillRect(x - r, y, r * 2 + 1, 1);
      }
    }
  }

  // Fireflies over the garden at night.
  drawFireflies(ctx, tod) {
    if (tod.night < 0.55) return;
    const a = Math.min(1, (tod.night - 0.55) * 3);
    for (let i = 0; i < 9; i++) {
      const glow = 0.5 + 0.5 * Math.sin(this.t * (1.3 + hash(i) * 1.5) + i * 2);
      if (glow < 0.25) continue;
      const x = 20 + hash(i * 3.7) * 280 + Math.sin(this.t * 0.4 + i) * 10;
      const y = 80 + hash(i * 6.1) * 70 + Math.cos(this.t * 0.5 + i * 1.7) * 6;
      ctx.fillStyle = `rgba(255,236,140,${(a * glow).toFixed(2)})`;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  }

  drawStation(ctx, game, s) {
    if (!s.built || !s.P.live) return;
    s.P.live(ctx, this.sp, s.sp, s.base, game.stationInfo(s.def.id), this.t);
  }

  drawOver(ctx, game, s) {
    const a = this.stA[s.def.id];
    // the dish pops up when it is done
    if (s.built && a && a.pop > 0) {
      const u = 1 - a.pop;
      const id = s.def.sprite;
      const r = ATLAS[id];
      if (r) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, a.pop * 3);
        const py = Math.max(FLOAT_TOP - 6, s.y + s.P.dish[1] - 4 - Math.round(Math.min(1, u * 4) * 8));
        drawAt(ctx, this.sp, id, s.x + s.P.dish[0], py);
        ctx.restore();
      }
    }
    // a tiny bubble: "+" to build, an arrow when an upgrade is affordable
    const bob = Math.floor(this.t * 2) % 2;
    if (!s.built) {
      const can = game.canBuild(s.def.id);
      ctx.save();
      ctx.globalAlpha = can ? 1 : 0.55;
      drawAt(ctx, this.sp, 'plus', s.x + s.P.plus[0], s.y + s.P.plus[1] + (can ? bob : 0));
      ctx.restore();
    } else if (game.canUpgrade(s.def.id, 1)) {
      drawAt(ctx, this.sp, 'up', s.x + s.P.badge[0], s.y + s.P.badge[1] - bob);
    }
  }

  drawDecor(ctx, d) {
    const id = d.def.id;
    let spr = d.def.sprite;
    if (id === 'clock') spr = `clock_${[0, 1, 2, 1][Math.floor(this.t * 2) % 4]}`;
    if (id === 'candle') spr = `candles_${Math.floor(this.t * 5 + hash(Math.floor(this.t * 5))) % 3}`;
    drawA(ctx, this.sp, spr, d.x, d.y);
  }

  drawCatOn(ctx, c) {
    const a = this.actors[c.cat.id] || { x: c.x, y: c.y, want: c.want, walking: false, f: 0 };
    const coat = this.coatOf(c.cat.id);
    let frame = 0;
    let row = null;
    let lift = 0;
    if (a.walking) frame = [0, 1, 2, 1][Math.floor(a.f) % 4];
    else if (c.nap) frame = 3;
    else if (c.station) {
      const sa = this.stA[c.station];
      const speed = c.cat.purr > 0 ? 5 : 2.5;
      frame = Math.floor(this.t * speed + hash(c.x)) % 2;
      if (sa && sa.hop > 0) lift = 1;
    }
    // a soft shadow under the cat
    ctx.fillStyle = 'rgba(30,14,12,0.28)';
    const sw = frame === 3 ? 20 : 16;
    ctx.fillRect(Math.round(a.x - sw / 2), Math.round(a.y) - 1, sw, 2);
    if (c.cat.purr > 0 && !a.walking) {
      ctx.fillStyle = 'rgba(255,214,120,0.35)';
      ctx.fillRect(Math.round(a.x - 11), Math.round(a.y) - 2, 22, 3);
    }
    drawCat(ctx, this.sp, coat, a.want, frame, a.x, a.y - lift, row);
    if (c.cat.hat) this.drawHat(ctx, c.cat.hat, a, frame, lift);
  }

  coatOf(catId) { return (this.catCoat || (this.catCoat = {}))[catId] || (this.catCoat[catId] = catCoat(catId)); }

  drawHat(ctx, hat, a, frame, lift) {
    const r = ATLAS[`hat_${hat}`];
    if (!r) return;
    const right = a.want === 'right';
    const lying = frame === 3;
    const hx = Math.round(a.x + (right ? 1 : -1) * (lying ? 8 : 7));
    const top = Math.round(a.y - lift - (lying ? 16 : 20)) + (frame === 1 ? -1 : 0);
    drawA(ctx, this.sp, `hat_${hat}`, hx - Math.floor(r[2] / 2), top - r[3] + 2, !right);
  }

  drawMotes(ctx, tod) {
    const day = 1 - tod.night;
    const wx = LAYOUT[this.view].motes;
    if (day < 0.2 || wx === undefined) return;
    ctx.fillStyle = `rgba(255,244,214,${(0.55 * day).toFixed(2)})`;
    for (let i = 0; i < 6; i++) {
      const u = (this.t * 0.03 + hash(i * 2.3)) % 1;
      const x = wx + 10 + hash(i * 9.1) * 50 + u * 24 + Math.sin(this.t * 0.6 + i) * 3;
      const y = 70 + u * 90;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      if (p.age < 0) continue;
      const u = p.age / p.life;
      ctx.globalAlpha = u > 0.7 ? (1 - u) / 0.3 : 1;
      if (p.icon) drawAt(ctx, this.sp, p.icon, p.x, p.y);
      else { ctx.fillStyle = p.px; ctx.globalAlpha *= p.fade ? 0.6 : 1; ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); }
    }
    ctx.globalAlpha = 1;
  }

  birdPos(game) {
    const b = game.bird && game.bird.active;
    if (!b) return null;
    const u = Math.max(0, Math.min(1, 1 - b.ttl / RULES.birdStay));
    const span = W + 48;
    const x = b.dir > 0 ? -24 + u * span : W + 24 - u * span;
    const y = 34 + b.y * 46 + Math.round(Math.sin(this.t * 2.4) * 3);
    return { x, y, dir: b.dir };
  }

  drawBirdNow(ctx, game) {
    const p = this.birdPos(game);
    if (!p) return;
    this.lastBird = p;
    const f = [0, 1, 2, 1][Math.floor(this.t * 10) % 4];
    drawAt(ctx, this.sp, 'gift', p.x - p.dir * 2, p.y + 12);
    drawBird(ctx, this.sp, p.dir > 0 ? 'right' : 'left', f, p.x, p.y);
  }

  // ---------- hit testing (canvas CSS pixels) ----------
  hit(x, y, game) {
    const p = this.toLogical(x, y);
    const b = this.birdPos(game);
    if (b) {
      const bx = Math.max(6, Math.min(W - 6, b.x));
      if (Math.abs(p.x - bx) < 16 && Math.abs(p.y - (b.y + 3)) < 16) return { type: 'bird' };
    }
    const lay = this.layout(game);
    const cats = lay.cats.slice().sort((a, c) => (this.actors[c.cat.id]?.y ?? c.y) - (this.actors[a.cat.id]?.y ?? a.y));
    for (const c of cats) {
      const r = this.catBox(c);
      if (p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1) return { type: 'cat', cat: c.cat.id };
    }
    for (const s of lay.stations) {
      if (p.x >= s.x && p.x <= s.x + s.w && p.y >= Math.max(s.y, s.base - 80) && p.y <= s.base + 2) return { type: 'station', station: s.def.id };
    }
    return null;
  }

  catBox(c) {
    const a = this.actors[c.cat.id] || c;
    const lying = c.nap && !a.walking;
    return lying ? { x0: a.x - 12, x1: a.x + 12, y0: a.y - 15, y1: a.y + 2 } : { x0: a.x - 11, x1: a.x + 11, y0: a.y - 21, y1: a.y + 2 };
  }

  catPoint(catId, game) {
    const c = this.layout(game).cats.find((q) => q.cat.id === catId);
    if (!c) return null;
    const a = this.actors[catId] || c;
    for (const [dx, dy] of [[0, 9], [-5, 7], [5, 7], [-8, 11], [8, 11], [0, 4], [0, 14]]) {
      const q = this.toCss(a.x + dx, a.y - dy);
      const h = this.hit(q.x, q.y, game);
      if (h && h.type === 'cat' && h.cat === catId) return q;
    }
    return this.toCss(a.x, a.y - 9);
  }

  birdPoint(game) {
    const b = this.birdPos(game);
    if (!b) return null;
    return this.toCss(Math.max(6, Math.min(W - 6, b.x)), b.y + 3);
  }

  // Where a station is on screen (canvas CSS px): for the popover card.
  stationRect(id, game) {
    const s = this.layout(game).stations.find((q) => q.def.id === id);
    if (!s) return null;
    return { x: s.x * this.k, y: Math.max(0, s.y) * this.k, w: s.w * this.k, h: (s.base - Math.max(0, s.y)) * this.k };
  }

  // New cats walk in from the door (main.js marks adopted cats).
  arrive(catId) { (this.fresh || (this.fresh = new Set())).add(catId); }
}

function catCoat(id) { return (CAT_BY_ID[id] && CAT_BY_ID[id].coat) || 'ginger'; }
