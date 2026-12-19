// Small page helpers shared by the UI modules: elements, sprites, notices (toasts and
// banners), tooltips and little bump animations. No game rules here.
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

// ---------- notices: one small pill near the top of the stage, one at a time ----------
// A new notice replaces the one showing, so nothing stacks over the scene.
let noticeT = 0;
function notice(inner, cls, ms) {
  const box = $('toasts');
  box.replaceChildren();
  const el = document.createElement('div');
  el.className = `toast ${cls}`;
  el.style.setProperty('--life', `${ms}ms`);
  el.innerHTML = inner;
  box.appendChild(el);
  clearTimeout(noticeT);
  noticeT = setTimeout(() => el.remove(), ms + 50);
}

export function toast(html, icon = 'sparkles', cls = '') {
  notice(`${img(icon)}<span>${html}</span>`, cls, 2600);
}

// A milestone or a new room: the same pill, with a title and a short line.
export function banner(title, sub, icon, cls = '') {
  notice(`${img(icon)}<span><b>${title}</b>${sub ? ` <small>${sub}</small>` : ''}</span>`, `big ${cls}`, 2600);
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
