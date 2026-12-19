// Kettle Cats: boots the page and wires the rules (logic.js), the scene (scene.js),
// the sound (audio.js), the panels (ui.js) and saving (save.js) together.
// URL options: ?manual (no real-time clock; tests drive time with __pw.advance),
// ?seed=N (seed of a new game), ?fresh (ignore the saved game).
import { Game } from './logic.js';
import { loadSprites } from './sprites.js';
import { Scene } from './scene.js';
import { audio } from './audio.js';
import { Saver } from './save.js';
import { UI } from './ui.js';
import { $, toast, diary, initTooltips } from './ui-kit.js';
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
  if (events.some((e) => e.type === 'festival')) openModal('festival', festivalHTML(g), { force: modalKind() !== 'festival' && modalKind() !== 'title' });
  return events;
}

function setGame(g) {
  state.game = g;
  ui.keys = {};
  $('diary').innerHTML = '';
  ui.setView(0);
}

function startPlay(offlineSec) {
  state.phase = 'play';
  closeModal();
  if (offlineSec > OFFLINE_MIN) {
    const off = state.game.applyOffline(offlineSec);
    flush();
    openModal('away', awayHTML(off));
  }
  saver.start(() => (state.phase === 'play' ? state.game : null));
  saver.save(state.game);
  if (!$('diary').children.length) {
    diary('tea', state.game.time > 5 ? 'Welcome back! The kettle is still warm.' : '<b>Mochi</b> puts the kettle on. Click a cat to pet it!', state.game.time);
  }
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
      toast('Save code loaded. Welcome back!', 'floppy', 'green');
    } catch (e) { msg.className = 'msg bad'; msg.textContent = e.message; }
  } else if (a === 'reset') $('resetConfirm').classList.add('on');
  else if (a === 'reset-cancel') $('resetConfirm').classList.remove('on');
  else if (a === 'reset-yes') {
    saver.clear().then(() => {
      setGame(new Game(newSeed()));
      saver.start(() => (state.phase === 'play' ? state.game : null));
      saver.save(state.game);
      closeModal();
      toast('A brand new tea house. Mochi is waiting!', 'face', 'green');
    });
  } else return false;
  return true;
}

function syncMute() {
  const b = $('muteBtn');
  b.querySelector('img').src = `assets/sprites/${audio.muted ? 'mute' : 'speaker'}.png`;
  b.classList.toggle('off', !!audio.muted);
}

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
  if (!hit) return;
  if (hit.type === 'cat') g.pet(hit.cat);
  else if (hit.type === 'bird') g.catchBird();
  else if (hit.type === 'station') ui.flashStation(hit.station);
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
  else if (ev.key === 'Enter' && modalKind() === 'title') start();
}

// The first touch or key wakes the audio before anything else handles it, so the first sound is instant.
const unlock = () => audio.unlock();
window.addEventListener('pointerdown', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });

// ---------- layout: the stage keeps 16:9 and fits the centre column ----------
function fit() {
  const panel = $('stagePanel');
  if (window.innerWidth <= 1000) { panel.style.width = ''; return; }
  const mid = document.querySelector('.col-mid');
  const used = $('rooms').offsetHeight + $('goal').offsetHeight + 90 + 30 + 12; // tabs, goal, diary (min), gaps, padding
  const w = Math.min(mid.clientWidth - 12, (mid.clientHeight - used) * 16 / 9);
  panel.style.width = `${Math.max(240, Math.floor(w)) + 12}px`;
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
  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!hiddenAt || state.phase !== 'play' || MANUAL) return;
  const gap = (Date.now() - hiddenAt) / 1000;
  hiddenAt = 0;
  if (gap > OFFLINE_MIN) { const off = state.game.applyOffline(gap); flush(); openModal('away', awayHTML(off)); }
  else if (gap > 0) state.game.step(gap);
});

// ---------- boot ----------
async function boot() {
  const fonts = Promise.all([document.fonts.load('800 20px "Baloo 2"'), document.fonts.load('600 14px Quicksand')]).catch(() => {});
  const [sprites, rec] = await Promise.all([loadSprites(), saver.load(), fonts]);
  await document.fonts.ready;
  if (rec && !FRESH) { state.game = rec.game; state.savedAt = rec.savedAt; state.hasSave = true; } else state.game = new Game(newSeed());

  scene = new Scene($('scene'), sprites);
  ui = new UI({ sprites, getGame: () => state.game, setView: (i) => { state.view = i; scene.setView(i); }, flush });
  ui.setView(0);
  initTooltips();
  syncMute();
  fit();
  window.addEventListener('resize', fit);
  new ResizeObserver(() => { const w = $('stageWrap'); scene.resize(w.clientWidth, w.clientHeight); }).observe($('stageWrap'));
  scene.resize($('stageWrap').clientWidth, $('stageWrap').clientHeight);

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

  state.phase = 'title';
  openModal('title', titleHTML(state.hasSave ? { game: state.game } : null));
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
};

boot();
