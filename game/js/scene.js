// Kettle Cats scene: the 640x360 canvas diorama of the room on view. Rooms are painted in code
// (rooms.js, props.js) and cached; cats, dishes, decor, hats, the bird and the effects are the
// Fluent 3D sprites (sprites.js). See docs/ARCHITECTURE.md ("Scene") for the contract.
import { ROOMS, STATIONS, DECOR, DECOR_BY_ID, CAT_BY_ID, COATS, HAT_BY_ID, RULES, THEME, KINDS, fmt, mustFlip } from './data.js';
import { drawSprite, CAT_GEO, facingOf } from './sprites.js';
import { W, H, LAYOUT, LANTERNS, STRINGS, timeOfDay, rainAt, drawSky, drawMoonFor, drawWater, drawRain, paintRoom } from './rooms.js';
import { PROPS, drawProp, drawGhost } from './props.js';
import { mix, lighten, darken, rgba, rr, clay, clayEllipse, shadow, glow, pool, hash, sparkle, note } from './paint.js';

export { W, H };

const CAT_W = 100; // drawn size of a cat's 256 px frame
const CAT_S = CAT_W / CAT_GEO.size;
const MAX_PARTICLES = 260;
const NIGHT_TINT = '#aa9ed0'; // the room multiplied by this at full night
const FONT = '"Baloo 2", "Quicksand", "Trebuchet MS", sans-serif';
// share of a 160 px sprite frame below its visible bottom (most Fluent sprites: 6%)
const BOTTOM = { croissant: 1, mushroom: 0.881, rain: 0.844 };
const bottomOf = (id) => BOTTOM[id] ?? 0.938;
const HAT_FIT = { // width (logical px at CAT_W 90), lift and tilt for each hat, in the cat's frame
  ribbon: { w: 28, dx: 6, dy: 8, rot: -0.35 },
  sunhat: { w: 50, dx: 0, dy: 10, rot: -0.12 },
  tophat: { w: 38, dx: 2, dy: 6, rot: -0.12 },
  crown: { w: 36, dx: 0, dy: 6, rot: -0.1 },
};
const ease = (u) => 1 - (1 - u) * (1 - u);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export class Scene {
  constructor(canvas, sprites) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sprites = sprites;
    this.view = 0;
    this.t = 0;
    this.particles = [];
    this.floaters = [];
    this.stA = {}; // station anims: { pop, bounce, built, work }
    this.catA = {}; // cat anims: { hop, squish, appear, phase }
    this.decA = {}; // decor anims: { bounce }
    this.bg = new Map(); // static room layers
    this.scaled = new Map(); // pre-scaled sprites
    this.spawnT = {}; // timers for ambient particles
    this.lastBird = null;
    this.lastGame = null;
    this.layoutCache = null;
    const r = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
    this.resize(r.width || canvas.clientWidth || W, r.height || canvas.clientHeight || H);
  }

  // ---------- size ----------
  resize(cssW, cssH) {
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    cssW = Math.max(1, cssW); cssH = Math.max(1, cssH);
    this.cssW = cssW; this.cssH = cssH;
    this.k = Math.min(cssW / W, cssH / H); // CSS px per logical px
    this.ox = (cssW - W * this.k) / 2;
    this.oy = (cssH - H * this.k) / 2;
    this.dpr = dpr;
    const bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr);
    if (this.canvas.width !== bw) this.canvas.width = bw;
    if (this.canvas.height !== bh) this.canvas.height = bh;
    const s = this.k * dpr;
    if (s !== this.s) { this.s = s; this.bg.clear(); this.scaled.clear(); }
  }

  setView(i) {
    i = Math.max(0, Math.min(ROOMS.length - 1, i | 0));
    if (i !== this.view) { this.view = i; this.particles.length = 0; this.floaters.length = 0; }
  }

  // ---------- coordinates ----------
  toCss(x, y) { return { x: this.ox + x * this.k, y: this.oy + y * this.k }; }
  toLogical(x, y) { return { x: (x - this.ox) / this.k, y: (y - this.oy) / this.k }; }

  // ---------- sprite cache ----------
  // A sprite pre-scaled (step-down) to w logical px for crisp, smooth downsizing.
  img(key, src, w) {
    const pw = Math.max(2, Math.round(w * this.s));
    const ck = key + '@' + pw;
    let c = this.scaled.get(ck);
    if (c) return c;
    if (!src) return null;
    const ph = Math.max(2, Math.round(pw * src.height / src.width));
    let cur = src, cw = src.width, ch = src.height;
    while (cw / 2 >= pw * 1.5) {
      const n = document.createElement('canvas');
      n.width = Math.round(cw / 2); n.height = Math.round(ch / 2);
      const nc = n.getContext('2d');
      nc.imageSmoothingQuality = 'high';
      nc.drawImage(cur, 0, 0, n.width, n.height);
      cur = n; cw = n.width; ch = n.height;
    }
    c = document.createElement('canvas');
    c.width = pw; c.height = ph;
    const cc = c.getContext('2d');
    cc.imageSmoothingQuality = 'high';
    cc.drawImage(cur, 0, 0, pw, ph);
    this.scaled.set(ck, c);
    return c;
  }
  spr(id, w) { return this.img(id, this.sprites.img[id], w); }

  // Draw sprite id with its visible bottom at (x, bottom), width w, mirrored for want.
  sprite(ctx, id, x, bottom, w, want, src) {
    const im = src || this.spr(id, w);
    if (!im) return;
    const h = w * im.height / im.width;
    drawSprite(ctx, im, id, x - w / 2, bottom - h * bottomOf(id), w, h, want);
  }

  // ---------- layout of the room on view ----------
  layout(game, room = this.view) {
    const L = LAYOUT[room];
    const out = { stations: [], cats: [], decor: [] };
    const defs = STATIONS.filter((s) => s.room === room);
    defs.forEach((def, i) => {
      const sp = L.spots[i];
      const st = game.stations[def.id];
      const P = PROPS[def.id];
      out.stations.push({ def, x: sp.x, y: sp.y, side: sp.side, built: st.level > 0, P });
      const cat = game.cats.find((c) => c.station === def.id);
      if (cat && st.level > 0) {
        const cx = sp.x + sp.side * (P.w / 2 + 40);
        out.cats.push({ cat, x: cx, y: sp.y + 3, want: sp.side < 0 ? 'right' : 'left', nap: false, station: def.id });
      }
    });
    // napping cats: spread over the open rooms in order
    const open = Math.max(1, game.rooms);
    const nappers = game.cats.filter((c) => !c.station || !game.stations[c.station] || game.stations[c.station].level === 0);
    const spots = L.lounge.slice();
    const decorSpots = this.decorLounge(game, room);
    spots.unshift(...decorSpots);
    let n = 0;
    nappers.forEach((cat, j) => {
      if (j % open !== room) return;
      const idx = n++;
      let sp = spots[idx % spots.length];
      if (idx >= spots.length) sp = { x: sp.x + ((idx / spots.length) | 0) * 34 - 17, y: sp.y - 4 };
      out.cats.push({ cat, x: sp.x, y: sp.y, want: sp.want || (sp.x < W / 2 ? 'right' : 'left'), nap: true, onDecor: !!sp.decor, z: sp.z, scale: sp.scale || 1 });
    });
    for (const d of DECOR) {
      if (d.room !== room || !game.decor.includes(d.id)) continue;
      const pos = L.decor[d.slot];
      out.decor.push({ def: d, ...pos });
    }
    return out;
  }

  // nap spots on bought decor (a cat on the couch, on the toadstool ...)
  decorLounge(game, room) {
    const s = [];
    if (room === 1 && game.decor.includes('couch')) s.push({ x: 46, y: 266, decor: true, want: 'right', z: 295, scale: 0.84 });
    return s;
  }

  // ---------- caches ----------
  layer(room, night, locked) {
    const key = room + '|' + (night ? 1 : 0) + '|' + (locked ? 1 : 0);
    let c = this.bg.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = Math.round(W * this.s); c.height = Math.round(H * this.s);
    const ctx = c.getContext('2d');
    ctx.setTransform(this.s, 0, 0, this.s, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    if (locked) {
      const tod = timeOfDay(0);
      drawSky(ctx, room, tod, 0, 0, room === 3);
      if (room === 2) drawWater(ctx, tod, 0, 0);
    }
    paintRoom(ctx, room, !!night && !locked);
    if (night && !locked && LAYOUT[room].sky) {
      // the window frames and curtains inside the sky rectangles get the evening tint here
      // (at run time the tint skips those rectangles so the sky stays clear)
      const a = document.createElement('canvas');
      a.width = c.width; a.height = c.height;
      a.getContext('2d').drawImage(c, 0, 0);
      ctx.save();
      ctx.beginPath();
      for (const r of LAYOUT[room].sky) ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = NIGHT_TINT;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(a, 0, 0);
      ctx.restore();
    }
    if (locked) {
      for (const sp of LAYOUT[room].spots) drawGhost(ctx, sp.x, sp.y, ROOMS[room].theme.trim, 0.8);
      ctx.save();
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = 'rgba(128,128,128,0.9)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(246,236,224,0.42)';
      ctx.fillRect(0, 0, W, H);
      const v = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 420);
      v.addColorStop(0, 'rgba(90,70,60,0)');
      v.addColorStop(1, 'rgba(90,70,60,0.35)');
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    this.bg.set(key, c);
    return c;
  }

  // The day and night layers mixed at a coarse step (1/16), cached: one copy per frame.
  blend(room, night) {
    const lv = Math.round(clamp01(night) * 16);
    if (lv === 0) return this.layer(room, false, false);
    if (lv === 16) return this.layer(room, true, false);
    const key = 'blend|' + room;
    let b = this.bg.get(key);
    if (b && b.lv === lv) return b;
    if (!b) { b = document.createElement('canvas'); this.bg.set(key, b); }
    const day = this.layer(room, false, false), nt = this.layer(room, true, false);
    b.width = day.width; b.height = day.height;
    const c = b.getContext('2d');
    c.drawImage(day, 0, 0);
    c.globalAlpha = lv / 16;
    c.drawImage(nt, 0, 0);
    b.lv = lv;
    return b;
  }

  // ---------- events ----------
  handle(events, game) {
    if (!events || !events.length) return;
    const lay = this.layout(game);
    for (const e of events) {
      switch (e.type) {
        case 'dish': {
          const s = lay.stations.find((q) => q.def.id === e.station);
          if (!s) break;
          const a = this.sa(e.station); a.pop = 1;
          const c = lay.cats.find((q) => q.station === e.station);
          if (c) this.ca(c.cat.id).hop = 1;
          const dx = s.x + s.P.dx, top = s.y - s.P.top;
          this.floatCoins(e.station, dx, top - s.P.dish - 4, e.coins);
          for (let k = 0; k < 3; k++) this.add({ kind: 'spark', x: dx + (Math.random() - 0.5) * 36, y: top - 20 - Math.random() * 20, vx: (Math.random() - 0.5) * 20, vy: -30 - Math.random() * 20, life: 0.7, size: 3 + Math.random() * 3, color: '#fff3b0' });
          break;
        }
        case 'pet': {
          const c = lay.cats.find((q) => q.cat.id === e.cat);
          const a = this.ca(e.cat); a.squish = 1;
          if (!c) break;
          const head = this.headPos(c);
          for (let k = 0; k < 4; k++) {
            this.add({ kind: 'heart', x: head.x + (Math.random() - 0.5) * 30, y: head.y - 4, vx: (Math.random() - 0.5) * 40, vy: -50 - Math.random() * 30, life: 1.3 + Math.random() * 0.4, size: 14 + Math.random() * 8, delay: k * 0.08 });
          }
          for (let k = 0; k < 6; k++) this.add({ kind: 'spark', x: head.x + (Math.random() - 0.5) * 50, y: head.y + (Math.random() - 0.5) * 30, vx: 0, vy: -20, life: 0.6, size: 3 + Math.random() * 3, color: '#ffd1dc' });
          break;
        }
        case 'friend': {
          const c = lay.cats.find((q) => q.cat.id === e.cat);
          if (!c) break;
          const head = this.headPos(c);
          for (let k = 0; k < 10; k++) {
            const an = (k / 10) * Math.PI * 2;
            this.add({ kind: 'heart', x: head.x, y: head.y, vx: Math.cos(an) * 70, vy: Math.sin(an) * 50 - 30, life: 1.1, size: 12, drag: 2 });
          }
          break;
        }
        case 'purrHeart': {
          const c = lay.cats.find((q) => q.cat.id === e.cat);
          if (!c) break;
          const head = this.headPos(c);
          this.add({ kind: 'heart', x: head.x, y: head.y - 6, vx: 6, vy: -36, life: 1.6, size: 13 });
          break;
        }
        case 'upgrade': case 'milestone': case 'build': {
          const s = lay.stations.find((q) => q.def.id === e.station);
          const a = this.sa(e.station);
          if (e.type === 'build') { a.built = 0; } else a.bounce = 1;
          if (!s) break;
          const n = e.type === 'milestone' ? 22 : e.type === 'build' ? 16 : 6;
          this.burst(s.x, s.y - s.P.top / 2 - 10, n, e.type === 'milestone' ? '#ffe08a' : '#fff6d6', 60);
          if (e.type === 'build') for (let k = 0; k < 8; k++) this.add({ kind: 'puff', x: s.x + (Math.random() - 0.5) * 80, y: s.y - 4, vx: (Math.random() - 0.5) * 50, vy: -8 - Math.random() * 10, life: 0.8, size: 8 + Math.random() * 6 });
          break;
        }
        case 'adopt': case 'assign': {
          const a = this.ca(e.cat); a.appear = 1;
          const c = lay.cats.find((q) => q.cat.id === e.cat);
          if (c) {
            for (let k = 0; k < 6; k++) this.add({ kind: 'puff', x: c.x + (Math.random() - 0.5) * 60, y: c.y - 6, vx: (Math.random() - 0.5) * 40, vy: -10, life: 0.7, size: 7 + Math.random() * 5 });
            this.burst(c.x, c.y - 40, e.type === 'adopt' ? 14 : 6, '#fff3c4', 50);
          }
          if (e.swapped) this.ca(e.swapped).appear = 1;
          break;
        }
        case 'decor': {
          this.decA[e.item] = { bounce: 1 };
          if (e.room !== this.view) break;
          const d = DECOR_BY_ID[e.item];
          const pos = LAYOUT[e.room].decor[d.slot];
          this.burst(pos.x, pos.y - pos.s / 2, 18, '#ffe8a8', 70);
          break;
        }
        case 'wear': {
          if (!e.cat) break;
          const c = lay.cats.find((q) => q.cat.id === e.cat);
          this.ca(e.cat).squish = 1;
          if (c) { const h = this.headPos(c); this.burst(h.x, h.y - 6, 10, '#fff3b0', 50); }
          break;
        }
        case 'room': {
          if (e.room === this.view) { for (let k = 0; k < 4; k++) this.burst(80 + k * 160, 140, 10, '#fff3c4', 80); }
          break;
        }
        case 'gift': {
          const b = this.lastBird;
          if (!b) break;
          this.burst(b.x, b.y + 30, 24, '#fff3b0', 110);
          const icon = e.kind === 'coins' ? 'coin' : e.kind === 'hearts' ? 'heart' : null;
          for (let k = 0; k < 10; k++) {
            const an = (k / 10) * Math.PI * 2;
            if (icon) this.add({ kind: 'icon', img: icon, x: b.x, y: b.y + 30, vx: Math.cos(an) * 90, vy: Math.sin(an) * 70 - 40, life: 1.1, size: 16, drag: 2.2, g: 60 });
            else this.confetti(b.x, b.y + 30, 3);
          }
          break;
        }
        case 'festival': case 'partyStart': {
          for (let k = 0; k < 40; k++) this.confetti(Math.random() * W, -10 - Math.random() * 40, 1);
          break;
        }
        default: break;
      }
    }
  }

  sa(id) { return this.stA[id] || (this.stA[id] = { pop: 0, bounce: 0, built: 1, work: 0 }); }
  ca(id) { return this.catA[id] || (this.catA[id] = { hop: 0, squish: 0, appear: 0, phase: hash(id.length * 13.7 + id.charCodeAt(0)) * 6.28 }); }

  add(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    p.age = -(p.delay || 0);
    p.max = p.life;
    p.rot = p.rot ?? (Math.random() - 0.5) * 0.6;
    this.particles.push(p);
  }
  burst(x, y, n, color, sp = 60) {
    for (let k = 0; k < n; k++) {
      const an = Math.random() * Math.PI * 2, v = sp * (0.4 + Math.random() * 0.6);
      this.add({ kind: 'spark', x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v - 20, life: 0.6 + Math.random() * 0.5, size: 3 + Math.random() * 4, color, drag: 2.5 });
    }
  }
  confetti(x, y, n) {
    const cols = ['#ff9fb6', '#ffd36b', '#9fd6f5', '#b7e3a0', '#d8b4fe', '#ffb38a'];
    for (let k = 0; k < n; k++) {
      this.add({ kind: 'confetti', x, y, vx: (Math.random() - 0.5) * 80, vy: 20 + Math.random() * 40, life: 3 + Math.random() * 2, size: 4 + Math.random() * 3, color: cols[(Math.random() * cols.length) | 0], spin: (Math.random() - 0.5) * 10 });
    }
  }
  floatCoins(station, x, y, coins) {
    const f = this.floaters.find((q) => q.station === station && q.age < 0.45);
    if (f) { f.coins += coins; f.bump = 1; return; }
    if (this.floaters.length > 24) this.floaters.shift();
    this.floaters.push({ station, x, y, coins, age: 0, bump: 1 });
  }

  headPos(c) {
    const flip = mustFlip(facingOf(COATS[CAT_BY_ID[c.cat.id].coat].base), c.want);
    const hx = flip ? CAT_GEO.size - CAT_GEO.head.x : CAT_GEO.head.x;
    return { x: c.x + (hx - CAT_GEO.size / 2) * CAT_S, y: c.y - (CAT_GEO.feet - CAT_GEO.head.y) * CAT_S + (c.nap ? (CAT_GEO.feet - CAT_GEO.loafCut) * CAT_S : 0) };
  }

  // ---------- update ----------
  update(dt, game) {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    this.lastGame = game;
    for (const a of Object.values(this.stA)) {
      a.pop = Math.max(0, a.pop - dt * 2.6);
      a.bounce = Math.max(0, a.bounce - dt * 2.2);
      a.built = Math.min(1, a.built + dt * 1.8);
    }
    for (const a of Object.values(this.catA)) {
      a.hop = Math.max(0, a.hop - dt * 3.2);
      a.squish = Math.max(0, a.squish - dt * 2.2);
      a.appear = Math.max(0, a.appear - dt * 2.4);
    }
    for (const a of Object.values(this.decA)) a.bounce = Math.max(0, a.bounce - dt * 1.4);
    // particles
    for (const p of this.particles) {
      p.age += dt;
      if (p.age < 0) continue;
      if (p.drag) { p.vx *= Math.exp(-p.drag * dt); p.vy *= Math.exp(-p.drag * dt); }
      if (p.g) p.vy += p.g * dt;
      if (p.kind === 'confetti') { p.vx += Math.sin(this.t * 3 + p.size) * 20 * dt; p.rot += p.spin * dt; }
      if (p.kind === 'z' || p.kind === 'note') p.vx = Math.sin(p.age * 3 + p.size) * 10;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.age < p.max);
    for (const f of this.floaters) { f.age += dt; f.bump = Math.max(0, f.bump - dt * 5); }
    this.floaters = this.floaters.filter((f) => f.age < 1.3);
    if (this.view >= game.rooms) return;
    // ambient spawns for the room on view
    const lay = this.layout(game);
    for (const s of lay.stations) {
      if (!s.built) continue;
      const info = game.stationInfo(s.def.id);
      const a = this.sa(s.def.id);
      a.work += ((info.working ? 1 : 0) - a.work) * Math.min(1, dt * 3);
      if (!info.working) continue;
      const key = 's' + s.def.id;
      this.spawnT[key] = (this.spawnT[key] || 0) - dt;
      if (this.spawnT[key] <= 0) {
        this.spawnT[key] = 0.35 + Math.random() * 0.3;
        const dx = s.x + s.P.dx, top = s.y - s.P.top - s.P.dish * 0.6;
        const grill = ['fish', 'dango', 'pancakes'].includes(s.def.id);
        this.add({ kind: 'steam', x: dx + (Math.random() - 0.5) * 18, y: top, vx: (Math.random() - 0.5) * 6, vy: -16 - Math.random() * 8, life: 1.8 + Math.random() * 0.6, size: 5 + Math.random() * 3 });
        if (grill && Math.random() < 0.6) this.add({ kind: 'ember', x: dx + (Math.random() - 0.5) * 50, y: s.y - s.P.top + 4, vx: (Math.random() - 0.5) * 12, vy: -30 - Math.random() * 20, life: 0.9, size: 1.6 + Math.random() * 1.2 });
        if (info.purring && Math.random() < 0.5) this.add({ kind: 'spark', x: dx + (Math.random() - 0.5) * 50, y: top + Math.random() * 20, vx: 0, vy: -18, life: 0.9, size: 2.5 + Math.random() * 2.5, color: '#ffe7a0' });
      }
    }
    for (const c of lay.cats) {
      const key = 'c' + c.cat.id;
      this.spawnT[key] = (this.spawnT[key] || Math.random() * 2) - dt;
      if (this.spawnT[key] > 0) continue;
      const h = this.headPos(c);
      if (c.cat.purr > 0) {
        this.spawnT[key] = 0.55 + Math.random() * 0.35;
        this.add({ kind: 'note', x: h.x + (Math.random() - 0.5) * 16, y: h.y - 4, vx: 0, vy: -26, life: 1.5, size: 9 + Math.random() * 3, color: ['#ffb347', '#ff8fab', '#ffd36b'][(Math.random() * 3) | 0] });
      } else if (c.nap) {
        this.spawnT[key] = 1.3 + Math.random() * 0.8;
        const fx = c.want === 'right' ? 1 : -1;
        this.add({ kind: 'z', x: h.x + fx * 14, y: h.y - 6, vx: 0, vy: -12, life: 2.4, size: 11 + Math.random() * 4 });
      } else this.spawnT[key] = 0.5;
    }
    if (game.party > 0 && Math.random() < dt * 14) this.confetti(Math.random() * W, -8, 1);
  }

  // ---------- draw ----------
  draw(game) {
    const ctx = this.ctx;
    this.lastGame = game;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.ox > 0.5 || this.oy > 0.5) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.s, 0, 0, this.s, this.ox * this.dpr, this.oy * this.dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    const room = this.view;
    const t = this.t;
    const locked = room >= game.rooms;
    if (locked) {
      ctx.drawImage(this.layer(room, false, true), 0, 0, W, H);
      this.drawParticles(ctx);
      this.drawBird(ctx, game);
      ctx.restore();
      return;
    }
    const tod = timeOfDay(game.time);
    const rain = rainAt(game.time);
    const garden = room === 3;
    const night = garden ? Math.max(tod.night, 0.55) : tod.night;
    const L = LAYOUT[room];
    // the evening tint: everything in the room is multiplied by this colour (not the sky seen
    // through a window; an open sky is drawn brighter beforehand so it comes out right)
    let tint = night > 0.01 ? mix('#ffffff', garden ? '#b8aedb' : NIGHT_TINT, night) : null;
    if (rain > 0.01 && !L.sky) tint = mix(tint || '#ffffff', '#c4cad8', rain * 0.6); // grey shower light outdoors
    // sky (and river) behind the room
    if (L.sky) {
      ctx.save();
      ctx.beginPath();
      for (const r of L.sky) ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
      drawSky(ctx, room, tod, t, rain, garden);
      drawRain(ctx, t, rain, L.sky[0].x, L.sky[0].y, L.sky[0].w, L.sky[0].h, 26);
      ctx.restore();
    } else {
      drawSky(ctx, room, tod, t, rain, garden, { div: tint, moon: false });
      if (room === 2) drawWater(ctx, tod, t, rain);
    }
    // the room (day layer, night layer with its lights on faded over it)
    ctx.drawImage(this.blend(room, night), 0, 0, W, H);
    // everything that stands in the room, back to front
    const lay = this.layout(game);
    const items = [];
    for (const d of lay.decor) items.push({ y: d.z === 'wall' ? -1000 + d.y : d.y, f: () => this.drawDecor(ctx, d, night) });
    for (const s of lay.stations) items.push({ y: s.y, f: () => this.drawStation(ctx, game, s, night) });
    for (const c of lay.cats) items.push({ y: (c.z ?? c.y) + 0.5, f: () => this.drawCat(ctx, c, night) });
    items.sort((a, b) => a.y - b.y);
    for (const c of lay.cats) if (c.cat.purr > 0) this.drawPurrGlow(ctx, c);
    for (const it of items) it.f();
    if (tint) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      if (L.sky) for (const r of L.sky) ctx.rect(r.x + r.w, r.y, -r.w, r.h);
      ctx.clip('evenodd');
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      if (!L.sky) drawMoonFor(ctx, tod, t, rain, garden);
    }
    if (night > 0.05) {
      // warm light from the working stoves and ovens spills on the floor
      for (const s of lay.stations) {
        if (!s.built || !s.P.heat || this.sa(s.def.id).work < 0.5) continue;
        pool(ctx, s.x, s.y - 4, 90, 26, '#ffb060', 0.3 * night, 'screen');
        glow(ctx, s.x + s.P.heat[0], s.y + s.P.heat[1], 70, '#ffa050', 0.14 * night, 'screen');
      }
    }
    this.drawLights(ctx, room, night, t);
    if (!L.sky && rain > 0) drawRain(ctx, t, rain * 0.8, 0, 0, W, H, 90);
    if (game.festival) this.drawFestival(ctx, t, night);
    if (game.party > 0) this.drawBunting(ctx, t, game.party);
    this.drawParticles(ctx);
    this.drawFloaters(ctx);
    this.drawBird(ctx, game);
    ctx.restore();
  }

  drawLights(ctx, room, night, t) {
    for (const s of STRINGS[room]) this.drawString(ctx, s, night, t);
    if (night > 0.02) {
      for (const l of LAYOUT[room].lamps) {
        glow(ctx, l.x, l.y + 40, l.r * 1.3, '#ffc070', 0.2 * night, 'screen');
        pool(ctx, l.x + 10, 300, l.r * 1.1, 40, '#ffcf88', 0.5 * night, 'soft-light');
        glow(ctx, l.x, l.y + 8, 30, '#fff2c0', 0.85 * night * (0.95 + 0.05 * Math.sin(t * 3)), 'lighter');
      }
    }
    for (const l of LANTERNS[room]) this.drawPaperLantern(ctx, l.x, l.y, 9, l.c, night, t, true);
    if (room === 3 || night > 0.6) this.drawFireflies(ctx, t, room === 3 ? 14 : 6, Math.max(night, room === 3 ? 0.7 : 0));
  }

  drawString(ctx, s, night, t) {
    const pt = (u) => ({ x: s.x0 + (s.x1 - s.x0) * u, y: s.y0 + (s.y1 - s.y0) * u + Math.sin(u * Math.PI) * s.sag });
    ctx.save();
    ctx.strokeStyle = 'rgba(70,50,40,0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k <= 20; k++) { const p = pt(k / 20); if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
    ctx.stroke();
    ctx.restore();
    for (let k = 1; k < s.n; k++) {
      const p = pt(k / s.n);
      if (s.paper) {
        const c = ['#ff8a7a', '#ffd36b', '#ffb0c8'][k % 3];
        this.drawPaperLantern(ctx, p.x, p.y + 12, 10, c, Math.max(night, 0.6), t + k, false);
      } else {
        const on = 0.35 + night * 0.65;
        const c = ['#ffe08a', '#ffb4a0', '#bfe6ff', '#ffe08a'][k % 4];
        ctx.strokeStyle = 'rgba(70,50,40,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y + 5); ctx.stroke();
        if (night > 0.2) glow(ctx, p.x, p.y + 9, 16, c, 0.55 * night * (0.85 + 0.15 * Math.sin(t * 2 + k)));
        clayEllipse(ctx, p.x, p.y + 9, 3.6, 4.6, mix('#f4ead8', c, on), { outline: false });
      }
    }
  }

  drawPaperLantern(ctx, x, y, r, color, night, t, hang) {
    const sway = Math.sin(t * 1.3 + x) * 0.06;
    const lv = Math.round(clamp01(night) * 6) / 6;
    const key = `lantern|${color}|${r}|${lv}|${hang ? 1 : 0}`;
    const R = r * 4.2;
    let im = this.scaled.get(key + '@' + this.s);
    if (!im) {
      im = document.createElement('canvas');
      im.width = im.height = Math.ceil(R * 2 * this.s);
      const c = im.getContext('2d');
      c.setTransform(this.s, 0, 0, this.s, R * this.s, R * this.s);
      if (hang) {
        c.strokeStyle = 'rgba(70,50,40,0.7)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(0, -r - 6); c.lineTo(0, -r); c.stroke();
      }
      if (lv > 0.15) glow(c, 0, 0, r * 4, color, 0.42 * lv);
      clayEllipse(c, 0, 0, r, r * 1.15, mix(color, '#fff3c4', lv * 0.45));
      c.strokeStyle = rgba(darken(color, 0.3), 0.35); c.lineWidth = 0.9;
      for (const k of [-0.5, 0, 0.5]) { c.beginPath(); c.ellipse(0, 0, r * Math.abs(k) + 0.5, r * 1.12, 0, -Math.PI / 2, Math.PI / 2, k < 0); c.stroke(); }
      clay(c, -r * 0.5, -r * 1.25, r, 3, 1.5, '#4a3a3a', { sheen: false, outline: false });
      clay(c, -r * 0.5, r * 1.05, r, 3, 1.5, '#4a3a3a', { sheen: false, outline: false });
      if (lv > 0.15) glow(c, 0, 0, r * 1.2, '#fff6d0', 0.4 * lv);
      this.scaled.set(key + '@' + this.s, im);
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sway);
    ctx.drawImage(im, -R, -R, R * 2, R * 2);
    ctx.restore();
  }

  // A station prop, cached per working state (the flicker of its fire is drawn live on top).
  drawPropCached(ctx, id, x, y, work, night) {
    const P = PROPS[id];
    const w = P.w + 60, h = P.top + 50;
    const ox = w / 2, oy = P.top + 30;
    const state = work > 0.5 ? 1 : 0;
    const key = `prop|${id}|${state}@${this.s}`;
    let im = this.scaled.get(key);
    if (!im) {
      im = document.createElement('canvas');
      im.width = Math.ceil(w * this.s); im.height = Math.ceil(h * this.s);
      const c = im.getContext('2d');
      c.setTransform(this.s, 0, 0, this.s, ox * this.s, oy * this.s);
      drawProp(c, id, 0, 0, { t: 0, work: state, night: 0 });
      this.scaled.set(key, im);
    }
    ctx.drawImage(im, x - ox, y - oy, w, h);
    if (state && P.heat) {
      const [hx, hy, hr, hc] = P.heat;
      glow(ctx, x + hx, y + hy, hr, hc, 0.18 + 0.12 * Math.sin(this.t * 7 + x), 'lighter');
    }
  }

  drawFireflies(ctx, t, n, a) {
    for (let i = 0; i < n; i++) {
      const x = (hash(i * 3.1) * W + Math.sin(t * 0.3 + i) * 40 + t * 3) % W;
      const y = 120 + hash(i * 5.3) * 200 + Math.sin(t * 0.7 + i * 2) * 16;
      const b = (0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.7)) * a;
      if (b < 0.05) continue;
      glow(ctx, x, y, 9, '#e8ff9a', 0.6 * b);
      ctx.fillStyle = `rgba(250,255,200,${b})`;
      ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawFestival(ctx, t, night) {
    const s = { x0: -20, y0: 26, x1: 660, y1: 26, sag: 30, n: 10, paper: true };
    this.drawString(ctx, s, Math.max(night, 0.7), t);
    this.drawFireflies(ctx, t * 1.1 + 7, 16, 0.9);
  }

  drawBunting(ctx, t, left) {
    const cols = ['#ff9fb6', '#ffd36b', '#9fd6f5', '#b7e3a0', '#d8b4fe', '#ffb38a'];
    const a = Math.min(1, left / 1.5);
    ctx.save();
    ctx.globalAlpha = a;
    for (const [x0, x1, y0, sag] of [[-10, 330, 6, 34], [310, 650, 6, 34]]) {
      const pt = (u) => ({ x: x0 + (x1 - x0) * u, y: y0 + Math.sin(u * Math.PI) * sag });
      ctx.strokeStyle = 'rgba(90,60,50,0.7)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k <= 20; k++) { const p = pt(k / 20); if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
      ctx.stroke();
      for (let k = 0; k < 11; k++) {
        const p = pt((k + 0.5) / 11);
        const sw = Math.sin(t * 2.4 + k + x0) * 0.12;
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(sw);
        const c = cols[k % cols.length];
        const g = ctx.createLinearGradient(-8, 0, 8, 0);
        g.addColorStop(0, lighten(c, 0.25)); g.addColorStop(1, darken(c, 0.1));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.lineTo(0, 16); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  drawDecor(ctx, d, night) {
    const a = this.decA[d.def.id];
    const b = a ? a.bounce : 0;
    const id = d.def.sprite;
    let sx = 1, sy = 1, lift = 0;
    if (b > 0) {
      const u = 1 - b;
      sy = 1 + Math.sin(u * Math.PI * 3) * 0.22 * b;
      sx = 1 - Math.sin(u * Math.PI * 3) * 0.12 * b;
      lift = Math.max(0, Math.sin(u * Math.PI)) * 14 * b;
      if (u < 0.15) { sx *= u / 0.15; sy *= u / 0.15; }
    }
    ctx.save();
    if (d.def.id === 'blossom') {
      // a cluster of blossoms along the cherry branches
      for (const [x, y, s] of [[60, 92, 40], [112, 74, 34], [86, 40, 30], [146, 70, 26], [100, 132, 28]]) {
        ctx.save();
        ctx.translate(x, y); ctx.scale(sx, sy); ctx.translate(-x, -y - lift);
        this.sprite(ctx, id, x, y + s / 2, s);
        ctx.restore();
      }
      ctx.restore();
      return;
    }
    if (d.def.id === 'lantern') {
      const sw = Math.sin(this.t * 1.2) * 0.05;
      ctx.translate(d.x, 70); ctx.rotate(sw); ctx.translate(-d.x, -70);
      ctx.strokeStyle = 'rgba(70,50,40,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(d.x, 70); ctx.lineTo(d.x, d.y - d.s * 0.94 + 4); ctx.stroke();
      glow(ctx, d.x, d.y - d.s / 2, 70, '#ff8a5a', 0.35 * Math.max(night, 0.5));
    }
    if (d.z === 'floor' || d.z === 'back') shadow(ctx, d.x, d.y - 1, d.s * 0.45, 6, 0.3);
    else if (d.def.id !== 'picture' && d.def.id !== 'lantern') shadow(ctx, d.x, d.y - 1, d.s * 0.38, 3, 0.3);
    if (d.def.id === 'picture') { // hang on a nail, with a soft wall shadow
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = '#5a3020';
      rr(ctx, d.x - d.s * 0.42 + 3, d.y - d.s * 0.9 + 5, d.s * 0.84, d.s * 0.84, 5); ctx.fill();
      ctx.restore();
    }
    ctx.translate(d.x, d.y); ctx.scale(sx, sy); ctx.translate(-d.x, -d.y - lift);
    this.sprite(ctx, id, d.x, d.y, d.s);
    if (d.def.id === 'candle' && night > 0.1) glow(ctx, d.x, d.y - d.s * 0.86, 30, '#ffcf6b', 0.6 * night * (0.85 + 0.15 * Math.sin(this.t * 11)));
    ctx.restore();
  }

  drawStation(ctx, game, s, night) {
    const id = s.def.id;
    if (!s.built) { drawGhost(ctx, s.x, s.y, ROOMS[s.def.room].theme.trim, 0.9); return; }
    const a = this.sa(id);
    const info = game.stationInfo(id);
    const t = this.t;
    // build pop-in and upgrade bounce
    const bu = ease(a.built);
    let sx = bu < 1 ? 0.4 + 0.6 * bu + Math.sin(bu * Math.PI) * 0.15 : 1;
    let sy = sx;
    if (a.bounce > 0) { const w = Math.sin((1 - a.bounce) * Math.PI * 3) * a.bounce; sy *= 1 + 0.08 * w; sx *= 1 - 0.05 * w; }
    if (info.purring) pool(ctx, s.x, s.y, 80, 18, THEME.purr, 0.55, 'source-over');
    ctx.save();
    ctx.translate(s.x, s.y); ctx.scale(sx, sy); ctx.translate(-s.x, -s.y);
    this.drawPropCached(ctx, id, s.x, s.y, a.work, night);
    // the dish on top
    const P = s.P;
    const dx = s.x + P.dx, top = s.y - P.top + 3;
    const pop = a.pop;
    const ps = 1 + Math.sin(pop * Math.PI) * 0.22;
    const lift = Math.sin(pop * Math.PI) * 8;
    shadow(ctx, dx, top - 1, P.dish * 0.42, 3.5, 0.35);
    ctx.save();
    ctx.translate(dx, top); ctx.scale(ps * (2 - ps * 0.98), ps); ctx.translate(-dx, -top);
    this.sprite(ctx, s.def.sprite, dx, top - lift, P.dish);
    ctx.restore();
    if (a.work > 0.02) this.drawRing(ctx, dx + P.dish / 2 + 6, top - P.dish + 4, info, a.work);
    ctx.restore();
  }

  drawRing(ctx, x, y, info, a) {
    const fast = info.dishTime < 0.6;
    const p = fast ? 1 : info.prog;
    const col = KINDS[info.def.kind]?.color || '#ffb347';
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(255,250,240,0.9)';
    ctx.beginPath(); ctx.arc(x, y, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(120,80,50,0.18)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.strokeStyle = 'rgba(120,80,50,0.15)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = fast ? mix(col, '#ffffff', 0.25 + 0.25 * Math.sin(this.t * 8)) : col;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, 5.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, p)); ctx.stroke();
    ctx.restore();
  }

  drawPurrGlow(ctx, c) {
    const a = Math.min(1, c.cat.purr / 1.5);
    const pulse = 0.85 + 0.15 * Math.sin(this.t * 4);
    pool(ctx, c.x, c.y - 2, 56, 14, THEME.purr, 0.7 * a, 'source-over');
    glow(ctx, c.x, c.y - 36, 62 * pulse, '#ffd27a', 0.4 * a, 'source-over');
  }

  catImg(c) {
    const coatId = CAT_BY_ID[c.cat.id].coat;
    const key = (c.nap ? 'loaf:' : 'coat:') + coatId;
    const src = c.nap ? this.sprites.loaf?.[coatId] : this.sprites.coat?.[coatId];
    return { im: this.img(key, src || this.sprites.img[COATS[coatId].base], CAT_W), coatId };
  }

  drawCat(ctx, c, night) {
    const a = this.ca(c.cat.id);
    const { im, coatId } = this.catImg(c);
    const baseId = COATS[coatId].base;
    const t = this.t + a.phase;
    let sx = 1, sy = 1, lift = 0, tilt = 0;
    if (c.nap) {
      const br = Math.sin(t * 1.4);
      sy = 1 + br * 0.03; sx = 1 - br * 0.012;
    } else {
      // gentle working bob and squash
      const w = Math.sin(t * 5.2);
      sy = 1 + w * 0.025; sx = 1 - w * 0.015;
      tilt = Math.sin(t * 2.6) * 0.02;
      if (c.cat.purr > 0) { sy += Math.sin(t * 16) * 0.008; }
      if (a.hop > 0) {
        const u = 1 - a.hop;
        lift = Math.sin(u * Math.PI) * 9;
        if (u > 0.8) { const q = (u - 0.8) / 0.2; sy *= 1 - Math.sin(q * Math.PI) * 0.08; sx *= 1 + Math.sin(q * Math.PI) * 0.05; }
      }
    }
    if (a.squish > 0) {
      const u = 1 - a.squish;
      const w = Math.sin(u * Math.PI * 2.5) * a.squish;
      sy *= 1 - 0.14 * w; sx *= 1 + 0.1 * w;
    }
    if (a.appear > 0) { const u = ease(1 - a.appear); sx *= 0.5 + 0.5 * u; sy *= 0.5 + 0.5 * u; }
    if (c.scale) { sx *= c.scale; sy *= c.scale; }
    // contact shadow
    shadow(ctx, c.x + (c.nap ? 4 : 2), c.y, (c.nap ? 50 : 44) * (1 - lift / 40) * (c.scale || 1), c.nap ? 7 : 6.5, c.onDecor ? 0.22 : 0.34);
    const h = CAT_W * im.height / im.width;
    const top = c.y - (CAT_GEO.feet / CAT_GEO.size) * h;
    ctx.save();
    ctx.translate(c.x, c.y - lift);
    ctx.rotate(tilt);
    ctx.scale(sx, sy);
    ctx.translate(-c.x, -c.y);
    drawSprite(ctx, im, baseId, c.x - CAT_W / 2, c.nap ? top + (CAT_GEO.feet - CAT_GEO.loafCut) * CAT_S : top, CAT_W, h, c.want);
    // the hat on its head
    if (c.cat.hat && HAT_BY_ID[c.cat.hat]) this.drawHat(ctx, c, baseId, top + (c.nap ? (CAT_GEO.feet - CAT_GEO.loafCut) * CAT_S : 0));
    ctx.restore();
  }

  drawHat(ctx, c, baseId, top) {
    const hat = HAT_BY_ID[c.cat.hat];
    const fit = HAT_FIT[hat.id] || { w: 36, dx: 0, dy: 6, rot: 0 };
    const flip = mustFlip(facingOf(baseId), c.want);
    const dir = flip ? -1 : 1; // +1: the cat looks left (as drawn)
    const k = CAT_W / 90;
    const hx = c.x + (CAT_GEO.head.x - CAT_GEO.size / 2) * CAT_S * dir + fit.dx * k * dir;
    const hy = top + CAT_GEO.head.y * CAT_S + fit.dy * k;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(fit.rot * dir);
    if (flip) ctx.scale(-1, 1);
    this.sprite(ctx, hat.sprite, 0, 0, fit.w * k);
    ctx.restore();
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      if (p.age < 0) continue;
      const u = p.age / p.max;
      const fade = u < 0.15 ? u / 0.15 : 1 - Math.max(0, (u - 0.6) / 0.4);
      switch (p.kind) {
        case 'steam': {
          const r = p.size * (0.8 + u * 1.5);
          glow(ctx, p.x + Math.sin(p.age * 2 + p.size) * 4, p.y, r, '#ffffff', 0.42 * fade, 'source-over');
          break;
        }
        case 'puff': {
          const r = p.size * (1 + u);
          ctx.fillStyle = `rgba(255,246,232,${0.7 * fade})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case 'ember':
          ctx.fillStyle = `rgba(255,170,80,${fade})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
          break;
        case 'spark':
          sparkle(ctx, p.x, p.y, p.size * (1 - u * 0.4), p.color || '#fff3b0', fade);
          break;
        case 'heart': case 'icon': {
          const id = p.kind === 'heart' ? 'heart' : p.img;
          const s = p.size * (u < 0.2 ? 0.6 + u * 2 : 1);
          ctx.save();
          ctx.globalAlpha = fade;
          ctx.translate(p.x + Math.sin(p.age * 4 + p.size) * 3, p.y);
          ctx.rotate(p.rot * 0.5);
          this.sprite(ctx, id, 0, s / 2, s);
          ctx.restore();
          break;
        }
        case 'note':
          ctx.save();
          ctx.globalAlpha = fade;
          note(ctx, p.x, p.y, p.size, p.color);
          ctx.restore();
          break;
        case 'z':
          ctx.save();
          ctx.globalAlpha = fade * 0.9;
          ctx.font = `800 ${Math.round(p.size + u * 6)}px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineJoin = 'round';
          ctx.strokeText('z', p.x, p.y);
          ctx.fillStyle = '#7a86c8';
          ctx.fillText('z', p.x, p.y);
          ctx.restore();
          break;
        case 'confetti':
          ctx.save();
          ctx.globalAlpha = Math.min(1, (1 - u) * 3);
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2 * (0.4 + Math.abs(Math.sin(p.age * 6))));
          ctx.restore();
          break;
        default: break;
      }
    }
  }

  drawFloaters(ctx) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const f of this.floaters) {
      const u = f.age / 1.3;
      const y = f.y - ease(Math.min(1, u * 1.4)) * 26;
      const a = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
      const sc = (u < 0.12 ? 0.6 + u / 0.12 * 0.4 : 1) * (1 + f.bump * 0.15);
      const text = '+' + fmt(f.coins);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(f.x, y);
      ctx.scale(sc, sc);
      ctx.font = `800 15px ${FONT}`;
      const tw = ctx.measureText(text).width;
      const x0 = -(tw + 18) / 2;
      this.sprite(ctx, 'coin', x0 + 7, 8, 15);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#6b3f22';
      ctx.strokeText(text, x0 + 17, 1);
      ctx.fillStyle = '#fff3c4';
      ctx.fillText(text, x0 + 17, 1);
      ctx.restore();
    }
    ctx.restore();
  }

  birdPos(game) {
    const b = game.bird && game.bird.active;
    if (!b) return null;
    const u = clamp01(1 - b.ttl / RULES.birdStay);
    const span = W + 140;
    const x = b.dir > 0 ? -70 + u * span : W + 70 - u * span;
    const y = 54 + b.y * 110 + Math.sin(this.t * 2.6) * 9;
    return { x, y, dir: b.dir };
  }

  drawBird(ctx, game) {
    const p = this.birdPos(game);
    if (!p) return;
    this.lastBird = p;
    const flap = Math.sin(this.t * 16);
    const want = p.dir > 0 ? 'right' : 'left';
    // the gift dangles on a string
    const sw = Math.sin(this.t * 3.1) * 0.25;
    const gx = p.x - p.dir * 4 + Math.sin(sw) * 26, gy = p.y + 16 + Math.cos(sw) * 26;
    ctx.save();
    ctx.strokeStyle = 'rgba(120,70,50,0.8)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(p.x - p.dir * 4, p.y + 14); ctx.lineTo(gx, gy - 8); ctx.stroke();
    glow(ctx, gx, gy, 30, '#fff1a8', 0.35 + 0.15 * Math.sin(this.t * 5), 'source-over');
    ctx.translate(gx, gy); ctx.rotate(sw * 0.6);
    this.sprite(ctx, 'gift', 0, 13, 28);
    ctx.restore();
    ctx.save();
    ctx.translate(p.x, p.y + 20);
    ctx.scale(1 + flap * 0.04, 1 - flap * 0.1);
    ctx.rotate(p.dir * 0.08);
    this.sprite(ctx, 'bird', 0, 0, 52, want);
    ctx.restore();
    if (Math.random() < 0.15) this.add({ kind: 'spark', x: p.x - p.dir * 20, y: p.y + (Math.random() - 0.5) * 20, vx: -p.dir * 20, vy: 5, life: 0.6, size: 2.5, color: '#fff6c8' });
  }

  // ---------- hit testing (canvas CSS pixels) ----------
  hit(x, y, game) {
    const p = this.toLogical(x, y);
    const b = this.birdPos(game);
    if (b && Math.hypot(p.x - Math.max(6, Math.min(W - 6, b.x)), p.y - (b.y + 18)) < 46) return { type: 'bird' };
    if (b && Math.hypot(p.x - b.x, p.y - (b.y + 18)) < 46) return { type: 'bird' };
    if (this.view >= game.rooms) return null;
    const lay = this.layout(game);
    // front-most first
    const cats = lay.cats.slice().sort((a, b2) => b2.y - a.y);
    for (const c of cats) {
      const r = this.catBox(c);
      if (p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1) return { type: 'cat', cat: c.cat.id };
    }
    for (const s of lay.stations) {
      if (!s.built) continue;
      if (Math.abs(p.x - s.x) <= s.P.w / 2 + 4 && p.y <= s.y + 6 && p.y >= s.y - s.P.top - s.P.dish) return { type: 'station', station: s.def.id };
    }
    return null;
  }

  catBox(c) {
    const pad = 8, k = (CAT_W / 90) * (c.scale || 1);
    if (c.nap) return { x0: c.x - 46 * k - pad, x1: c.x + 46 * k + pad, y0: c.y - 58 * k - pad, y1: c.y + pad };
    return { x0: c.x - 44 * k - pad, x1: c.x + 44 * k + pad, y0: c.y - 80 * k - pad, y1: c.y + pad };
  }

  catPoint(catId, game) {
    if (this.view >= game.rooms) return null;
    const c = this.layout(game).cats.find((q) => q.cat.id === catId);
    if (!c) return null;
    const k = (CAT_W / 90) * (c.scale || 1);
    // the body centre, or the nearest point of the cat that no other cat (or the bird) covers
    const cands = [[0, c.nap ? 24 : 36]];
    for (const dy of [30, 44, 18, 56]) for (const dx of [0, -20, 20, -34, 34]) cands.push([dx, dy]);
    for (const [dx, dy] of cands) {
      const p = this.toCss(c.x + dx * k, c.y - dy * k * (c.nap ? 0.6 : 1));
      const h = this.hit(p.x, p.y, game);
      if (h && h.type === 'cat' && h.cat === catId) return p;
    }
    return this.toCss(c.x, c.y - (c.nap ? 24 : 36) * k);
  }

  birdPoint(game) {
    const b = this.birdPos(game);
    if (!b) return null;
    const x = Math.max(6, Math.min(W - 6, b.x));
    return this.toCss(x, b.y + 18);
  }
}
