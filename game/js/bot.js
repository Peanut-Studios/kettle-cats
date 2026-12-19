// Playtest bot: plays Kettle Cats the way a sensible person would, one click at a time.
// Used by tests/playtest.mjs (on a Game in Node) and tests/smoke.mjs (real clicks in a browser),
// so it imports nothing Node-only. decide(game) returns one action or null; call it until null.
//
// Pacing: a person pets at most one cat every 1.5 to 2 s, needs a moment to switch rooms, and
// reacts to the bird after 0.8 to 2.5 s. The bot keeps that clock on game.time.
// Spending: a new room is opened as soon as it is affordable (and saved for when it is close);
// otherwise the purchase with the best "wait + payback" goes first. Hearts go to the decor or
// hat that adds the most income per heart; hats go on the top earners; cats are swapped onto
// the stations they love. A hands-off bot (attentive = false) never pets or catches the bird.
import { RULES, STATIONS, ROOMS, DECOR, HATS, STATION_BY_ID, HAT_BY_ID } from './data.js';
import { levelsCost, nextMilestone } from './logic.js';
import { makeRng } from './rng.js';

const PET_GAP = [1.5, 2.0]; // s between two pets
const VIEW_SWITCH = 0.8; // s to switch the room on view before petting there
const BIRD_REACT = [0.8, 2.5]; // s from the bird showing up to the click
const SAVE_ROOM = 120; // save for the next room when it is this many seconds of income away
const SAVE_FESTIVAL = 150; // same for the last Mooncake Oven levels

// Coins/s of station id at level L worked by cat (boosts off).
function rateAt(g, id, L, cat) {
  if (!cat || L <= 0) return 0;
  return g.stationBase(id, L) * g.catMult(cat, id);
}

export class Bot {
  constructor({ seed = 1, attentive = true } = {}) {
    this.rng = makeRng(seed);
    this.attentive = attentive;
    this.hand = 0; // game.time when the hand is free for the next pet
    this.view = 0; // the room this player looks at
    this.birdSeen = null;
    this.birdAt = 0;
    this.sortKey = '';
    this.sortMoves = 0;
    this.sortAt = 0;
  }

  decide(g) {
    if (this.hand - g.time > 10) { this.hand = g.time; this.sortAt = 0; } // a loaded save or a new game
    return this.care(g) || this.arrange(g) || this.spendHearts(g) || this.spendCoins(g) || null;
  }

  between([lo, hi]) { return lo + (hi - lo) * this.rng.next(); }

  // ---------- petting and the bird (attentive players only) ----------
  care(g) {
    if (!this.attentive) return null;
    const b = g.bird.active;
    if (b) {
      if (this.birdSeen !== b) { this.birdSeen = b; this.birdAt = g.time + this.between(BIRD_REACT); }
      if (g.time >= this.birdAt) {
        this.hand = Math.max(this.hand, g.time + 0.5);
        return { type: 'bird' };
      }
    }
    if (g.time < this.hand) return null;
    // Cats at work that are not purring and can be petted: the ones in view first, best earner first.
    const ready = g.cats.filter((c) => c.station && c.cd <= 0 && c.purr <= 0);
    if (!ready.length) return null;
    const roomOf = (c) => STATION_BY_ID[c.station].room;
    const score = (c) => g.stationBase(c.station) * g.catMult(c, c.station);
    const here = ready.filter((c) => roomOf(c) === this.view);
    const pool = here.length ? here : ready;
    pool.sort((a, b) => score(b) - score(a));
    const cat = pool[0];
    if (roomOf(cat) !== this.view) { // switch tabs first, pet on a later call
      this.view = roomOf(cat);
      this.hand = g.time + VIEW_SWITCH;
      return null;
    }
    this.hand = g.time + this.between(PET_GAP);
    return { type: 'pet', cat: cat.id, room: this.view };
  }

  // ---------- cats and hats (free moves) ----------
  arrange(g) {
    // Re-think when something changed (and every half minute, as levels change), at most a few moves each time.
    const key = `${g.cats.length}|${STATIONS.map((s) => (g.stations[s.id].level > 0 ? 1 : 0)).join('')}|${Object.keys(g.hats).join()}`;
    if (key !== this.sortKey || g.time >= this.sortAt) { this.sortKey = key; this.sortMoves = 0; this.sortAt = g.time + 30; }
    if (this.sortMoves >= 12) return null;
    const act = this.bestSwap(g) || this.bestHat(g);
    this.sortMoves = act ? this.sortMoves + 1 : 99; // nothing to improve until something changes
    return act;
  }

  // A move onto a free station or a swap that raises income by over 1%.
  bestSwap(g) {
    const built = STATIONS.filter((s) => g.stations[s.id].level > 0).map((s) => s.id);
    const base = {};
    for (const id of built) base[id] = g.stationBase(id);
    const put = (c, id) => (id ? base[id] * g.catMult(c, id) : 0);
    let best = null; let bestGain = 0;
    for (const id of built) {
      if (g.catOn(id)) continue;
      for (const c of g.cats) {
        const gain = put(c, id) - put(c, c.station);
        if (gain > bestGain) { bestGain = gain; best = { type: 'assign', cat: c.id, station: id }; }
      }
    }
    for (const a of g.cats) {
      if (!a.station) continue;
      for (const b of g.cats) {
        if (b === a || b.station === a.station) continue;
        const gain = put(b, a.station) + put(a, b.station) - put(a, a.station) - put(b, b.station);
        if (gain > bestGain) { bestGain = gain; best = { type: 'assign', cat: b.id, station: a.station }; }
      }
    }
    return best && bestGain > g.rate(false) * 0.01 ? best : null;
  }

  // The best hats on the cats at the best-earning stations.
  bestHat(g) {
    const owned = HATS.filter((h) => h.id in g.hats).sort((a, b) => b.bonus - a.bonus);
    if (!owned.length) return null;
    const noHat = (c) => g.stationBase(c.station) * g.catMult(c, c.station) / (c.hat ? 1 + HAT_BY_ID[c.hat].bonus : 1);
    const workers = g.cats.filter((c) => c.station).sort((a, b) => noHat(b) - noHat(a));
    for (let i = 0; i < owned.length && i < workers.length; i++) {
      if (g.hats[owned[i].id] !== workers[i].id) return { type: 'wear', hat: owned[i].id, cat: workers[i].id };
    }
    return null;
  }

  // ---------- hearts: decor and hats ----------
  spendHearts(g) {
    const total = g.rate(false);
    if (total <= 0) return null;
    const cm = g.cozyMult();
    const opts = [];
    for (const d of DECOR) {
      if (d.room >= g.rooms || g.decor.includes(d.id)) continue;
      opts.push({ cost: d.hearts, gain: d.cozy * RULES.cozyPer / cm, act: { type: 'decor', item: d.id } });
    }
    // A new hat: the hats get shuffled so the best ones sit on the best earners.
    const earners = g.cats.filter((c) => c.station)
      .map((c) => g.stationBase(c.station) * g.catMult(c, c.station) / (c.hat ? 1 + HAT_BY_ID[c.hat].bonus : 1))
      .sort((a, b) => b - a);
    const worth = (bonuses) => bonuses.sort((a, b) => b - a).reduce((sum, b, i) => sum + b * (earners[i] || 0), 0);
    const owned = HATS.filter((h) => h.id in g.hats).map((h) => h.bonus);
    const now = worth(owned.slice());
    for (const h of HATS) {
      if (h.id in g.hats) continue;
      opts.push({ cost: h.hearts, gain: (worth([...owned, h.bonus]) - now) / total, act: { type: 'buyHat', hat: h.id } });
    }
    if (!opts.length) return null;
    opts.sort((a, b) => b.gain / b.cost - a.gain / a.cost);
    return opts[0].cost <= g.hearts ? opts[0].act : null;
  }

  // ---------- coins: rooms, stations, upgrades, cats ----------
  spendCoins(g) {
    const rate = Math.max(g.rate(false), 1e-9);
    // The next room: opened as soon as it is affordable, and saved for when it is close.
    let reserve = 0;
    if (g.rooms < ROOMS.length) {
      const cost = g.roomCost(g.rooms);
      if (g.coins >= cost) return { type: 'room', room: g.rooms };
      if ((cost - g.coins) / rate < SAVE_ROOM) reserve = cost;
    } else {
      const id = RULES.festivalStation;
      const L = g.stations[id].level;
      if (L > 0 && !g.festival && L < RULES.festivalLevel) {
        const need = levelsCost(STATION_BY_ID[id], L, RULES.festivalLevel - L);
        if ((need - g.coins) / rate < SAVE_FESTIVAL) {
          // Close to the festival: only Mooncake Oven levels from now on.
          return levelsCost(STATION_BY_ID[id], L, 1) <= g.coins ? { type: 'upgrade', station: id, n: 1 } : null;
        }
      }
    }

    const opts = [];
    const idle = g.cats.filter((c) => !c.station);
    const doorCat = g.nextAtDoor() ? { id: g.nextAtDoor(), pets: 0, hat: null } : null;
    // Best cat for a new station: a lounging one, or the one at the door (adopted right after).
    const catFor = (id) => {
      let best = null;
      for (const c of idle) if (!best || g.catMult(c, id) > g.catMult(best, id)) best = c;
      if (best) return { cat: best, extra: 0 };
      if (doorCat) return { cat: doorCat, extra: g.adoptCost() };
      return null;
    };
    for (const s of STATIONS) {
      const L = g.stations[s.id].level;
      if (L > 0) {
        const cat = g.catOn(s.id);
        if (!cat) {
          if (doorCat) opts.push({ cost: g.adoptCost(), gain: rateAt(g, s.id, L, doorCat), act: { type: 'adopt' } });
          continue;
        }
        const now = rateAt(g, s.id, L, cat);
        // One level, or all the way to the next milestone.
        const m = nextMilestone(L);
        const steps = [1];
        if (m && m - L > 1 && m - L <= 30) steps.push(m - L);
        for (const k of steps) {
          const cost = levelsCost(s, L, k);
          const gain = rateAt(g, s.id, L + k, cat) - now;
          const n = k >= 10 && levelsCost(s, L, 10) <= g.coins - reserve ? 10 : 1;
          opts.push({ cost, gain, act: { type: 'upgrade', station: s.id, n }, first: levelsCost(s, L, n) });
        }
      } else if (s.room < g.rooms) {
        const c = catFor(s.id);
        if (c) opts.push({ cost: s.cost + c.extra, gain: rateAt(g, s.id, 1, c.cat), act: { type: 'build', station: s.id } });
      }
    }
    // Spare cats lounge and add Cozy.
    if (doorCat && !STATIONS.some((s) => g.stations[s.id].level > 0 && !g.catOn(s.id))) {
      opts.push({ cost: g.adoptCost(), gain: rate * RULES.loungeCozy * RULES.cozyPer / g.cozyMult(), act: { type: 'adopt' } });
    }
    let best = null; let bestScore = Infinity;
    for (const o of opts) {
      if (!(o.gain > 0)) continue;
      const score = Math.max(0, o.cost - g.coins) / rate + o.cost / o.gain;
      if (score < bestScore) { bestScore = score; best = o; }
    }
    if (!best) return null;
    // Buy (a step of) it now if that leaves the room money untouched; otherwise wait and save.
    return (best.first ?? best.cost) <= g.coins - reserve ? best.act : null;
  }
}

// Does a bot action on a Game directly (the Node playtest). Returns what the Game returned.
export function applyAction(g, a) {
  if (!a) return false;
  switch (a.type) {
    case 'pet': return g.pet(a.cat);
    case 'bird': return g.catchBird();
    case 'room': return g.unlockRoom(a.room);
    case 'build': return g.build(a.station);
    case 'upgrade': return g.upgrade(a.station, a.n);
    case 'adopt': return g.adopt();
    case 'assign': return g.assign(a.cat, a.station);
    case 'decor': return g.buyDecor(a.item);
    case 'buyHat': return g.buyHat(a.hat);
    case 'wear': return g.wearHat(a.hat, a.cat);
    default: return false;
  }
}
