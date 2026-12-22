// Modals: title, while-you-were-away, settings (sound, save code, reset) and the Moon Festival.
// One modal shows at a time; others wait in a queue.
import { fmt, fmtTime } from './data.js';
import { $, pix, esc } from './ui-kit.js';

let current = null;
const queue = [];

export function modalOpen() { return !!current; }
export function modalKind() { return current; }

export function openModal(kind, html, { force = false } = {}) {
  if (current && !force) { queue.push([kind, html]); return; }
  current = kind;
  const m = $('modal');
  m.className = `modal on ${kind}`;
  const card = $('modalCard');
  card.className = `modal-card ${kind}`;
  card.innerHTML = html;
  // Restart the pop-in.
  card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
}

export function closeModal() {
  current = null;
  $('modal').className = 'modal';
  $('modalCard').innerHTML = '';
  const next = queue.shift();
  if (next) openModal(next[0], next[1]);
}

// ---------- title ----------
export function titleHTML(save, art) {
  const sum = save
    ? `<p class="tag">Welcome back! <b>${save.game.cats.length} cat${save.game.cats.length > 1 ? 's' : ''}</b> in <b>${save.game.rooms} room${save.game.rooms > 1 ? 's' : ''}</b> ${save.game.cats.length > 1 ? 'are' : 'is'} keeping the kettle warm.</p>`
    : '<p class="tag">A cozy tea house run by sleepy cats. Pet them, give each a station, decorate, and let the kettle sing while you are away.</p>';
  const btns = save
    ? `<button class="btn big" data-act="start">Continue</button><button class="btn cream" data-act="new">New tea house</button>`
    : `<button class="btn big" data-act="start">Open the tea house</button>`;
  return `<div class="hero"><img class="h-cat" src="${art.cat}" alt="">${pix('teapot', 3, 'h-tea')}<img class="h-cat2" src="${art.cat2}" alt=""></div>
    <h1>Kettle Cats</h1>${sum}<div class="row">${btns}</div>
    <div class="confirm" id="newConfirm"><p>Start over? Your current tea house will be replaced.</p><div class="row" style="margin:0"><button class="btn cream small" data-act="new-cancel">Keep my cats</button><button class="btn berry small" data-act="new-yes">Start over</button></div></div>
    <div class="fine">Click a cat to pet it · keys 1-4 change rooms · M mutes · progress saves by itself</div>`;
}

// ---------- away ----------
export function awayHTML(off, art) {
  const t = fmtTime(off.seconds);
  return `<div class="hero away"><img class="h-cat2" src="${art.cat2}" alt=""><span class="zzz">z z</span></div>
    <h2>While you were away</h2>
    <p>For <b>${t}</b> the cats kept the kettle singing${off.capped ? ' (up to 12 hours count)' : ''}.</p>
    <div class="gains"><div class="gain c">${pix('coin', 3)}<div><b>${fmt(off.coins)}</b><small>coins</small></div></div>
      <div class="gain h">${pix('heart', 3)}<div><b>${fmt(off.hearts)}</b><small>hearts</small></div></div></div>
    <div class="row"><button class="btn big" data-act="close">Back to the cats</button></div>
    <div class="fine">Cats work at 60% while you are away, for up to 12 hours.</div>`;
}

// ---------- festival ----------
export function festivalHTML(g, art) {
  const colors = ['#ffad80', '#f48fb1', '#93c86f', '#86c5ec', '#ffcf5c', '#b7a5ec'];
  let conf = '';
  for (let i = 0; i < 26; i++) conf += `<i style="left:${(i * 37) % 100}%;background:${colors[i % colors.length]};animation-delay:${(-i * 0.29).toFixed(2)}s;animation-duration:${(2.6 + (i % 5) * 0.35).toFixed(2)}s"></i>`;
  return `<div class="confetti">${conf}</div>
    <div class="hero"><img class="h-cat" src="${art.cat}" alt="">${pix('dish_mooncake', 4, 'h-tea')}<img class="h-cat2" src="${art.cat2}" alt=""></div>
    <h1>Moon Festival!</h1>
    <p>All four rooms are open and the mooncakes are perfect. The whole street came for tea. <b>Thank you!</b></p>
    <div class="gains"><div class="gain t"><div><b>${fmtTime(g.festivalTime || g.time)}</b><small>play time</small></div></div>
      <div class="gain c">${pix('coin', 3)}<div><b>${fmt(g.lifetimeCoins)}</b><small>lifetime coins</small></div></div>
      <div class="gain h">${pix('cat_icon', 1)}<div><b>${g.cats.length}</b><small>cats</small></div></div></div>
    <div class="row"><button class="btn big" data-act="close">Keep playing</button></div>
    <div class="fine">The tea house keeps going: your score is your lifetime coins.</div>`;
}

// ---------- settings ----------
const STORE_NOTE = {
  both: ['', 'Saving in this browser (with a backup copy).'],
  local: ['', 'Saving in this browser.'],
  idb: ['warn', 'This page blocks normal storage, so saves go to the backup database only. Copy your save code now and then.'],
  memory: ['warn', 'This page blocks all browser storage: progress is lost when you close it. Copy your save code to keep it!'],
};

export function settingsHTML({ volume, muted, music, rain, where }) {
  const [cls, note] = STORE_NOTE[where] || STORE_NOTE.memory;
  const v = Math.round(volume * 100);
  return `<button class="x-btn" data-act="close" aria-label="Close">×</button>
    <h2>Settings</h2>
    <div class="set-row"><div class="lb">Sound<small>Purrs, pops and chimes</small></div><button class="switch${muted ? '' : ' on'}" data-act="set-sound" aria-label="Sound"></button></div>
    <div class="set-row"><label for="vol">Volume</label><input type="range" id="vol" min="0" max="100" value="${v}" style="--v:${v}%"></div>
    <div class="set-row"><div class="lb">Music<small>A gentle kalimba</small></div><button class="switch${music ? ' on' : ''}" data-act="set-music" aria-label="Music"></button></div>
    <div class="set-row"><div class="lb">Rain on the window<small>Soft rain sounds now and then</small></div><button class="switch${rain ? ' on' : ''}" data-act="set-rain" aria-label="Rain"></button></div>
    <div class="set-col"><div class="lb">Save code <small>copy it as a backup, or paste one and press Load</small></div>
      <textarea class="code" id="codeOut" spellcheck="false" aria-label="Save code"></textarea>
      <div class="r"><button class="btn small" data-act="copy-code">Copy code</button><button class="btn cream small" data-act="load-code">Load pasted code</button></div>
      <div class="msg" id="codeMsg"></div></div>
    <div class="store-note ${cls}">${esc(note)}</div>
    <div class="set-col"><div class="r" style="margin:0"><button class="btn cream small" data-act="reset">Reset the tea house…</button></div>
      <div class="confirm" id="resetConfirm"><p>Really start over? Every cat, room and heart will be gone. This cannot be undone.</p>
      <div class="row" style="margin:0"><button class="btn cream small" data-act="reset-cancel">Keep everything</button><button class="btn berry small" data-act="reset-yes">Yes, reset</button></div></div></div>`;
}
