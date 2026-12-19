// Kettle Cats rules. Pure and runnable in Node: no DOM, no timers, no Math.random.
// The page calls step(dt) every frame and the actions below on clicks; it reads
// events with drain() to play sounds and effects. See docs/ARCHITECTURE.md.
import {
  RULES, ROOMS, STATIONS, CATS, DECOR, HATS, GIFTS,
  STATION_BY_ID, CAT_BY_ID, DECOR_BY_ID, HAT_BY_ID,
} from './data.js';

const SAVE_VERSION = 1;

// mulberry32 with its state kept in the save.
function rngNext(g) {
  g.rs = (g.rs + 0x6d2b79f5) | 0;
  let t = Math.imul(g.rs ^ (g.rs >>> 15), 1 | g.rs);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Upgrade costs start from the build cost (or `upBase` when set, e.g. the free first station).
export function upgradeBase(s) { return s.upBase || (s.cost > 0 ? s.cost : 5); }

// Coins for k levels starting at level L (level 0 -> 1 is the build).
export function levelsCost(s, L, k) {
  const g = RULES.upgradeGrowth;
  return upgradeBase(s) * g ** L * (g ** k - 1) / (g - 1);
}

export function friendLevel(pets) {
  let lv = 0;
  for (const need of RULES.friendLevels) if (pets >= need) lv++;
  return lv;
}

export function milestonesReached(level) {
  let n = 0;
  for (const m of RULES.milestones) if (level >= m) n++;
  return n;
}

export function nextMilestone(level) {
  return RULES.milestones.find((m) => m > level) ?? null;
}

export class Game {
  constructor(seed = 1) {
    this.rs = (seed >>> 0) || 1;
    this.seed = seed;
    this.time = 0; // seconds played (not counting away time)
    this.coins = RULES.startCoins;
    this.hearts = 0;
    this.lifetimeCoins = 0;
    this.lifetimeHearts = 0;
    this.rooms = 1; // rooms open (1..4)
    this.stations = {};
    for (const s of STATIONS) this.stations[s.id] = { level: 0, prog: 0 };
    this.stations[STATIONS[0].id].level = 1;
    this.cats = [];
    // The door: Mochi first, the rest in a seeded order.
    const rest = CATS.slice(1).map((c) => c.id);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rngNext(this) * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    this.door = rest;
    this.addCat(CATS[0].id, STATIONS[0].id);
    this.decor = [];
    this.hats = {}; // hatId -> catId or null (owned)
    this.bird = { next: this.birdDelay() * 0.5, active: null };
    this.party = 0;
    this.festival = false;
    this.festivalTime = 0;
    this.stats = { pets: 0, birds: 0, dishes: 0, away: 0 };
    this.events = [];
  }

  // ---------- helpers ----------
  emit(e) { this.events.push(e); }
  drain() { const e = this.events; this.events = []; return e; }
  rand() { return rngNext(this); }
  birdDelay() { return RULES.birdMin + this.rand() * (RULES.birdMax - RULES.birdMin); }

  addCat(id, station = null) {
    const cat = { id, station: null, pets: 0, hat: null, purr: 0, cd: 0, purrT: RULES.purrHeartEvery * (0.4 + 0.6 * this.rand()) };
    this.cats.push(cat);
    if (station) cat.station = station;
    return cat;
  }

  cat(id) { return this.cats.find((c) => c.id === id) || null; }
  catOn(stationId) { return this.cats.find((c) => c.station === stationId) || null; }
  isBuilt(stationId) { return this.stations[stationId].level > 0; }
  roomOpen(i) { return i < this.rooms; }

  // ---------- numbers ----------
  cozy() {
    let c = 0;
    for (const id of this.decor) c += DECOR_BY_ID[id].cozy;
    c += this.cats.filter((k) => !k.station).length * RULES.loungeCozy;
    return c;
  }
  cozyMult() { return 1 + this.cozy() * RULES.cozyPer; }

  // How much faster/richer a cat makes its station (favourite, friendship, hat).
  catMult(cat, stationId) {
    if (!cat) return 0;
    const def = CAT_BY_ID[cat.id];
    let m = 1;
    const st = STATION_BY_ID[stationId];
    if (st && def.fav === st.kind) m *= RULES.favMult;
    m *= 1 + RULES.friendPerLevel * friendLevel(cat.pets);
    if (cat.hat) m *= 1 + HAT_BY_ID[cat.hat].bonus;
    return m;
  }

  // boosts=false leaves out purring and the tea party (used for offline earnings).
  stationInfo(id, boosts = true) {
    const def = STATION_BY_ID[id];
    const st = this.stations[id];
    const cat = this.catOn(id);
    const level = st.level;
    const speed = 2 ** milestonesReached(level);
    const raw = def.time / speed;
    const dishTime = Math.max(RULES.minTime, raw);
    const overflow = raw < RULES.minTime ? RULES.minTime / raw : 1; // speed past the cap turns into value
    const purring = boosts && cat && cat.purr > 0;
    let mult = this.catMult(cat, id) * this.cozyMult() * overflow;
    if (purring) mult *= RULES.purrMult;
    if (boosts && this.party > 0) mult *= RULES.partyMult;
    const dishValue = def.value * level * mult;
    const working = level > 0 && !!cat;
    return {
      def, level, built: level > 0, cat, working, purring: !!purring,
      dishTime, dishValue, rate: working ? dishValue / dishTime : 0,
      prog: st.prog, speed, nextMilestone: nextMilestone(level),
    };
  }

  // Coins/s of a station at a level with a x1 cat, no boosts (cozy included). Used to rank stations.
  stationBase(id, level = this.stations[id].level) {
    const def = STATION_BY_ID[id];
    return def.value * level * 2 ** milestonesReached(level) / def.time * this.cozyMult();
  }

  rate(boosts = true) {
    let r = 0;
    for (const s of STATIONS) r += this.stationInfo(s.id, boosts).rate;
    return r;
  }

  // ---------- time ----------
  step(dt) {
    if (!(dt > 0)) return; // also ignores NaN
    // Long steps (fast-forward) are cut into 1 s pieces so boosts end on time.
    while (dt > 1) { this.stepOnce(1); dt -= 1; }
    this.stepOnce(dt);
  }

  stepOnce(dt) {
    this.time += dt;
    for (const s of STATIONS) {
      const info = this.stationInfo(s.id);
      if (!info.working) continue;
      const st = this.stations[s.id];
      st.prog += dt / info.dishTime;
      if (st.prog >= 1) {
        const n = Math.floor(st.prog);
        st.prog -= n;
        const coins = info.dishValue * n;
        this.earn(coins);
        this.stats.dishes += n;
        this.emit({ type: 'dish', station: s.id, coins, count: n });
      }
    }
    for (const cat of this.cats) {
      if (cat.purr > 0) cat.purr = Math.max(0, cat.purr - dt);
      if (cat.cd > 0) cat.cd = Math.max(0, cat.cd - dt);
      cat.purrT -= dt;
      if (cat.purrT <= 0) {
        cat.purrT += RULES.purrHeartEvery;
        this.gainHearts(1);
        this.emit({ type: 'purrHeart', cat: cat.id });
      }
    }
    if (this.party > 0) {
      this.party = Math.max(0, this.party - dt);
      if (this.party === 0) this.emit({ type: 'partyEnd' });
    }
    // The gift bird.
    const b = this.bird;
    if (b.active) {
      b.active.ttl -= dt;
      if (b.active.ttl <= 0) { b.active = null; b.next = this.birdDelay(); this.emit({ type: 'birdGone' }); }
    } else {
      b.next -= dt;
      if (b.next <= 0) {
        b.active = { ttl: RULES.birdStay, dir: this.rand() < 0.5 ? 1 : -1, y: this.rand() };
        this.emit({ type: 'bird', dir: b.active.dir });
      }
    }
    this.checkFestival();
  }

  earn(coins) { this.coins += coins; this.lifetimeCoins += coins; }
  gainHearts(n) { this.hearts += n; this.lifetimeHearts += n; }

  // ---------- actions (each returns true when it happened) ----------
  pet(catId) {
    const cat = this.cat(catId);
    if (!cat || cat.cd > 0) return false;
    const before = friendLevel(cat.pets);
    cat.pets++;
    cat.cd = RULES.petCooldown;
    cat.purr = RULES.purrTime;
    this.gainHearts(RULES.petHearts);
    this.stats.pets++;
    this.emit({ type: 'pet', cat: catId, hearts: RULES.petHearts, station: cat.station });
    const after = friendLevel(cat.pets);
    if (after > before) this.emit({ type: 'friend', cat: catId, level: after });
    return true;
  }

  upgradeCost(id, n = 1) {
    const def = STATION_BY_ID[id];
    if (!def) return { n: 0, cost: Infinity };
    const L = this.stations[id].level;
    if (L === 0) return { n: 0, cost: Infinity };
    if (n === 'max') {
      let k = 0;
      while (k < 1000 && levelsCost(def, L, k + 1) <= this.coins) k++;
      k = Math.max(1, k);
      return { n: k, cost: levelsCost(def, L, k) };
    }
    n = Math.max(1, Math.floor(Number(n)) || 1);
    return { n, cost: levelsCost(def, L, n) };
  }

  canUpgrade(id, n = 1) {
    if (!STATION_BY_ID[id] || !this.isBuilt(id)) return false;
    return this.upgradeCost(id, n).cost <= this.coins;
  }

  upgrade(id, n = 1) {
    if (!STATION_BY_ID[id] || !this.isBuilt(id)) return false;
    const { n: k, cost } = this.upgradeCost(id, n);
    if (cost > this.coins) return false;
    const st = this.stations[id];
    const before = milestonesReached(st.level);
    this.coins -= cost;
    st.level += k;
    this.emit({ type: 'upgrade', station: id, level: st.level, count: k });
    const after = milestonesReached(st.level);
    if (after > before) this.emit({ type: 'milestone', station: id, level: RULES.milestones[after - 1], speed: 2 ** after });
    this.checkFestival();
    return true;
  }

  buildCost(id) { return STATION_BY_ID[id] ? STATION_BY_ID[id].cost : Infinity; }
  canBuild(id) {
    const def = STATION_BY_ID[id];
    return !!def && this.roomOpen(def.room) && !this.isBuilt(id) && this.coins >= def.cost;
  }

  build(id) {
    if (!this.canBuild(id)) return false;
    const def = STATION_BY_ID[id];
    this.coins -= def.cost;
    this.place(id);
    return true;
  }

  // A new station starts at level 1, and a lounging cat walks over (one that loves its dish first).
  place(id) {
    this.stations[id].level = 1;
    this.stations[id].prog = 0;
    this.emit({ type: 'build', station: id });
    // A lounging cat walks over: the one that loves this kind of dish first.
    const idle = this.cats.filter((c) => !c.station);
    if (idle.length) {
      idle.sort((a, b) => this.catMult(b, id) - this.catMult(a, id));
      this.assign(idle[0].id, id);
    }
  }

  adoptCost() { return RULES.adoptBase * RULES.adoptGrowth ** (this.cats.length - 1); }
  nextAtDoor() { return this.door[0] || null; }
  canAdopt() { return this.door.length > 0 && this.coins >= this.adoptCost(); }

  adopt() {
    if (!this.canAdopt()) return false;
    this.coins -= this.adoptCost();
    const id = this.door.shift();
    const cat = this.addCat(id);
    this.emit({ type: 'adopt', cat: id });
    // Straight to the free station where it earns most, if any.
    const free = STATIONS.filter((s) => this.isBuilt(s.id) && !this.catOn(s.id));
    if (free.length) {
      const earn = (s) => this.catMult(cat, s.id) * this.stationBase(s.id);
      free.sort((a, b) => earn(b) - earn(a));
      this.assign(id, free[0].id);
    }
    return true;
  }

  // Put a cat on a station (or null to lounge). A cat already there swaps places.
  assign(catId, stationId) {
    const cat = this.cat(catId);
    if (!cat) return false;
    stationId = stationId || null;
    if (stationId && (!STATION_BY_ID[stationId] || !this.isBuilt(stationId))) return false;
    if (cat.station === stationId) return false;
    const other = stationId ? this.catOn(stationId) : null;
    const from = cat.station;
    if (other) other.station = from;
    cat.station = stationId;
    this.emit({ type: 'assign', cat: catId, station: stationId, swapped: other ? other.id : null });
    return true;
  }

  roomCost(i) { return ROOMS[i] ? ROOMS[i].cost : Infinity; }
  canUnlockRoom(i) { return i === this.rooms && i < ROOMS.length && this.coins >= ROOMS[i].cost; }

  unlockRoom(i) {
    if (!this.canUnlockRoom(i)) return false;
    this.coins -= ROOMS[i].cost;
    this.rooms++;
    this.emit({ type: 'room', room: i });
    // A room comes with its first station (cost 0) already built.
    for (const s of STATIONS) if (s.room === i && s.cost === 0 && !this.isBuilt(s.id)) this.place(s.id);
    return true;
  }

  canBuyDecor(id) {
    const d = DECOR_BY_ID[id];
    return !!d && this.roomOpen(d.room) && !this.decor.includes(id) && this.hearts >= d.hearts;
  }

  buyDecor(id) {
    if (!this.canBuyDecor(id)) return false;
    const d = DECOR_BY_ID[id];
    this.hearts -= d.hearts;
    this.decor.push(id);
    this.emit({ type: 'decor', item: id, room: d.room });
    return true;
  }

  canBuyHat(id) { const h = HAT_BY_ID[id]; return !!h && !(id in this.hats) && this.hearts >= h.hearts; }

  buyHat(id) {
    if (!this.canBuyHat(id)) return false;
    this.hearts -= HAT_BY_ID[id].hearts;
    this.hats[id] = null;
    this.emit({ type: 'hat', hat: id });
    return true;
  }

  // Put an owned hat on a cat (catId null takes it off). A cat wears one hat.
  wearHat(hatId, catId) {
    if (!(hatId in this.hats)) return false;
    catId = catId || null;
    if (catId && !this.cat(catId)) return false;
    if (this.hats[hatId] === catId) return false;
    const prev = this.hats[hatId];
    if (prev) { const p = this.cat(prev); if (p) p.hat = null; }
    this.hats[hatId] = null;
    if (catId) {
      const cat = this.cat(catId);
      if (cat.hat) this.hats[cat.hat] = null;
      cat.hat = hatId;
      this.hats[hatId] = catId;
    }
    this.emit({ type: 'wear', hat: hatId, cat: catId });
    return true;
  }

  catchBird() {
    if (!this.bird.active) return null;
    this.bird.active = null;
    this.bird.next = this.birdDelay();
    this.stats.birds++;
    let roll = this.rand() * GIFTS.reduce((a, g) => a + g.weight, 0);
    let kind = GIFTS[0].kind;
    for (const g of GIFTS) { roll -= g.weight; if (roll < 0) { kind = g.kind; break; } }
    let amount = 0;
    if (kind === 'coins') {
      amount = Math.max(RULES.giftMinCoins, this.rate(false) * RULES.giftIncomeSecs);
      this.earn(amount);
    } else if (kind === 'hearts') {
      const [lo, hi] = RULES.giftHearts;
      amount = lo + Math.floor(this.rand() * (hi - lo + 1));
      this.gainHearts(amount);
    } else {
      amount = RULES.partyTime;
      this.party = RULES.partyTime;
    }
    const gift = { kind, amount };
    this.emit({ type: 'gift', ...gift });
    return gift;
  }

  checkFestival() {
    if (this.festival) return;
    if (this.rooms >= ROOMS.length && this.stations[RULES.festivalStation].level >= RULES.festivalLevel) {
      this.festival = true;
      this.festivalTime = this.time;
      this.emit({ type: 'festival' });
    }
  }

  // The next thing to aim for, for the goal bar.
  goal() {
    if (this.rooms < ROOMS.length) {
      const r = ROOMS[this.rooms];
      return { kind: 'room', room: this.rooms, text: `Open the ${r.name}`, have: this.coins, need: r.cost };
    }
    const id = RULES.festivalStation;
    if (!this.isBuilt(id)) return { kind: 'build', station: id, text: `Build the ${STATION_BY_ID[id].name}`, have: this.coins, need: STATION_BY_ID[id].cost };
    if (!this.festival) return { kind: 'festival', station: id, text: `Mooncake Oven to level ${RULES.festivalLevel} for the Moon Festival`, have: this.stations[id].level, need: RULES.festivalLevel };
    return { kind: 'done', text: 'The Moon Festival was a success! Keep the kettle singing.', have: 1, need: 1 };
  }

  // ---------- offline ----------
  // Earnings for time away (seconds). Applies them and returns a summary.
  applyOffline(sec) {
    const s = Math.min(Math.max(0, Number(sec) || 0), RULES.offlineCap);
    const coins = this.rate(false) * s * RULES.offlineRate;
    const hearts = Math.floor(this.cats.length * s / RULES.purrHeartEvery * RULES.offlineRate);
    this.earn(coins);
    this.gainHearts(hearts);
    this.stats.away += s;
    return { seconds: s, capped: sec > RULES.offlineCap, coins, hearts };
  }

  // ---------- save ----------
  toJSON() {
    return {
      v: SAVE_VERSION, seed: this.seed, rs: this.rs, time: this.time,
      coins: this.coins, hearts: this.hearts, lifetimeCoins: this.lifetimeCoins, lifetimeHearts: this.lifetimeHearts,
      rooms: this.rooms,
      stations: Object.fromEntries(Object.entries(this.stations).map(([id, st]) => [id, { level: st.level, prog: st.prog }])),
      cats: this.cats.map((c) => ({ id: c.id, station: c.station, pets: c.pets, hat: c.hat, purr: c.purr, cd: c.cd, purrT: c.purrT })),
      door: this.door.slice(), decor: this.decor.slice(), hats: { ...this.hats },
      bird: { next: this.bird.next, active: this.bird.active ? { ...this.bird.active } : null },
      party: this.party, festival: this.festival, festivalTime: this.festivalTime, stats: { ...this.stats },
    };
  }

  // Rebuilds a game from toJSON() output. Unknown or missing fields fall back to a new game's values.
  static fromJSON(o) {
    if (!o || typeof o !== 'object' || !o.v) throw new Error('not a Kettle Cats save');
    const g = new Game(o.seed || 1);
    const num = (x, d) => (Number.isFinite(x) ? x : d);
    g.rs = num(o.rs, g.rs) | 0;
    g.time = num(o.time, 0);
    g.coins = num(o.coins, 0);
    g.hearts = num(o.hearts, 0);
    g.lifetimeCoins = num(o.lifetimeCoins, g.coins);
    g.lifetimeHearts = num(o.lifetimeHearts, g.hearts);
    g.rooms = Math.min(ROOMS.length, Math.max(1, Math.floor(num(o.rooms, 1))));
    for (const s of STATIONS) {
      const st = o.stations && o.stations[s.id];
      if (st) g.stations[s.id] = { level: Math.max(0, Math.floor(num(st.level, 0))), prog: Math.min(0.999, Math.max(0, num(st.prog, 0))) };
    }
    for (const s of STATIONS) if (s.cost === 0 && s.room < g.rooms && !g.isBuilt(s.id)) g.stations[s.id].level = 1;
    if (Array.isArray(o.cats)) {
      const ids = new Set();
      const cats = o.cats.filter((c) => c && CAT_BY_ID[c.id] && !ids.has(c.id) && ids.add(c.id)).map((c) => ({
        id: c.id, station: c.station && STATION_BY_ID[c.station] ? c.station : null, pets: Math.max(0, Math.floor(num(c.pets, 0))),
        hat: c.hat && HAT_BY_ID[c.hat] ? c.hat : null,
        purr: Math.min(RULES.purrTime, Math.max(0, num(c.purr, 0))), cd: Math.min(RULES.petCooldown, Math.max(0, num(c.cd, 0))),
        purrT: Math.min(RULES.purrHeartEvery, Math.max(0, num(c.purrT, RULES.purrHeartEvery))),
      }));
      if (cats.length) g.cats = cats;
    }
    const have = new Set(g.cats.map((c) => c.id));
    g.door = Array.isArray(o.door) ? o.door.filter((id) => CAT_BY_ID[id] && !have.has(id)) : g.door.filter((id) => !have.has(id));
    for (const c of CATS) if (!have.has(c.id) && !g.door.includes(c.id)) g.door.push(c.id);
    g.decor = Array.isArray(o.decor) ? o.decor.filter((id) => DECOR_BY_ID[id]) : [];
    g.hats = {};
    if (o.hats && typeof o.hats === 'object') for (const [h, c] of Object.entries(o.hats)) if (HAT_BY_ID[h]) g.hats[h] = c && have.has(c) ? c : null;
    // A hat and its wearer must agree both ways.
    for (const c of g.cats) if (c.hat && g.hats[c.hat] !== c.id) c.hat = null;
    for (const h of Object.keys(g.hats)) if (g.hats[h] && g.cat(g.hats[h]).hat !== h) g.hats[h] = null;
    // One cat per station.
    const seen = new Set();
    for (const c of g.cats) { if (c.station && (seen.has(c.station) || !g.isBuilt(c.station))) c.station = null; if (c.station) seen.add(c.station); }
    const a = o.bird && o.bird.active;
    const active = a && Number.isFinite(a.ttl) && a.ttl > 0
      ? { ttl: Math.min(RULES.birdStay, a.ttl), dir: a.dir === -1 ? -1 : 1, y: Math.min(1, Math.max(0, num(a.y, 0.5))) } : null;
    g.bird = { next: active ? num(o.bird.next, 0) : Math.max(1, num(o.bird && o.bird.next, RULES.birdMin)), active };
    g.party = Math.min(RULES.partyTime, Math.max(0, num(o.party, 0)));
    g.festival = !!o.festival;
    g.festivalTime = num(o.festivalTime, 0);
    if (o.stats && typeof o.stats === 'object') for (const k of Object.keys(g.stats)) g.stats[k] = num(o.stats[k], g.stats[k]);
    g.events = [];
    return g;
  }
}

export { SAVE_VERSION, DECOR, HATS, ROOMS, STATIONS };
