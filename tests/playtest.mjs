// Automated playtest. Run: node tests/playtest.mjs
// Rule checks on the pure logic, then the bot plays whole games (attentive and hands-off).
// Exit code 0 = pass, 1 = fail. Update the bot when the mechanic changes;
// never delete checks to make it pass.
import fs from 'node:fs';
import path from 'node:path';
import {
  RULES, ROOMS, STATIONS, CATS, DECOR, HATS, GIFTS, FACING, COATS, mustFlip, fmt, fmtTime, STATION_BY_ID,
} from '../game/js/data.js';
import { Game, levelsCost, friendLevel, milestonesReached, nextMilestone } from '../game/js/logic.js';
import { Bot, applyAction } from '../game/js/bot.js';
import { ATLAS, COAT_BLOCK } from '../game/js/atlas.js';
import { LAYOUT, PROP, W, H } from '../game/js/rooms.js';

const t0 = Date.now();
const failures = [];
function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const min = (s) => (s == null ? '   -  ' : (s / 60).toFixed(1).padStart(6));
const types = (g) => g.drain().map((e) => e.type);

// A game with the first room's stations built and plenty of coins, for rule checks.
function rich(seed = 1, coins = 1e30) {
  const g = new Game(seed);
  g.coins = coins;
  return g;
}

// ---------- production ----------
function checkProduction() {
  const g = new Game(1);
  check(g.cats.length === 1 && g.catOn('tea') && g.catOn('tea').id === 'mochi', 'a new game starts with Mochi on the tea kettle');
  check(g.rooms === 1 && g.stations.tea.level === 1 && STATIONS.filter((s) => g.stations[s.id].level > 0).length === 1, 'only the tea station is built at the start');
  const r = g.rate();
  check(r > 0, `the tea station earns from the start (${r.toFixed(3)} coins/s)`);
  g.step(60);
  const ev = g.drain();
  check(g.coins > 0 && near(g.coins, r * 60, 0.1), `production pays coins over time (${g.coins.toFixed(1)} in 60 s, rate x 60 = ${(r * 60).toFixed(1)})`);
  check(ev.some((e) => e.type === 'dish' && e.station === 'tea' && e.coins > 0), 'finished dishes emit dish events');
  check(near(g.lifetimeCoins, g.coins), 'lifetime coins count everything earned');

  // A station without a cat makes nothing.
  const h = rich(2);
  h.build('bread');
  check(h.isBuilt('bread') && !h.catOn('bread'), 'a station built with no cat free stays empty');
  const info = h.stationInfo('bread');
  check(!info.working && info.rate === 0, 'a station without a cat makes nothing');
  h.step(30);
  check(h.stations.bread.prog === 0 && !h.drain().some((e) => e.type === 'dish' && e.station === 'bread'), 'an empty station does not cook');
  h.adopt();
  check(h.catOn('bread') && h.stationInfo('bread').working, 'an adopted cat goes straight to the free station');

  // step() is safe with odd input and long steps.
  const k = new Game(3);
  k.step(NaN); k.step(-5); k.step(0);
  check(k.time === 0 && k.coins === 0, 'step ignores NaN, negative and zero dt');
  const a = new Game(4); const b = new Game(4);
  a.step(100);
  for (let i = 0; i < 100; i++) b.step(1);
  check(near(a.coins, b.coins, 1e-6) && near(a.time, b.time), 'one long step equals many short ones');
}

// ---------- multipliers ----------
function checkMultipliers() {
  const g = rich(1);
  const st = g.stations.tea;
  st.level = 9;
  const r9 = g.stationInfo('tea').rate;
  st.level = 10;
  const i10 = g.stationInfo('tea');
  check(i10.speed === 2 && near(i10.rate, r9 * 10 / 9 * 2), 'level 10 doubles the station speed');
  st.level = 25;
  check(g.stationInfo('tea').speed === 4, 'level 25 doubles it again');
  check(milestonesReached(200) === RULES.milestones.length && nextMilestone(9) === 10 && nextMilestone(200) === null, 'milestone helpers');
  // Speed past the minimum dish time turns into value, so milestones still double income.
  st.level = 199; const r199 = g.stationInfo('tea').rate;
  st.level = 200; const i200 = g.stationInfo('tea');
  check(i200.dishTime >= RULES.minTime && near(i200.rate, r199 * 200 / 199 * 2), 'milestones keep doubling past the minimum dish time');
  st.level = 1;
  const upg = g.upgrade('tea', 9);
  const ev = g.drain();
  check(upg && ev.some((e) => e.type === 'milestone' && e.station === 'tea' && e.level === 10 && e.speed === 2), 'reaching level 10 emits a milestone event');

  const mochi = g.cat('mochi');
  g.build('bread');
  check(near(g.catMult(mochi, 'tea') / g.catMult(mochi, 'bread'), RULES.favMult), 'a cat works x1.5 on a station of its favourite kind');

  // Friendship from pets.
  const f = new Game(5);
  const c = f.cat('mochi');
  const before = f.catMult(c, 'tea');
  let levelled = false;
  for (let i = 0; i < RULES.friendLevels[0]; i++) {
    f.pet('mochi');
    levelled = levelled || f.drain().some((e) => e.type === 'friend' && e.level === 1);
    f.step(RULES.petCooldown);
  }
  check(friendLevel(c.pets) === 1 && levelled, `friendship level 1 after ${RULES.friendLevels[0]} pets (with a friend event)`);
  check(near(f.catMult(c, 'tea'), before * (1 + RULES.friendPerLevel)), 'each friendship level adds +10% at the cat\'s station');
  check(friendLevel(0) === 0 && friendLevel(1e9) === RULES.friendLevels.length, 'friendship levels are capped');
}

// ---------- petting ----------
function checkPetting() {
  const g = new Game(1);
  const base = g.rate();
  check(g.pet('mochi'), 'petting a cat works');
  const ev = g.drain();
  check(ev.some((e) => e.type === 'pet' && e.cat === 'mochi' && e.hearts === RULES.petHearts && e.station === 'tea'), 'a pet emits a pet event with its hearts');
  check(g.hearts === RULES.petHearts && g.stats.pets === 1, 'a pet gives a heart');
  check(g.stationInfo('tea').purring && near(g.rate(), base * RULES.purrMult), 'a purring cat\'s station works x2');
  check(!g.pet('mochi'), 'a cat cannot be petted again right away (cooldown)');
  g.step(RULES.purrTime + 0.01);
  check(!g.stationInfo('tea').purring && near(g.rate(), base), `the purr ends after ${RULES.purrTime} s`);
  check(!g.pet('mochi'), 'still resting after the purr');
  g.step(RULES.petCooldown - RULES.purrTime);
  check(g.pet('mochi'), `the cat can be petted again after ${RULES.petCooldown} s`);
  check(!g.pet('nobody'), 'petting an unknown cat does nothing');
  check(near(g.rate(false), base), 'rate(false) leaves out the purr');
}

// ---------- costs ----------
function checkCosts() {
  const g = new Game(1);
  const tea = STATION_BY_ID.tea;
  const ub = tea.upBase || tea.cost;
  check(near(g.upgradeCost('tea', 1).cost, ub * RULES.upgradeGrowth), 'one tea level costs upBase x 1.15^level');
  check(near(levelsCost(tea, 1, 10), [...Array(10)].reduce((s, _, i) => s + ub * RULES.upgradeGrowth ** (1 + i), 0)), 'x10 costs the sum of ten levels');
  check(near(levelsCost(STATION_BY_ID.bread, 3, 1), STATION_BY_ID.bread.cost * RULES.upgradeGrowth ** 3), 'upgrades of built stations start from their build cost');
  check(!g.canUpgrade('tea') && !g.upgrade('tea'), 'cannot upgrade without the coins');
  g.coins = levelsCost(tea, 1, 7) + 1;
  const mx = g.upgradeCost('tea', 'max');
  check(mx.n === 7 && near(mx.cost, levelsCost(tea, 1, 7)), '"max" buys as many levels as the coins allow');
  check(g.upgrade('tea', 'max') && g.stations.tea.level === 8 && near(g.coins, 1, 1e-6), 'buying max spends exactly its cost');
  g.coins = 1e12;
  const c0 = g.coins; const cost10 = g.upgradeCost('tea', 10).cost;
  check(g.upgrade('tea', 10) && g.stations.tea.level === 18 && near(g.coins, c0 - cost10), 'x10 adds ten levels');
  check(!g.upgrade('bread', 1) && g.upgradeCost('bread', 1).cost === Infinity, 'an unbuilt station cannot be upgraded');
  check(!g.upgrade('nope', 1) && !g.build('nope') && !g.canBuild('nope'), 'unknown station ids are refused');
  check(g.upgradeCost('tea', 0).n === 1 && g.upgradeCost('tea', -3).n === 1, 'a bad level count buys one level');
  // Build.
  const h = new Game(2);
  check(!h.canBuild('bread') && !h.build('bread'), 'cannot build without the coins');
  h.coins = STATION_BY_ID.bread.cost;
  check(h.build('bread') && h.coins === 0 && h.stations.bread.level === 1 && h.drain().some((e) => e.type === 'build'), 'build spends the build cost and starts at level 1');
  check(!h.build('bread'), 'a station is built once');
  check(!rich(3).build('pie'), 'stations of a closed room cannot be built');
}

// ---------- cats ----------
function checkCats() {
  const g = rich(7);
  const order = g.door.slice();
  check(order.length === CATS.length - 1 && !order.includes('mochi'), '15 cats wait at the door (Mochi is already home)');
  const costs = [];
  const got = [];
  while (g.canAdopt()) { costs.push(g.adoptCost()); got.push(g.nextAtDoor()); g.adopt(); }
  check(got.join() === order.join(), 'cats come from the door in order');
  check(costs.every((c, i) => i === 0 || c > costs[i - 1]), 'each cat costs more than the last');
  check(near(costs[0], RULES.adoptBase), `the first adoption costs ${RULES.adoptBase}`);
  check(g.door.length === 0 && !g.canAdopt() && !g.adopt() && g.nextAtDoor() === null, 'the door empties after all 16 cats');
  check(new Set(g.cats.map((c) => c.id)).size === CATS.length, 'every cat is adopted once');
  check(g.cats.filter((c) => !c.station).length === CATS.length - 1, 'cats with no free station lounge');
  check(near(g.cozy(), (CATS.length - 1) * RULES.loungeCozy), 'lounging cats add Cozy');
  // Assign and swap.
  const h = rich(8);
  h.build('bread');
  h.adopt();
  const onBread = h.catOn('bread').id;
  check(h.assign('mochi', 'bread') && h.catOn('bread').id === 'mochi' && h.catOn('tea').id === onBread, 'assign swaps with the cat already there');
  check(h.drain().some((e) => e.type === 'assign' && e.swapped === onBread), 'the assign event names the swapped cat');
  check(h.assign('mochi', null) && h.cat('mochi').station === null && !h.catOn('bread'), 'a cat can be sent to lounge');
  check(!h.assign('mochi', 'pie') && !h.assign('ghost', 'tea') && !h.assign('mochi', null), 'bad assigns are refused');
  // A lounging cat walks to a new station, the one that loves it first.
  const k = rich(9);
  while (k.cats.length < 4) k.adopt();
  k.build('bread');
  const best = k.cats.filter((c) => c.station !== 'bread').concat([k.catOn('bread')]).reduce((a, c) => (c && k.catMult(c, 'bread') > k.catMult(a, 'bread') ? c : a), k.catOn('bread'));
  check(k.catOn('bread') && k.catMult(k.catOn('bread'), 'bread') >= k.catMult(best, 'bread') - 1e-9, 'a new station gets the lounging cat that loves its dish');
}

// ---------- rooms, decor, hats ----------
function checkRooms() {
  const g = new Game(1);
  check(!g.canUnlockRoom(1) && !g.unlockRoom(1), 'a room needs its coins');
  g.coins = 1e30;
  check(!g.unlockRoom(2) && !g.unlockRoom(3) && !g.unlockRoom(0), 'rooms open only in order');
  const c = g.coins;
  check(g.unlockRoom(1) && g.rooms === 2 && near(g.coins, c - ROOMS[1].cost), 'the next room opens for its cost');
  const ev = g.drain();
  const first = STATIONS.find((s) => s.room === 1 && s.cost === 0);
  check(ev.some((e) => e.type === 'room' && e.room === 1) && first && g.isBuilt(first.id) && ev.some((e) => e.type === 'build' && e.station === first.id), 'a new room comes with its first station built');
  check(g.canBuild('pie') && g.unlockRoom(2) && g.unlockRoom(3) && !g.unlockRoom(4) && g.rooms === ROOMS.length, 'all four rooms open, then no more');
  for (let i = 1; i < ROOMS.length; i++) check(ROOMS[i].cost > ROOMS[i - 1].cost, `room ${i + 1} costs more than room ${i}`);
  for (const r of [1, 2, 3]) check(STATIONS.filter((s) => s.room === r && s.cost === 0).length === 1, `room ${r + 1} has exactly one station that comes with it`);
  check(STATIONS.every((s, i) => i === 0 || (s.upBase || s.cost) > (STATIONS[i - 1].upBase || STATIONS[i - 1].cost)), 'each station costs more than the one before');

  // Decor.
  const d = new Game(2);
  d.hearts = 1e6;
  const before = d.rate(); const cozy0 = d.cozy();
  check(d.buyDecor('plant') && d.decor.includes('plant') && d.hearts === 1e6 - DECOR[0].hearts, 'decor costs hearts');
  check(d.cozy() === cozy0 + DECOR[0].cozy && near(d.rate(), before * d.cozyMult() / (1 + cozy0 * RULES.cozyPer)), 'decor adds Cozy, and Cozy multiplies income (+4% a point)');
  check(!d.buyDecor('plant'), 'a decor piece is bought once');
  check(!d.buyDecor('couch') && !d.canBuyDecor('couch'), 'decor of a closed room cannot be bought');
  check(!d.buyDecor('nope'), 'unknown decor is refused');
  const p = new Game(3);
  check(!p.buyDecor('plant'), 'decor needs the hearts');
  check(DECOR.length === 16 && [0, 1, 2, 3].every((r) => DECOR.filter((x) => x.room === r).length === 4), '4 decor pieces in each room');

  // Hats.
  const h = rich(4);
  h.hearts = 1e6;
  h.build('bread'); h.adopt();
  const other = h.catOn('bread').id;
  const r0 = h.stationInfo('tea').rate;
  check(h.buyHat('ribbon') && 'ribbon' in h.hats && h.hats.ribbon === null && !h.buyHat('ribbon'), 'a hat is bought once and starts unworn');
  check(h.wearHat('ribbon', 'mochi') && h.cat('mochi').hat === 'ribbon' && near(h.stationInfo('tea').rate, r0 * 1.25), 'a worn hat boosts the cat\'s station (+25% ribbon)');
  check(h.wearHat('ribbon', other) && h.cat('mochi').hat === null && h.cat(other).hat === 'ribbon', 'a hat moves from one cat to another');
  h.buyHat('crown');
  check(h.wearHat('crown', other) && h.cat(other).hat === 'crown' && h.hats.ribbon === null, 'a cat wears one hat: the old one comes off');
  check(h.wearHat('crown', null) && h.cat(other).hat === null && h.hats.crown === null, 'a hat can be taken off');
  check(!h.wearHat('tophat', 'mochi') && !h.wearHat('ribbon', 'ghost'), 'unowned hats and unknown cats are refused');
  check(h.hats.ribbon === null, 'a refused wear changes nothing');
  check(!rich(5).buyHat('ribbon'), 'hats need hearts');
}

// ---------- the gift bird ----------
function checkBird() {
  const g = new Game(11);
  let t = 0;
  while (!g.bird.active && t < 1000) { g.step(0.5); t += 0.5; }
  check(g.bird.active && t <= RULES.birdMax, `the first bird comes within ${RULES.birdMax} s (${t} s)`);
  check(types(g).includes('bird') && [1, -1].includes(g.bird.active.dir) && g.bird.active.y >= 0 && g.bird.active.y <= 1, 'a bird event with a direction and height');
  let stay = 0;
  while (g.bird.active && stay < 100) { g.step(0.5); stay += 0.5; }
  check(Math.abs(stay - RULES.birdStay) <= 0.5, `an uncaught bird leaves after ${RULES.birdStay} s`);
  check(types(g).includes('birdGone'), 'a birdGone event when it leaves');
  // Gaps between birds.
  let gaps = []; let gap = 0;
  for (let i = 0; i < 40000 && gaps.length < 30; i++) {
    g.step(0.5); gap += 0.5;
    if (g.events.some((e) => e.type === 'bird')) { gaps.push(gap); gap = 0; }
    if (g.events.some((e) => e.type === 'birdGone')) gap = 0;
    g.drain();
  }
  check(gaps.length >= 30 && gaps.every((x) => x >= RULES.birdMin - 0.5 && x <= RULES.birdMax + 0.5), `birds come every ${RULES.birdMin} to ${RULES.birdMax} s after the last one left (${Math.min(...gaps)}..${Math.max(...gaps)})`);
  while (g.bird.active) g.step(0.5);
  check(g.catchBird() === null, 'no bird, nothing to catch');

  // Each gift kind.
  const seen = {};
  for (let seed = 1; seed < 300 && Object.keys(seen).length < GIFTS.length; seed++) {
    const b = new Game(seed);
    b.build('bread');
    b.step(20);
    while (!b.bird.active) b.step(1);
    b.drain();
    const coins = b.coins; const hearts = b.hearts; const rate = b.rate(false);
    const gift = b.catchBird();
    const ev = b.drain();
    if (!gift || seen[gift.kind]) continue;
    seen[gift.kind] = true;
    const ok = ev.some((e) => e.type === 'gift' && e.kind === gift.kind) && !b.bird.active && b.stats.birds === 1;
    if (gift.kind === 'coins') check(ok && near(b.coins - coins, Math.max(RULES.giftMinCoins, rate * RULES.giftIncomeSecs)) && gift.amount === b.coins - coins, `a coin gift pays ${RULES.giftIncomeSecs} s of income (at least ${RULES.giftMinCoins})`);
    if (gift.kind === 'hearts') check(ok && b.hearts - hearts === gift.amount && gift.amount >= RULES.giftHearts[0] && gift.amount <= RULES.giftHearts[1], `a heart gift gives ${RULES.giftHearts.join(' to ')} hearts (${gift.amount})`);
    if (gift.kind === 'party') {
      const r = b.rate(false);
      check(ok && b.party === RULES.partyTime && near(b.rate(), r * RULES.partyMult), 'a tea party makes every station work x3');
      b.step(RULES.partyTime - 1);
      check(b.party > 0, 'the party lasts its time');
      b.step(1.5);
      check(b.party === 0 && types(b).includes('partyEnd') && near(b.rate(), r), `the party ends after ${RULES.partyTime} s`);
    }
  }
  check(GIFTS.every((x) => seen[x.kind]), `the bird brings every gift kind (${Object.keys(seen).join(', ')})`);
}

// ---------- offline ----------
function checkOffline() {
  const g = rich(1, 0);
  g.coins = 1e6; g.build('bread'); g.build('pancakes'); g.adopt(); g.adopt();
  g.coins = 0; g.pet('mochi');
  const rate = g.rate(false);
  const h0 = g.hearts;
  const r = g.applyOffline(3600);
  check(near(r.coins, rate * 3600 * RULES.offlineRate) && near(g.coins, r.coins), 'offline pays 60% of the rate (no purr boost)');
  check(r.seconds === 3600 && !r.capped && r.hearts === Math.floor(g.cats.length * 3600 / RULES.purrHeartEvery * RULES.offlineRate) && g.hearts === h0 + r.hearts, 'offline also brings purr hearts');
  const c = g.applyOffline(48 * 3600);
  check(c.capped && c.seconds === RULES.offlineCap && near(c.coins, rate * RULES.offlineCap * RULES.offlineRate), 'offline time is capped at 12 h');
  const z = g.applyOffline(-50);
  const n = g.applyOffline(NaN);
  check(z.coins === 0 && z.hearts === 0 && z.seconds === 0 && n.coins === 0 && Number.isFinite(g.coins), 'negative or broken away time gives nothing');
  check(g.time === 0 || g.time < 1, 'away time does not count as played time');
}

// ---------- save ----------
function checkSave() {
  const g = new Game(42);
  const bot = new Bot({ seed: 42 });
  while (g.time < 600) { g.step(0.25); g.drain(); for (let i = 0; i < 20; i++) { const a = bot.decide(g); if (!a) break; applyAction(g, a); } }
  while (!g.bird.active) g.step(0.25);
  const a = JSON.stringify(g.toJSON());
  const back = Game.fromJSON(JSON.parse(a));
  check(JSON.stringify(back.toJSON()) === a, 'save round trip: toJSON -> JSON -> fromJSON gives the same save');
  check(back.bird.active && back.cats.length === g.cats.length && back.rooms === g.rooms, 'the bird in flight, cats and rooms survive a save');
  const x = new Game(42); const y = Game.fromJSON(JSON.parse(a));
  g.step(300); y.step(300);
  check(near(g.coins, y.coins) && g.hearts === y.hearts && g.bird.next === y.bird.next, 'a loaded game plays on exactly like the original');
  const snap = g.toJSON(); const lvl = snap.stations.tea.level;
  g.stations.tea.level += 5; g.cats[0].pets += 3;
  check(snap.stations.tea.level === lvl && snap.cats[0].pets !== g.cats[0].pets, 'toJSON is a copy, not live state');
  void x;
  // Partial and corrupted saves.
  let threw = false;
  for (const bad of [null, 3, 'x', {}, { v: 0 }]) { try { Game.fromJSON(bad); } catch { threw = true; } }
  check(threw, 'something that is not a save is refused');
  let ok = true;
  const broken = [
    { v: 1 },
    { v: 1, coins: 'lots', hearts: NaN, rooms: 99, stations: { tea: { level: -4, prog: 7 }, pie: null }, cats: 'cats' },
    { v: 1, cats: [{ id: 'ghost' }, null, { id: 'mochi', station: 'nowhere', hat: 'cape', pets: -3 }], hats: { crown: 'ghost', ribbon: 'mochi', cape: null }, door: ['mochi', 'zzz'] },
    { v: 1, cats: [{ id: 'mochi', station: 'tea' }, { id: 'tofu', station: 'tea' }, { id: 'tofu' }], rooms: 2.7, bird: { active: { ttl: 'x' } }, party: 1e9, stats: { pets: 'x' } },
  ];
  for (const b of broken) {
    try {
      const k = Game.fromJSON(b);
      k.step(5); k.rate(); k.goal(); k.toJSON();
      const ids = k.cats.map((c) => c.id);
      if (k.cats.length < 1 || new Set(ids).size !== ids.length) ok = false;
      if (new Set(k.cats.filter((c) => c.station).map((c) => c.station)).size !== k.cats.filter((c) => c.station).length) ok = false;
      if (k.door.some((id) => ids.includes(id)) || k.door.length + ids.length !== CATS.length) ok = false;
      if (!Number.isFinite(k.coins) || !Number.isFinite(k.hearts) || k.rooms < 1 || k.rooms > ROOMS.length || !Number.isInteger(k.rooms)) ok = false;
      for (const [hat, cat] of Object.entries(k.hats)) if (cat && k.cat(cat).hat !== hat) ok = false;
      if (k.party > RULES.partyTime || !k.isBuilt('tea')) ok = false;
    } catch (e) { ok = false; console.log(`     ${e.message}`); }
  }
  check(ok, 'partial or corrupted saves load into a sane game without throwing');
}

// ---------- festival and goal ----------
function checkFestival() {
  const g = rich(1);
  check(g.goal().kind === 'room' && g.goal().need === ROOMS[1].cost, 'the goal is the next room');
  for (let i = 1; i < ROOMS.length; i++) g.unlockRoom(i);
  check(g.goal().kind === 'build', 'then building the Mooncake Oven');
  g.build('mooncake');
  check(g.goal().kind === 'festival' && g.goal().need === RULES.festivalLevel, 'then the Mooncake Oven to level 25');
  g.upgrade('mooncake', RULES.festivalLevel - 2);
  check(!g.festival, 'no festival one level short');
  g.upgrade('mooncake', 1);
  check(g.festival && g.festivalTime === g.time && types(g).includes('festival'), 'the Moon Festival starts at Mooncake Oven level 25 with all rooms open');
  g.upgrade('mooncake', 1);
  check(!types(g).includes('festival') && g.goal().kind === 'done', 'it happens once, then the tea house keeps going');
  const h = rich(2);
  h.unlockRoom(1); h.unlockRoom(2);
  h.stations.mooncake.level = 30; h.upgrade('tea', 1);
  check(!h.festival, 'no festival before the Moon Garden is open');
}

// ---------- art and text ----------
function checkFacing() {
  // The characters are real pixel sprite sheets (tools/import_pixel_art.py): the LPC cat (every
  // coat is a palette swap of it) and the LPC bird. Everything else is in the pixel atlas.
  const sheets = { cat: 'game/assets/pixel/cats.png', bird: 'game/assets/pixel/bird.png' };
  const characters = Object.keys(sheets);
  const missing = characters.filter((id) => !['left', 'right', 'front'].includes(FACING[id]));
  check(characters.every((id) => fs.existsSync(sheets[id])), 'the cat and bird sprite sheets are there');
  check(missing.length === 0, `every character sprite declares its facing${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`);
  check(Object.values(COATS).every((c) => characters.includes(c.base)), 'every coat is a palette swap of a character sheet (and uses its facing)');
  check(Object.keys(COATS).every((id) => id in COAT_BLOCK), 'every coat has its block in cats.png');
  // Everything else is a prop: dishes, decor, hats and icons never face anyone.
  check(Object.keys(ATLAS).every((id) => !FACING[id] || FACING[id] === 'front'), 'props (dishes, decor, hats, icons) do not need mirroring');
  const used = [...STATIONS.map((s) => s.sprite), ...DECOR.map((d) => d.sprite), ...HATS.map((h) => h.sprite)];
  const lost = used.filter((id) => !ATLAS[id]);
  check(lost.length === 0, `every station, decor and hat icon exists${lost.length ? ` (missing: ${lost.join(', ')})` : ''}`);
  const pixLost = [...STATIONS.map((s) => s.sprite), ...HATS.map((h) => h.sprite), ...DECOR.map((d) => d.sprite)].filter((id) => !ATLAS[id]);
  check(pixLost.length === 0, `every dish, hat and decor piece (all four rooms) has a pixel sprite${pixLost.length ? ` (missing: ${pixLost.join(', ')})` : ''}`);
  check(!fs.existsSync('game/assets/sprites'), 'no leftover picture sprites outside the pixel atlas (game/assets/sprites is gone)');
  check(mustFlip('left', 'right') && mustFlip('right', 'left') && !mustFlip('right', 'right') && !mustFlip('left', 'left') && !mustFlip('front', 'left') && !mustFlip(undefined, 'left'), 'mustFlip mirrors only sprites that look the wrong way');
}

function checkLayouts() {
  // Each room is its own pixel diorama (rooms.js): three station props, four decor slots,
  // nap spots that stay clear of each other and of the dock, and every cat looks at its station.
  check(LAYOUT.length === ROOMS.length, 'every room has a layout');
  LAYOUT.forEach((L, r) => {
    const name = ROOMS[r].name;
    check(L.spots.length === 3 && L.spots.every((sp) => PROP[sp.prop]), `${name}: three station props`);
    check(L.spots.every((sp) => sp.want === (sp.cat < sp.x ? 'right' : 'left') && (sp.cat < sp.x || sp.cat > sp.x + PROP[sp.prop].w)),
      `${name}: every working cat stands beside its prop and looks at it`);
    check(L.decor.length === 4 && L.decor.every((d) => d.x >= 0 && d.x < W && d.y < H), `${name}: four decor slots inside the room`);
    const spread = L.lounge.every((a, i) => L.lounge.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) >= 12));
    const clear = L.lounge.every((a) => a.y <= H && (a.y <= 164 || a.x < 82 || a.x > 238));
    check(L.lounge.length >= 8 && spread && clear, `${name}: nap spots are spread out and clear of the dock`);
    check(L.sky && L.sky.w > 0 && L.sky.h > 0, `${name}: a window or open sky`);
  });
  check(LAYOUT.every((L, r) => STATIONS.filter((s) => s.room === r).length === L.spots.length), 'every station has a prop in its own room');
  check(DECOR.every((d) => LAYOUT[d.room].decor[d.slot]), 'every decor piece has a slot in its room');
}

function checkText() {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|html|css)$/.test(f.name)) files.push(p); } };
  walk('game');
  const left = files.filter((f) => { const t = fs.readFileSync(f, 'utf8'); return /slime/i.test(t) || /SAMPLE/.test(t); });
  check(left.length === 0, `no template leftovers ("Slime", "SAMPLE") in game/${left.length ? ` (in ${left.join(', ')})` : ''}`);
  const samples = [0, 0.5, 7, 999, 1000, 1234, 999999, 2.2e6, 5e11, 5e17, 3e22, 6.5e24, 1e33, 1e40];
  const out = samples.map(fmt);
  check(out.every((s) => s.length <= 7 && !/NaN|undefined|e\+/.test(s)), `fmt keeps numbers short: ${out.join(' ')}`);
  check(fmt(999999) === '999K' && fmt(1e6) === '1.00M' && fmt(6.54e24) === '6.54Sp' && fmt(Infinity) === '∞', 'fmt rounds down and uses suffixes');
  check(fmtTime(45) === '45s' && fmtTime(750) === '12m 30s' && fmtTime(3900) === '1h 05m', 'fmtTime');
  // Every cost the player sees formats well.
  const costs = [...ROOMS.map((r) => r.cost), ...STATIONS.map((s) => s.cost), ...STATIONS.map((s) => levelsCost(s, 1, RULES.festivalLevel))];
  check(costs.every((c) => !/e/.test(fmt(c))), 'every room, station and festival cost shows with a suffix');
}

// ---------- the bot plays ----------
function play(seed, { attentive = true, spend = true, maxTime = 4 * 3600, after = 0 } = {}) {
  const g = new Game(seed);
  const bot = new Bot({ seed, attentive });
  const r = { seed, room: [0, null, null, null], fest: null, jumps: {}, milestones: [], pets: 0, petsPerMin: 0, adopts: [], g };
  let end = maxTime;
  let maxActs = 0;
  while (g.time < end) {
    g.step(0.25);
    for (const e of g.drain()) {
      if (e.type === 'room') r.room[e.room] = g.time;
      if (e.type === 'milestone') r.milestones.push(g.time);
      if (e.type === 'festival') { r.fest = g.time; end = Math.min(end, g.time + after); r.atFest = { hearts: g.hearts, decor: g.decor.length, hats: Object.keys(g.hats).length }; }
    }
    let n = 0;
    for (; n < 50; n++) {
      const a = bot.decide(g);
      if (!a) break;
      if (!spend && a.type !== 'pet' && a.type !== 'bird') break;
      const rate = g.rate(false);
      const ok = applyAction(g, a);
      if (!ok) { r.badAction = a; break; }
      if (a.type === 'pet') r.pets++;
      if (a.type === 'build' || a.type === 'room') {
        const id = a.type === 'build' ? a.station : STATIONS.find((s) => s.room === a.room && s.cost === 0).id;
        r.jumps[id] = g.stationBase(id, 1) / rate;
      }
    }
    maxActs = Math.max(maxActs, n);
  }
  r.maxActs = maxActs;
  return r;
}

function checkBot() {
  // The bot only takes actions the game accepts, and hands-off really is hands-off.
  const SEEDS = [1, 2, 3, 4];
  const att = SEEDS.map((s) => play(s, { attentive: true, after: 600 }));
  const off = [1, 2].map((s) => play(s, { attentive: false, maxTime: 6 * 3600 }));
  console.log('\n  bot pacing (minutes)   room2  room3  room4  festival  hearts spare  decor  hats  pets/min');
  for (const r of [...att, ...off]) {
    const f = r.atFest || {};
    const pm = r.fest ? r.pets / (r.fest / 60) : 0;
    console.log(`  ${(r === off[0] || r === off[1] ? 'hands-off' : 'attentive')} seed ${r.seed}     ${min(r.room[1])} ${min(r.room[2])} ${min(r.room[3])}   ${min(r.fest)}  ${String(f.hearts ?? '-').padStart(12)}  ${String(f.decor ?? '-').padStart(5)}  ${String(f.hats ?? '-').padStart(4)}  ${pm.toFixed(1).padStart(8)}`);
  }
  console.log('');
  check([...att, ...off].every((r) => !r.badAction), `every bot action is accepted by the game${[...att, ...off].find((r) => r.badAction) ? ` (${JSON.stringify([...att, ...off].find((r) => r.badAction).badAction)})` : ''}`);
  check(off.every((r) => r.pets === 0 && r.g.stats.pets === 0 && r.g.stats.birds === 0), 'the hands-off bot never pets or catches birds');
  check(att.every((r) => r.fest && r.pets / (r.fest / 60) <= 40), 'the attentive bot pets at a human pace (at most 40 a minute)');
  const inRange = (k, lo, hi) => att.every((r) => r.room[k] != null && r.room[k] >= lo * 60 && r.room[k] <= hi * 60);
  check(inRange(1, 4, 15), 'room 2 (Bakery) opens at 4 to 15 min');
  check(inRange(2, 20, 40), 'room 3 (Riverside) opens at 20 to 40 min');
  check(inRange(3, 45, 80), 'room 4 (Moon Garden) opens at 45 to 80 min');
  check(att.every((r) => r.fest && r.fest >= 60 * 60 && r.fest <= 130 * 60), 'the Moon Festival comes at 60 to 130 min');
  check(att.every((r) => r.atFest.decor >= 14 && r.atFest.hats >= HATS.length - 1), 'by the festival the bot has bought nearly all decor (14+) and hats (3+)');
  check(att.every((r) => r.g.decor.length === DECOR.length && Object.keys(r.g.hats).length === HATS.length), 'all 16 decor pieces and 4 hats within 10 min after the festival');
  check(att.every((r) => r.atFest.hearts < 600), 'hearts are spent, not hoarded (under 600 spare at the festival)');
  const avg = (rs, f) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
  const ratio = avg(off, (r) => r.fest ?? Infinity) / avg(att.slice(0, 2), (r) => r.fest);
  check(off.every((r) => r.fest), 'the hands-off bot also reaches the festival');
  check(ratio >= 1.2 && ratio <= 2.5, `petting matters but idling works: hands-off takes ${ratio.toFixed(2)}x as long (1.2 to 2.5)`);
  // Every station and room is a jump; milestones come regularly.
  const jumps = STATIONS.slice(1).map((s) => [s.id, Math.min(...att.map((r) => r.jumps[s.id] ?? 0))]);
  const weak = jumps.filter(([, j]) => j < 0.1);
  check(weak.length === 0, `every new station starts at 10%+ of the income (lowest: ${jumps.sort((a, b) => a[1] - b[1]).slice(0, 3).map(([id, j]) => `${id} ${(j * 100).toFixed(0)}%`).join(', ')})`);
  const gaps = att.map((r) => { const t = [0, ...r.milestones.filter((x) => x <= r.fest), r.fest]; return Math.max(...t.slice(1).map((x, i) => x - t[i])); });
  check(gaps.every((x) => x <= 12 * 60), `a milestone lands at least every 12 min (longest wait ${min(Math.max(...gaps)).trim()} min)`);
  // A player who never spends.
  const miser = play(5, { attentive: true, spend: false, maxTime: 30 * 60 });
  check(miser.room[1] == null && miser.g.coins < ROOMS[1].cost, `a player who never spends cannot open room 2 in 30 min (${fmt(miser.g.coins)} of ${fmt(ROOMS[1].cost)})`);
}

checkProduction();
checkMultipliers();
checkPetting();
checkCosts();
checkCats();
checkRooms();
checkBird();
checkOffline();
checkSave();
checkFestival();
checkFacing();
checkLayouts();
checkText();
checkBot();

console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
if (failures.length) {
  console.log(`PLAYTEST FAIL (${failures.length}):\n - ${failures.join('\n - ')}`);
  process.exit(1);
}
console.log('PLAYTEST PASS');
