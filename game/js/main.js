// Kettle Cats: boots the page and wires the rules (logic.js), the pixel scene (scene.js),
// the sound (audio.js), the interface over it (ui.js) and saving (save.js) together.
// URL options: ?manual (no real-time clock; tests drive time with __pw.advance),
// ?seed=N (seed of a new game), ?fresh (ignore the saved game).
import { Game } from './logic.js';
import { loadSprites } from './sprites.js';
import { Scene } from './scene.js';
import { audio } from './audio.js';
import { Saver } from './save.js';
import { UI } from './ui.js';
import { $, toast, initTooltips, pix } from './ui-kit.js';
import { openModal, closeModal, modalKind, titleHTML, awayHTML, festivalHTML, settingsHTML } from './ui-modals.js';

const params = new URLSearchParams(location.search);
const MANUAL = params.has('manual');
const FRESH = params.has('fresh');
const newSeed = () => (params.has('seed') ? Number(params.get('seed')) || 1 : Math.floor(Math.random() * 1e9) + 1);
const OFFLINE_MIN = 60; // seconds away before the "while you were away" card

const state = { phase: 'loading', game: null, view: 0, savedAt: 0, hasSave: false };
let scene = null;
let ui = null;
let hiddenAt = 0;
let art = null; // pixel portraits for the modals
const ICONS = { // dock and chip icons: pixel sprites from the atlas
  coin: () => pix('coin', 3), heart: () => pix('heart', 3), stations: () => pix('dish_tea', 2),
  cats: () => pix('cat_icon', 1), decor: () => pix('candles_0', 1), hats: () => pix('hat_tophat', 3),
};

// ---------- saving ----------
const saver = new Saver({
  onSaved(ok, where) {
    const el = $('saved');
    el.classList.toggle('warn', where === 'memory');
    el.querySelector('span').textContent = where === 'memory' ? 'Not saved' : 'Saved';
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('flash'), 1400);
  },
});

// ---------- events from the rules to everything that shows or sounds ----------
function flush() {
  const g = state.game;
  const events = g.drain();
  if (!events.length) return events;
  scene.handle(events, g);
  audio.handle(events);
  ui.handle(events, g);
  if (events.some((e) => e.type === 'festival')) openModal('festival', festivalHTML(g, art), { force: modalKind() !== 'festival' && modalKind() !== 'title' });
  return events;
}

function setGame(g) {
  state.game = g;
  ui.keys = {};
  ui.setView(0);
}

function startPlay(offlineSec) {
  state.phase = 'play';
  closeModal();
  if (offlineSec > OFFLINE_MIN) {
    const off = state.game.applyOffline(offlineSec);
    flush();
    openModal('away', awayHTML(off, art));
  }
  saver.start(() => (state.phase === 'play' ? state.game : null));
  saver.save(state.game);
  if (state.game.time < 5) toast('<b>Mochi</b> puts the kettle on. Tap a cat to pet it!', 'dish_tea');
  ui.render(0, true);
}

function start() { // Continue (or start a new tea house when there is no save)
  if (state.phase !== 'title') return;
  startPlay(state.hasSave ? (Date.now() - state.savedAt) / 1000 : 0);
}

function startNew() {
  setGame(new Game(newSeed()));
  state.hasSave = false;
  state.phase = 'title';
  startPlay(0);
}

// ---------- settings ----------
function openSettings() {
  openModal('settings', settingsHTML({
    volume: audio.volume ?? 0.7, muted: !!audio.muted, music: !!audio.musicOn, rain: !!audio.rainOn, where: saver.where,
  }), { force: true });
  $('codeOut').value = Saver.exportCode(state.game);
}

function settingsAct(a, t) {
  if (a === 'set-sound') { audio.setMuted(!audio.muted); t.classList.toggle('on', !audio.muted); syncMute(); }
  else if (a === 'set-music') t.classList.toggle('on', audio.music(!audio.musicOn));
  else if (a === 'set-rain') t.classList.toggle('on', audio.rain(!audio.rainOn));
  else if (a === 'copy-code') {
    const box = $('codeOut');
    box.value = Saver.exportCode(state.game);
    box.select();
    const done = () => { const m = $('codeMsg'); m.className = 'msg'; m.textContent = 'Copied! Keep it somewhere safe.'; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(box.value).then(done, () => { document.execCommand('copy'); done(); });
    else { document.execCommand('copy'); done(); }
  } else if (a === 'load-code') {
    const msg = $('codeMsg');
    try {
      const { game } = Saver.importCode($('codeOut').value);
      setGame(game);
      saver.save(game);
      closeModal();
      toast('Save code loaded. Welcome back!', 'cat_icon', 'green');
    } catch (e) { msg.className = 'msg bad'; msg.textContent = e.message; }
  } else if (a === 'reset') $('resetConfirm').classList.add('on');
  else if (a === 'reset-cancel') $('resetConfirm').classList.remove('on');
  else if (a === 'reset-yes') {
    saver.clear().then(() => {
      setGame(new Game(newSeed()));
      saver.start(() => (state.phase === 'play' ? state.game : null));
      saver.save(state.game);
      closeModal();
      toast('A brand new tea house. Mochi is waiting!', 'cat_icon', 'green');
    });
  } else return false;
  return true;
}

function syncMute() { $('muteBtn').classList.toggle('off', !!audio.muted); }

// ---------- input ----------
function canvasPoint(ev) {
  const r = $('scene').getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}

function onCanvasDown(ev) {
  if (state.phase !== 'play' || modalKind()) return;
  const p = canvasPoint(ev);
  const g = state.game;
  const hit = scene.hit(p.x, p.y, g);
  if (!hit) { ui.closePop(); ui.closeSheet(); return; }
  if (hit.type === 'cat') g.pet(hit.cat);
  else if (hit.type === 'bird') g.catchBird();
  else if (hit.type === 'station') { if (ui.pop === hit.station) ui.closePop(); else { audio.play('click'); ui.openPop(hit.station); } }
  flush();
  ui.render(0, true);
}

function onClick(ev) {
  const t = ev.target.closest('[data-act],[data-tab]');
  if (!t || t.disabled) return;
  const a = t.dataset.act;
  if (t.tagName === 'BUTTON') audio.play('click');
  if (a === 'start') start();
  else if (a === 'new') { if (state.hasSave) $('newConfirm').classList.add('on'); else startNew(); }
  else if (a === 'new-cancel') $('newConfirm').classList.remove('on');
  else if (a === 'new-yes') startNew();
  else if (a === 'close') closeModal();
  else if (a === 'mute') { audio.setMuted(!audio.muted); syncMute(); }
  else if (a === 'settings') openSettings();
  else if (settingsAct(a, t)) { /* handled */ }
  else if (state.phase === 'play') { const ok = ui.act(t); if (ok === false) audio.play('error'); }
}

function onKey(ev) {
  if (ev.target.closest && ev.target.closest('input,textarea,select')) return;
  if (ev.key === 'm' || ev.key === 'M') { audio.setMuted(!audio.muted); syncMute(); return; }
  const n = Number(ev.key);
  if (state.phase === 'play' && n >= 1 && n <= 4) ui.setView(n - 1);
  else if (ev.key === 'Escape' && ['away', 'settings', 'festival'].includes(modalKind())) closeModal();
  else if (ev.key === 'Escape' && !modalKind()) { if (ui.pop) ui.closePop(); else ui.closeSheet(); }
  else if (ev.key === 'Enter' && modalKind() === 'title') start();
}

// The first touch or key wakes the audio before anything else handles it, so the first sound is instant.
const unlock = () => audio.unlock();
window.addEventListener('pointerdown', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });

// ---------- layout: the room fills the window at the biggest whole-number scale ----------
// On a tall window (phones) the dock sits under the scene instead of over it.
function fit() {
  const tall = window.innerWidth / window.innerHeight < 1.2;
  document.body.classList.toggle('tall', tall);
  const k = scene.fit(window.innerWidth, window.innerHeight - (tall ? 230 : 0), tall);
  const st = $('stage'), pan = 320 * k > window.innerWidth;
  st.classList.toggle('pan', pan);
  if (pan) st.scrollLeft = (320 * k - window.innerWidth) / 2;
}

// ---------- the loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
  last = now;
  const g = state.game;
  if (state.phase === 'play' && !MANUAL && !document.hidden) g.step(dt);
  if (state.phase === 'play') flush();
  scene.update(dt, g);
  scene.draw(g);
  ui.render(dt);
  // A calm room needs few frames: ask for the next one only after 1/30 s (something moves) or
  // 1/15 s (it only simmers), so the browser does not draw and composite 60 a second for nothing.
  const wait = 1000 / (state.phase === 'play' ? scene.fps(g) : 15);
  setTimeout(() => requestAnimationFrame(frame), wait - 8);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!hiddenAt || state.phase !== 'play' || MANUAL) return;
  const gap = (Date.now() - hiddenAt) / 1000;
  hiddenAt = 0;
  if (gap > OFFLINE_MIN) { const off = state.game.applyOffline(gap); flush(); openModal('away', awayHTML(off, art)); }
  else if (gap > 0) state.game.step(gap);
});

// ---------- boot ----------
async function boot() {
  const fonts = Promise.all([document.fonts.load('20px "Jersey 15"'), document.fonts.load('600 14px Quicksand')]).catch(() => {});
  const [sprites, rec] = await Promise.all([loadSprites(), saver.load(), fonts]);
  await document.fonts.ready;
  if (rec && !FRESH) { state.game = rec.game; state.savedAt = rec.savedAt; state.hasSave = true; } else state.game = new Game(newSeed());

  scene = new Scene($('scene'), sprites, $('fx'));
  ui = new UI({ sprites, getGame: () => state.game, setView: (i) => { state.view = i; scene.setView(i); }, flush, stationRect: (id) => scene.stationRect(id, state.game) });
  art = { cat: sprites.portrait('ginger'), cat2: sprites.portrait('midnight', 'nap'), pix };
  for (const el of document.querySelectorAll('i.px-ico')) el.outerHTML = ICONS[el.classList[1]]();
  ui.setView(0);
  initTooltips();
  syncMute();
  fit();
  window.addEventListener('resize', fit);

  const canvas = $('scene');
  canvas.addEventListener('pointerdown', onCanvasDown);
  canvas.addEventListener('mousemove', (ev) => {
    const p = canvasPoint(ev);
    const hit = state.phase === 'play' ? scene.hit(p.x, p.y, state.game) : null;
    canvas.classList.toggle('hover', !!hit && (hit.type === 'cat' || hit.type === 'bird'));
  });
  document.addEventListener('click', onClick);
  document.addEventListener('change', (ev) => { if (state.phase === 'play' && ev.target.matches('select')) ui.change(ev.target); });
  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'vol') { const v = Number(ev.target.value); ev.target.style.setProperty('--v', `${v}%`); audio.setVolume(v / 100); }
  });
  document.addEventListener('keydown', onKey);
  $('modal').addEventListener('pointerdown', (ev) => { if (ev.target.id === 'modal' && ['away', 'settings', 'festival'].includes(modalKind())) closeModal(); });
  // a click outside the sheet (but not on the dock or the room itself) folds it away
  document.addEventListener('pointerdown', (ev) => {
    if (!ui.open || modalKind() || ev.target.closest('#sheet, .dock, .hud, #scene, #pop, .tip')) return;
    ui.closeSheet();
  });

  state.phase = 'title';
  openModal('title', titleHTML(state.hasSave ? { game: state.game } : null, art));
  ui.render(0, true);
  requestAnimationFrame(frame);
  $('loading').classList.add('gone');
  document.body.dataset.ready = '1';
}

// Hooks for the browser smoke test (tests/smoke.mjs). Keep these.
window.__pw = {
  state,
  get game() { return state.game; },
  advance(sec) { state.game.step(sec); flush(); ui.render(0, true); return state.game.time; },
  catPoint(id) { return scene.catPoint(id, state.game); },
  birdPoint() { return scene.birdPoint(state.game); },
  save() { return saver.save(state.game); },
  async load() { const rec = await saver.load(); if (!rec) return false; setGame(rec.game); state.savedAt = rec.savedAt; return true; },
  view(i) { return ui.setView(i); },
  get ui() { return ui; },
  scene: () => scene,
};

boot();
