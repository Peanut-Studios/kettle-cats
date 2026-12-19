// Small page helpers shared by the UI modules: elements, sprites, toasts, banners,
// the diary, tooltips and little bump animations. No game rules here.
import { THEME } from './data.js';

export const $ = (id) => document.getElementById(id);
export const SPR = (id) => `assets/sprites/${id}.png`;
export const img = (id, cls = '') => `<img src="${SPR(id)}" alt=""${cls ? ` class="${cls}"` : ''}>`;
export const coin = (n) => `${img('coin')}${n}`;
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Sets text / attributes only when they change, so per-frame updates stay cheap.
export function setText(el, v) { if (el && el.textContent !== v) el.textContent = v; }
export function setHTML(el, v) { if (el && el._html !== v) { el._html = v; el.innerHTML = v; } }
export function setWidth(el, f) {
  if (!el) return;
  const w = `${Math.max(0, Math.min(100, f * 100)).toFixed(1)}%`;
  if (el._w !== w) { el._w = w; el.style.width = w; }
}
export function setDisabled(el, d) { if (el && el.disabled !== d) el.disabled = d; }
export function toggle(el, cls, on) { if (el && el.classList.contains(cls) !== on) el.classList.toggle(cls, on); }

// Replays a one-shot CSS animation class (bump, wiggle, flash) without stacking.
export function pulse(el, cls) {
  if (!el || el.classList.contains(cls)) return;
  el.classList.add(cls);
  const done = () => el.classList.remove(cls);
  el.addEventListener('animationend', done, { once: true });
  setTimeout(done, 900);
}

// ---------- toasts ----------
export function toast(html, icon = 'sparkles', cls = '') {
  const box = $('toasts');
  while (box.children.length >= 2) box.firstChild.remove();
  const el = document.createElement('div');
  el.className = `toast ${cls}`;
  el.innerHTML = `${img(icon)}<span>${html}</span>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3700);
}

// ---------- banners over the stage ----------
export function banner(title, sub, icon, cls = '') {
  const box = $('banners');
  while (box.children.length >= 2) box.firstChild.remove();
  const el = document.createElement('div');
  el.className = `banner ${cls}`;
  el.innerHTML = `${img(icon)}<div><div class="bt">${title}</div>${sub ? `<div class="bs">${sub}</div>` : ''}</div>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3100);
}

// ---------- diary (a short log of what happened) ----------
export function clockOf(time) {
  const f = ((time % THEME.dayLength) + THEME.dayLength) % THEME.dayLength / THEME.dayLength;
  const mins = Math.floor((f * 24 * 60 + 6 * 60) % (24 * 60)); // day starts at 6:00
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

export function diary(icon, html, time, key = '') {
  const list = $('diary');
  const first = list.firstElementChild;
  if (key && first && first.dataset.key === key) { // merge repeats (a station levelling up again)
    first.querySelector('span').innerHTML = html;
    first.querySelector('time').textContent = clockOf(time);
    return;
  }
  const li = document.createElement('li');
  li.dataset.key = key;
  li.innerHTML = `${img(icon)}<span>${html}</span><time>${clockOf(time)}</time>`;
  list.prepend(li);
  while (list.children.length > 12) list.lastChild.remove();
}

// ---------- tooltips: any element with data-tip (HTML allowed) ----------
export function initTooltips() {
  const tip = $('tip');
  let cur = null;
  const place = (ev) => {
    const x = Math.min(window.innerWidth - tip.offsetWidth - 8, ev.clientX + 14);
    const y = ev.clientY + 18 + tip.offsetHeight > window.innerHeight - 8 ? ev.clientY - tip.offsetHeight - 12 : ev.clientY + 18;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  };
  document.addEventListener('mousemove', (ev) => {
    const el = ev.target.closest && ev.target.closest('[data-tip]');
    const html = el && el.dataset.tip;
    if (!html) { if (cur) { tip.classList.remove('on'); cur = null; } return; }
    if (cur !== el || tip._html !== html) { tip._html = html; tip.innerHTML = html; tip.classList.add('on'); cur = el; }
    place(ev);
  });
  document.addEventListener('pointerdown', () => { tip.classList.remove('on'); cur = null; });
}
