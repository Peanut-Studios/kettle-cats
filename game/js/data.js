// Kettle Cats: all tuning numbers and content. Pure data, no logic, no DOM.
// The balance numbers are tuned by tests/playtest.mjs (bot pacing checks).

export const RULES = {
  upgradeGrowth: 1.15, // station upgrade cost x per level
  milestones: [10, 25, 50, 100, 150, 200], // each doubles that station's speed
  minTime: 0.25, // a station never cooks faster than this (s per dish)
  favMult: 1.5, // a cat on a station of its favourite kind
  friendPerLevel: 0.1, // +10% station speed per friendship level
  friendLevels: [3, 8, 16, 30, 50, 80, 120, 170, 240, 320], // pets needed for level 1, 2, ...
  purrTime: 12, // seconds a petted cat purrs (its station x purrMult)
  purrMult: 2,
  petCooldown: 2.5, // seconds before the same cat can be petted again
  petHearts: 1,
  purrHeartEvery: 75, // seconds between a cat's own purr hearts (idle hearts)
  cozyPer: 0.04, // +4% income per Cozy point
  loungeCozy: 2, // Cozy from each cat without a station (it lounges)
  adoptBase: 25,
  adoptGrowth: 4.2,
  birdMin: 70, birdMax: 140, birdStay: 9, // seconds
  giftIncomeSecs: 120, // a coin gift = this many seconds of income (at least giftMinCoins)
  giftMinCoins: 30,
  giftHearts: [6, 14],
  partyTime: 30, partyMult: 3,
  offlineRate: 0.6, offlineCap: 12 * 3600,
  festivalStation: 'mooncake', festivalLevel: 25,
  startCoins: 0,
};

// Dish kinds: a cat works 1.5x on a station of its favourite kind.
export const KINDS = {
  brew: { name: 'Brew', color: '#7fb069' },
  bake: { name: 'Bake', color: '#d9a05b' },
  sweet: { name: 'Sweet', color: '#e88aa6' },
  savory: { name: 'Savory', color: '#6fa8dc' },
};

// Rooms, in unlock order. `cost` in coins (room 0 is open from the start).
export const ROOMS = [
  { id: 'kitchen', name: 'Kitchen Nook', cost: 0, icon: 'tea', blurb: 'Where the kettle first sang.',
    theme: { wall: ['#f6d9b8', '#eec39a'], floor: ['#c98b5a', '#a86d42'], trim: '#8a5634', accent: '#ff9f6b', light: '#ffe2a8', outside: false } },
  { id: 'bakery', name: 'Bakery Window', cost: 4000, icon: 'croissant', blurb: 'Warm ovens and a window on the lane.',
    theme: { wall: ['#f7d6d6', '#eab8bd'], floor: ['#b98a6a', '#946649'], trim: '#7a4b3a', accent: '#e8789a', light: '#ffe6c4', outside: false } },
  { id: 'river', name: 'Riverside Deck', cost: 1.2e6, icon: 'fish', blurb: 'A deck over the river, lanterns on the rail.',
    theme: { wall: ['#bfe3ec', '#93cbd9'], floor: ['#a8835c', '#86643f'], trim: '#5d4630', accent: '#5fb3d4', light: '#fff1c8', outside: true } },
  { id: 'garden', name: 'Moon Garden', cost: 4e8, icon: 'mooncake', blurb: 'Paper lanterns under a big round moon.',
    theme: { wall: ['#c9c3ef', '#a79fe0'], floor: ['#8fb58a', '#6f9a6b'], trim: '#4f477d', accent: '#ffd36b', light: '#fff3c2', outside: true } },
];

// Stations: 3 per room. time = seconds per dish at level 1, value = coins per dish per level,
// cost = coins to build (level 1). The first station is built at the start.
export const STATIONS = [
  { id: 'tea', room: 0, name: 'Kettle Tea', dish: 'Pot of tea', sprite: 'tea', kind: 'brew', time: 2, value: 1, cost: 0 },
  { id: 'bread', room: 0, name: 'Loaf Oven', dish: 'Fresh loaf', sprite: 'bread', kind: 'bake', time: 4, value: 6, cost: 60 },
  { id: 'pancakes', room: 0, name: 'Pancake Griddle', dish: 'Pancake stack', sprite: 'pancakes', kind: 'sweet', time: 6, value: 30, cost: 700 },
  { id: 'croissant', room: 1, name: 'Croissant Rack', dish: 'Croissant', sprite: 'croissant', kind: 'bake', time: 8, value: 150, cost: 6000 },
  { id: 'pie', room: 1, name: 'Pie Shelf', dish: 'Berry pie', sprite: 'pie', kind: 'bake', time: 10, value: 700, cost: 40000 },
  { id: 'cupcake', room: 1, name: 'Cupcake Corner', dish: 'Cupcake', sprite: 'cupcake', kind: 'sweet', time: 12, value: 3000, cost: 250000 },
  { id: 'fish', room: 2, name: 'Fish Grill', dish: 'Grilled fish', sprite: 'fish', kind: 'savory', time: 15, value: 14000, cost: 1.6e6 },
  { id: 'dumpling', room: 2, name: 'Dumpling Steamer', dish: 'Dumplings', sprite: 'dumpling', kind: 'savory', time: 18, value: 60000, cost: 1e7 },
  { id: 'noodles', room: 2, name: 'Noodle Pot', dish: 'Noodle bowl', sprite: 'noodles', kind: 'savory', time: 20, value: 260000, cost: 6e7 },
  { id: 'dango', room: 3, name: 'Dango Grill', dish: 'Dango', sprite: 'dango', kind: 'sweet', time: 24, value: 1.2e6, cost: 5e8 },
  { id: 'shortcake', room: 3, name: 'Shortcake Table', dish: 'Shortcake', sprite: 'shortcake', kind: 'sweet', time: 28, value: 5e6, cost: 3e9 },
  { id: 'mooncake', room: 3, name: 'Mooncake Oven', dish: 'Mooncake', sprite: 'mooncake', kind: 'bake', time: 32, value: 2.2e7, cost: 2e10 },
];

// Cat coats: tinted variants of the two cat sprites (scene.js makes them at load time).
// tint: { hue (deg), sat (x), light (x), sepia (0..1) } applied per pixel.
export const COATS = {
  ginger: { name: 'Ginger', base: 'cat', tint: null },
  cream: { name: 'Cream', base: 'cat', tint: { sat: 0.35, light: 1.18 } },
  grey: { name: 'Grey', base: 'cat', tint: { sat: 0, light: 0.92 } },
  snow: { name: 'Snow', base: 'cat', tint: { sat: 0.05, light: 1.42 } },
  cocoa: { name: 'Cocoa', base: 'cat', tint: { sat: 0.55, light: 0.62 } },
  rose: { name: 'Rose', base: 'cat', tint: { hue: -38, sat: 0.8, light: 1.1 } },
  sky: { name: 'Sky', base: 'cat', tint: { hue: 175, sat: 0.55, light: 1.12 } },
  midnight: { name: 'Midnight', base: 'cat_black', tint: null },
  lilac: { name: 'Lilac', base: 'cat_black', tint: { sat: 0.7, light: 1.9 } },
  smoke: { name: 'Smoke', base: 'cat_black', tint: { sat: 0.1, light: 1.45 } },
};

// The cat pool. The first cat (Mochi) starts on the tea station; the rest come to the door
// in a seeded random order. fav = favourite dish kind.
export const CATS = [
  { id: 'mochi', name: 'Mochi', coat: 'ginger', fav: 'brew', bio: 'Naps on the warm kettle lid.' },
  { id: 'biscuit', name: 'Biscuit', coat: 'cream', fav: 'bake', bio: 'Kneads dough and also blankets.' },
  { id: 'pepper', name: 'Pepper', coat: 'grey', fav: 'savory', bio: 'Sneezes at the pepper mill.' },
  { id: 'tofu', name: 'Tofu', coat: 'snow', fav: 'sweet', bio: 'Soft, round, mostly whiskers.' },
  { id: 'cocoa', name: 'Cocoa', coat: 'cocoa', fav: 'sweet', bio: 'Steals the marshmallows.' },
  { id: 'juniper', name: 'Juniper', coat: 'midnight', fav: 'brew', bio: 'Knows every tea by smell.' },
  { id: 'maple', name: 'Maple', coat: 'ginger', fav: 'sweet', bio: 'Drizzles syrup on everything.' },
  { id: 'sesame', name: 'Sesame', coat: 'smoke', fav: 'savory', bio: 'Rolls dumplings with tiny paws.' },
  { id: 'clover', name: 'Clover', coat: 'lilac', fav: 'bake', bio: 'Brings luck and crumbs.' },
  { id: 'miso', name: 'Miso', coat: 'grey', fav: 'savory', bio: 'Stirs the soup very slowly.' },
  { id: 'peaches', name: 'Peaches', coat: 'rose', fav: 'sweet', bio: 'Pink nose, pinker frosting.' },
  { id: 'noodle', name: 'Noodle', coat: 'cream', fav: 'savory', bio: 'Long cat. Very long.' },
  { id: 'hazel', name: 'Hazel', coat: 'cocoa', fav: 'bake', bio: 'Smells of toasted nuts.' },
  { id: 'bluebell', name: 'Bluebell', coat: 'sky', fav: 'brew', bio: 'Hums along with the kettle.' },
  { id: 'pudding', name: 'Pudding', coat: 'snow', fav: 'bake', bio: 'Wobbles when happy.' },
  { id: 'shadow', name: 'Shadow', coat: 'midnight', fav: 'sweet', bio: 'Only seen near the cake.' },
];

// Decor: 4 pieces per room, bought once with hearts. cozy = Cozy points.
// slot = where scene.js draws it in that room (0..3).
export const DECOR = [
  { id: 'plant', room: 0, slot: 0, name: 'Potted Fern', sprite: 'plant', hearts: 5, cozy: 1 },
  { id: 'clock', room: 0, slot: 1, name: 'Mantel Clock', sprite: 'clock', hearts: 12, cozy: 2 },
  { id: 'candle', room: 0, slot: 2, name: 'Honey Candle', sprite: 'candle', hearts: 25, cozy: 3 },
  { id: 'picture', room: 0, slot: 3, name: 'Meadow Painting', sprite: 'picture', hearts: 45, cozy: 4 },
  { id: 'couch', room: 1, slot: 0, name: 'Reading Couch', sprite: 'couch', hearts: 70, cozy: 5 },
  { id: 'books', room: 1, slot: 1, name: 'Recipe Books', sprite: 'books', hearts: 95, cozy: 5 },
  { id: 'tulip', room: 1, slot: 2, name: 'Window Tulips', sprite: 'tulip', hearts: 125, cozy: 6 },
  { id: 'bell', room: 1, slot: 3, name: 'Counter Bell', sprite: 'bell', hearts: 160, cozy: 6 },
  { id: 'fishing', room: 2, slot: 0, name: 'Fishing Rod', sprite: 'fishing', hearts: 200, cozy: 7 },
  { id: 'basket', room: 2, slot: 1, name: 'Picnic Basket', sprite: 'basket', hearts: 250, cozy: 7 },
  { id: 'mushroom', room: 2, slot: 2, name: 'Toadstool Stool', sprite: 'mushroom', hearts: 300, cozy: 8 },
  { id: 'sunflower', room: 2, slot: 3, name: 'Sunflowers', sprite: 'sunflower', hearts: 360, cozy: 8 },
  { id: 'lantern', room: 3, slot: 0, name: 'Paper Lantern', sprite: 'lantern', hearts: 430, cozy: 9 },
  { id: 'blossom', room: 3, slot: 1, name: 'Cherry Blossom', sprite: 'blossom', hearts: 500, cozy: 9 },
  { id: 'yarn', room: 3, slot: 2, name: 'Yarn Basket', sprite: 'yarn', hearts: 580, cozy: 10 },
  { id: 'teddy', room: 3, slot: 3, name: 'Old Teddy', sprite: 'teddy', hearts: 680, cozy: 12 },
];

// Hats: bought once with hearts, worn by one cat (bonus at its station).
export const HATS = [
  { id: 'ribbon', name: 'Red Ribbon', sprite: 'ribbon', hearts: 20, bonus: 0.25 },
  { id: 'sunhat', name: 'Sun Hat', sprite: 'sunhat', hearts: 90, bonus: 0.5 },
  { id: 'tophat', name: 'Top Hat', sprite: 'tophat', hearts: 260, bonus: 0.75 },
  { id: 'crown', name: 'Little Crown', sprite: 'crown', hearts: 600, bonus: 1 },
];

// Gift bird outcomes (weights).
export const GIFTS = [
  { kind: 'coins', weight: 5 },
  { kind: 'hearts', weight: 3 },
  { kind: 'party', weight: 2 },
];

// The canvas look shared by all rooms (each room adds ROOMS[].theme).
export const THEME = {
  ink: '#4a3428', shadow: 'rgba(74, 44, 28, 0.22)', glow: '#ffd98a',
  sky: { day: ['#9fd6f5', '#d8f0fb'], dusk: ['#f6a38a', '#ffd6a0'], night: ['#28305e', '#4b4f8a'] },
  coin: '#f7c548', heart: '#ff6b8a', purr: '#ffcf6b', party: '#ff9fd0',
  dayLength: 360, // seconds for a full day and night
};

// Which way each character PNG looks: 'left', 'right' or 'front'.
// Checked by eye: the Fluent "Cat" walks left (head on the left), "Black cat" walks right.
// The bird looks left. Cats face their station; the bird faces where it flies.
export const FACING = {
  cat: 'left',
  cat_black: 'right',
  bird: 'left',
  teddy: 'front',
};

// True when a sprite must be mirrored to look the way it should ('left' or 'right').
export function mustFlip(facing, want) {
  return (facing === 'left' || facing === 'right') && facing !== want;
}

export const STATION_BY_ID = Object.fromEntries(STATIONS.map((s) => [s.id, s]));
export const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));
export const DECOR_BY_ID = Object.fromEntries(DECOR.map((d) => [d.id, d]));
export const HAT_BY_ID = Object.fromEntries(HATS.map((h) => [h.id, h]));

// Short number format shared by the UI, the scene and the tests: 999, 1.23K, 45.6M, 7.89B ...
const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc'];
export function fmt(n) {
  if (!Number.isFinite(n)) return '∞';
  const neg = n < 0; n = Math.abs(n);
  if (n < 1000) return (neg ? '-' : '') + (n < 10 && n % 1 ? n.toFixed(1) : Math.floor(n).toString());
  let i = 0;
  while (n >= 1000 && i < SUFFIX.length - 1) { n /= 1000; i++; }
  return (neg ? '-' : '') + (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + SUFFIX[i];
}

// "1h 05m", "12m 30s", "45s"
export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}
