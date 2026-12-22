// The page over the scene: chips, the goal pill, the dock (rooms, Stations / Cats / Decor /
// Hats), the sheet those open, the station popover and reactions to game events (one notice at
// a time). Panels are rebuilt only when their structure changes (keyed); numbers update in
// place, so an open <select> is never destroyed under the player's cursor.
import {
  RULES, ROOMS, STATIONS, DECOR, HATS, KINDS, STATION_BY_ID, CAT_BY_ID, DECOR_BY_ID, HAT_BY_ID, fmt, fmtTime,
} from './data.js';
import { friendLevel } from './logic.js';
import {
  $, pix, coin, heart, esc, setText, setHTML, setWidth, setDisabled, toggle, pulse, toast, banner,
} from './ui-kit.js';
import { ATLAS } from './atlas.js';

const BY_ROOM = ROOMS.map((_, i) => STATIONS.filter((s) => s.room === i));
const LOCK = '<svg class="lock" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/><rect x="3" y="7" width="10" height="7" fill="currentColor"/></svg>';
const TITLES = { stations: 'Stations', cats: 'Cats', decor: 'Decor', hats: 'Hats' };
const pct = (x) => `${Math.round(x * 100)}%`;
// Icons are the scene's own pixel sprites (data.js `sprite` ids in ATLAS); big ones at 1x.
// A decor piece too big for its tile (the cherry tree) has a crop of itself, `icon_<id>`.
export const stIcon = (s, k = 2) => pix(s.sprite, ATLAS[s.sprite][2] > 20 ? 1 : k);
const decorIcon = (d) => {
  const id = ATLAS[`icon_${d.id}`] ? `icon_${d.id}` : d.sprite;
  const r = ATLAS[id];
  const k = [3, 2].find((n) => r[3] * n <= 66 && r[2] * n <= 128) || 1;
  return pix(id, k);
};
const hatIcon = (h, k = 3) => pix(h.sprite, k);

export class UI {
  constructor({ sprites, getGame, setView, flush, stationRect }) {
    this.sprites = sprites;
    this.getGame = getGame;
    this.setViewCb = setView;
    this.flush = flush; // drains game events after an action (main.js)
    this.stationRect = stationRect; // scene: where a station is on screen
    this.view = 0;
    this.mult = 1;
    this.tab = 'stations';
    this.open = false; // the sheet
    this.pop = null; // station id with its popover open
    this.keys = {};
    this.slowT = 0;
    this.coinT = 0;
    this.shown = { coins: '', hearts: '' };
  }

  get game() { return this.getGame(); }

  portrait(catId, cls = 'cat') {
    const coat = CAT_BY_ID[catId].coat;
    return `<img src="${this.sprites.portrait(coat)}" alt="" class="${cls}">`;
  }

  // ---------- render: cheap per-frame parts and keyed panels at ~8 Hz ----------
  render(dt = 0, force = false) {
    const g = this.game;
    if (!g) return;
    this.renderTop(g);
    this.slowT -= dt;
    if (!force && this.slowT > 0) return;
    this.slowT = 0.125;
    this.renderDock(g);
    this.renderGoal(g);
    this.renderAlerts(g);
    this.renderPop(g);
    if (!this.open) return;
    if (this.tab === 'stations') this.renderStations(g);
    else if (this.tab === 'cats') this.renderCats(g);
    else if (this.tab === 'decor') this.renderDecor(g);
    else this.renderHats(g);
  }

  keyChanged(name, key) {
    if (this.keys[name] === key) return false;
    this.keys[name] = key;
    return true;
  }

  // A pane with a focused <select> (dropdown open) waits before it is rebuilt.
  busy(el) { const a = document.activeElement; return a && a.tagName === 'SELECT' && el.contains(a); }

  renderTop(g) {
    const c = fmt(g.coins);
    if (c !== this.shown.coins) { this.shown.coins = c; setText($('coins'), c); }
    setText($('rate'), fmt(g.rate()));
    const h = fmt(g.hearts);
    if (h !== this.shown.hearts) {
      const up = Number(g.hearts) > (this.shown.heartsN ?? g.hearts);
      this.shown.hearts = h;
      setText($('hearts'), h);
      if (up) pulse($('chipHearts'), 'wiggle');
    }
    this.shown.heartsN = g.hearts;
    toggle($('chipParty'), 'on', g.party > 0);
    if (g.party > 0) setText($('party'), `${Math.ceil(g.party)}s`);
  }

  // ---------- the dock: rooms (◀ name ▶, pips, unlock) ----------
  renderDock(g) {
    const next = g.rooms < ROOMS.length ? g.rooms : -1;
    const can = next >= 0 && g.canUnlockRoom(next);
    const key = `${g.rooms}|${this.view}|${can}`;
    if (!this.keyChanged('dock', key)) return;
    const r = ROOMS[this.view];
    setText($('roomName'), r.name);
    $('roomName').parentElement.dataset.tip = `<h4>${r.name}</h4>${esc(r.blurb)}`;
    $('pips').innerHTML = ROOMS.map((room, i) => (i < g.rooms
      ? `<button class="pip${i === this.view ? ' on' : ''}" data-act="view" data-room="${i}" aria-label="${room.name}" data-tip="${room.name} <kbd>${i + 1}</kbd>"></button>`
      : `<i class="pip locked"></i>`)).join('');
    const [prev, nextBtn] = document.querySelectorAll('[data-act="step"]');
    setDisabled(prev, this.view <= 0);
    setDisabled(nextBtn, this.view >= g.rooms - 1);
    let u = '';
    if (next >= 0) {
      const nr = ROOMS[next];
      const tip = `<h4>${nr.name}</h4>${esc(nr.blurb)}<br>Opens for <b>${fmt(nr.cost)}</b> coins.`;
      u = can
        ? `<button class="unlock can" data-act="room" data-room="${next}" data-tip="${tip}">Open ${nr.name}<span class="cost">${coin(fmt(nr.cost))}</span></button>`
        : `<span class="unlock" data-tip="${tip}">${LOCK}<span class="cost">${coin(fmt(nr.cost))}</span></span>`;
    }
    $('unlock').innerHTML = u;
  }

  // ---------- station cards (Stations sheet and the popover) ----------
  renderStations(g) {
    const box = $('stations');
    const list = BY_ROOM[this.view];
    setText($('stationsSub'), ROOMS[this.view].name);
    const key = `${this.view}|${this.cardKey(g, list)}`;
    if (this.keyChanged('stations', key)) {
      box.innerHTML = list.map((s) => this.stationHTML(g, s)).join('');
      this.stEls = this.bindCards(box, list);
    }
    for (const s of list) this.updateCard(g, s, this.stEls[s.id]);
  }

  cardKey(g, list) {
    return list.map((s) => {
      const c = g.catOn(s.id);
      return `${g.isBuilt(s.id) ? 1 : 0}:${c ? c.id : ''}:${c && c.hat ? c.hat : ''}`;
    }).join(',') + `|${g.cats.length}`;
  }

  bindCards(box, list) {
    const els = {};
    for (const s of list) {
      const root = box.querySelector(`[data-st="${s.id}"]`);
      if (!root) continue;
      const f = (n) => root.querySelector(`[data-f="${n}"]`);
      els[s.id] = { root, lvl: f('lvl'), pbar: f('pbar'), prog: f('prog'), rate: f('rate'), ulbl: f('ulbl'), ucost: f('ucost'), btn: root.querySelector('button.btn') };
    }
    return els;
  }

  updateCard(g, s, el) {
    if (!el) return;
    if (!g.isBuilt(s.id)) { setDisabled(el.btn, !g.canBuild(s.id)); return; }
    const info = g.stationInfo(s.id);
    setText(el.lvl, String(info.level));
    setText(el.rate, info.working ? `${fmt(info.rate)}/s` : 'idle');
    toggle(el.rate, 'idle', !info.working);
    toggle(el.root, 'purr', info.purring);
    const busy = info.working && info.dishTime < 0.45;
    toggle(el.pbar, 'busy', busy);
    if (!busy) setWidth(el.prog, info.prog);
    const uc = g.upgradeCost(s.id, this.mult);
    setText(el.ulbl, this.mult === 1 ? 'Upgrade' : `+${uc.n} Lv`);
    setHTML(el.ucost, coin(fmt(uc.cost)));
    setDisabled(el.btn, uc.cost > g.coins);
    el.root.dataset.tip = this.stationTip(g, info);
  }

  stationHTML(g, s) {
    const kind = `k-${s.kind}`;
    if (!g.isBuilt(s.id)) {
      return `<div class="st unbuilt ${kind}" data-st="${s.id}" data-tip="<h4>${s.name}</h4>Cooks ${s.dish.toLowerCase()} (${KINDS[s.kind].name.toLowerCase()}). ${g.cats.some((c) => !c.station) ? 'A lounging cat will walk over and start cooking.' : 'Adopt a cat at the door to run it.'}">
        <div class="st-ico">${stIcon(s)}</div>
        <div class="st-mid"><div class="st-name">${s.name}</div><div class="st-cat">Not built yet</div></div>
        <button class="btn" data-act="build" data-station="${s.id}"><span>Build</span><span class="cost">${coin(fmt(s.cost))}</span></button></div>`;
    }
    const cat = g.catOn(s.id);
    const def = cat && CAT_BY_ID[cat.id];
    const who = cat
      ? `${this.portrait(cat.id)}<span class="nm">${def.name}</span>${def.fav === s.kind ? '<span class="fav" title="Favourite dish">★</span>' : ''}${cat.hat ? hatIcon(HAT_BY_ID[cat.hat], 2) : ''}`
      : '<span class="none">No cat yet</span>';
    return `<div class="st ${kind}" data-st="${s.id}">
      <div class="st-ico">${stIcon(s)}</div>
      <div class="st-mid"><div class="st-name">${s.name} <span class="lvl">Lv <b data-f="lvl">1</b></span></div><div class="st-cat">${who}</div></div>
      <button class="btn" data-act="upgrade" data-station="${s.id}"><span data-f="ulbl">Upgrade</span><span class="cost" data-f="ucost"></span></button>
      <div class="bar slim" data-f="pbar"><i data-f="prog"></i></div><span class="st-rate" data-f="rate"></span></div>`;
  }

  stationTip(g, info) {
    const s = info.def;
    let t = `<h4>${s.name}</h4>Cooks a <b>${s.dish}</b> every ${info.dishTime < 1 ? info.dishTime.toFixed(2) : info.dishTime.toFixed(1)} s for <b>${fmt(info.dishValue)}</b> coins.`;
    t += `<br>Speed <em>x${info.speed}</em>${info.nextMilestone ? `, <em>x${info.speed * 2}</em> at Lv ${info.nextMilestone}` : ' (every milestone reached)'}`;
    if (info.cat) {
      const cat = info.cat;
      const d = CAT_BY_ID[cat.id];
      const parts = [];
      if (d.fav === s.kind) parts.push(`favourite x${RULES.favMult}`);
      const fl = friendLevel(cat.pets);
      if (fl) parts.push(`friend Lv ${fl} +${Math.round(fl * RULES.friendPerLevel * 100)}%`);
      if (cat.hat) parts.push(`${HAT_BY_ID[cat.hat].name} +${pct(HAT_BY_ID[cat.hat].bonus)}`);
      t += `<br>${d.name}: ${parts.length ? `<em>${parts.join(', ')}</em>` : 'no bonus yet'}`;
      if (info.purring) t += '<br><em>Purring: x2!</em>';
    } else t += '<br><span class="warn">No cat: it does not cook.</span>';
    return t;
  }

  // ---------- the station popover (click a station in the room) ----------
  openPop(id) {
    if (this.open) this.closeSheet();
    this.pop = id;
    this.keys.pop = null;
    this.renderPop(this.game);
  }

  closePop() {
    if (!this.pop) return;
    this.pop = null;
    const el = $('pop');
    el.classList.remove('on');
    el.innerHTML = '';
  }

  renderPop(g) {
    if (!this.pop) return;
    const s = STATION_BY_ID[this.pop];
    if (s.room !== this.view) { this.closePop(); return; }
    const el = $('pop');
    const key = `${s.id}|${this.cardKey(g, [s])}|${this.mult}`;
    if (this.keyChanged('pop', key)) {
      const mult = g.isBuilt(s.id) ? `<div class="mult small">${['1', '10', 'max'].map((m) => `<button class="mult-btn${String(this.mult) === m ? ' on' : ''}" data-act="mult" data-mult="${m}">${m === 'max' ? 'Max' : `x${m}`}</button>`).join('')}</div>` : '';
      el.innerHTML = `<button class="x-btn" data-act="close-pop" aria-label="Close">&times;</button>${this.stationHTML(g, s)}${mult}`;
      this.popEls = this.bindCards(el, [s]);
      el.classList.add('on');
    }
    this.updateCard(g, s, this.popEls[s.id]);
    // place it beside the station, inside the scene
    const r = this.stationRect(s.id);
    const box = el.parentElement;
    if (!r) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const bw = box.clientWidth, bh = box.clientHeight;
    let x = r.x + r.w + 10;
    if (x + w > bw - 8) x = r.x - w - 10;
    x = Math.max(8, Math.min(bw - w - 8, x));
    const y = Math.max(8, Math.min(bh - h - 8, r.y + r.h / 2 - h / 2));
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  }

  // ---------- cats ----------
  renderCats(g) {
    const pane = $('pane-cats');
    const built = STATIONS.filter((s) => g.isBuilt(s.id)).map((s) => s.id).join(',');
    const key = `${g.door[0] || ''}|${built}|` + g.cats.map((c) => `${c.id}:${c.station || ''}:${c.hat || ''}`).join(',');
    if (!this.busy(pane) && this.keyChanged('cats', key)) {
      const top = pane.scrollTop;
      pane.innerHTML = this.doorHTML(g) + `<div class="sec-h">Your cats <small data-f="count"></small></div><div class="list">`
        + g.cats.map((c) => this.catHTML(g, c)).join('') + '</div>';
      pane.scrollTop = top;
    }
    const adopt = pane.querySelector('[data-act="adopt"]');
    if (adopt) setDisabled(adopt, !g.canAdopt());
    const working = g.cats.filter((c) => c.station).length;
    setText(pane.querySelector('[data-f="count"]'), `${g.cats.length} · ${working} cooking`);
    for (const c of g.cats) {
      const card = pane.querySelector(`[data-cat="${c.id}"]`);
      if (!card) continue;
      const lv = friendLevel(c.pets);
      const need = RULES.friendLevels[lv];
      const prev = lv ? RULES.friendLevels[lv - 1] : 0;
      setText(card.querySelector('[data-f="flv"]'), String(lv));
      setWidth(card.querySelector('[data-f="fbar"]'), need ? (c.pets - prev) / (need - prev) : 1);
      toggle(card, 'purr', c.purr > 0);
      const sel = card.querySelector('select');
      if (sel && document.activeElement !== sel && sel.value !== (c.station || '')) sel.value = c.station || '';
    }
  }

  doorHTML(g) {
    const id = g.nextAtDoor();
    if (!id) return '<div class="door empty">Every cat in town has a home here now. ♥</div>';
    const d = CAT_BY_ID[id];
    return `<div class="door k-${d.fav}" data-tip="<h4>${d.name}</h4>${esc(d.bio)}<br>Loves ${KINDS[d.fav].name.toLowerCase()} dishes: cooks <em>x${RULES.favMult}</em> on a ${KINDS[d.fav].name} station.">
      <div class="pic">${this.portrait(id)}</div>
      <div class="door-mid"><div class="door-kicker">At the door</div><div class="door-name">${d.name}</div><div class="door-bio">${esc(d.bio)}</div></div>
      <button class="btn" data-act="adopt"><span>Adopt</span><span class="cost">${coin(fmt(g.adoptCost()))}</span></button></div>`;
  }

  catHTML(g, c) {
    const d = CAT_BY_ID[c.id];
    const opts = [`<option value="">Lounging · +${RULES.loungeCozy} Cozy</option>`];
    for (let r = 0; r < g.rooms; r++) {
      const sts = BY_ROOM[r].filter((s) => g.isBuilt(s.id));
      if (!sts.length) continue;
      opts.push(`<optgroup label="${ROOMS[r].name}">`);
      for (const s of sts) {
        const other = g.catOn(s.id);
        const tag = other && other.id !== c.id ? ` · swap with ${CAT_BY_ID[other.id].name}` : '';
        opts.push(`<option value="${s.id}"${c.station === s.id ? ' selected' : ''}>${s.name}${s.kind === d.fav ? ' ★' : ''}${tag}</option>`);
      }
      opts.push('</optgroup>');
    }
    const hat = c.hat ? hatIcon(HAT_BY_ID[c.hat], 2).replace('class="px ', 'class="px hat ') : '';
    const zz = c.station ? '' : '<span class="zz">z</span>';
    return `<div class="lrow cat-card k-${d.fav}" data-cat="${c.id}" data-tip="<h4>${d.name}</h4>${esc(d.bio)}<br>Favourite: <em>${KINDS[d.fav].name}</em> (x${RULES.favMult}). Pet ${d.name} in the room to grow your friendship (+${Math.round(RULES.friendPerLevel * 100)}% per level).">
      <div class="pic">${this.portrait(c.id)}${hat}${zz}</div>
      <div class="cc-mid"><div class="cc-top"><span class="cc-name">${d.name}</span><i class="kdot"></i>
        <span class="friend">${pix('heart', 2)}<b data-f="flv">0</b><span class="bar"><i data-f="fbar"></i></span></span></div>
      <select class="sel" data-assign="${c.id}" aria-label="Station for ${d.name}">${opts.join('')}</select></div></div>`;
  }

  // ---------- decor (with the Cozy total) ----------
  renderDecor(g) {
    const pane = $('pane-decor');
    const key = `${g.rooms}|${g.decor.join(',')}`;
    if (this.keyChanged('decor', key)) {
      const top = pane.scrollTop;
      let h = `<div class="pane-h" data-tip="<h4>Cozy</h4>Every point of Cozy adds ${Math.round(RULES.cozyPer * 100)}% to all income. Decor and lounging cats add Cozy.">
        <div class="ph-title">Cozy <b data-f="cozy"></b></div><span class="ph-sub" data-f="cozym"></span></div>`;
      ROOMS.forEach((r, i) => {
        const items = DECOR.filter((d) => d.room === i);
        if (i >= g.rooms) { h += `<div class="sec-h locked">${LOCK}<span>${r.name}</span><small>opens with the room</small></div>`; return; }
        const owned = items.filter((d) => g.decor.includes(d.id)).length;
        if (owned === items.length) {
          h += `<div class="sec-h done">${r.name}<small>✓ all placed</small></div>`;
          return;
        }
        h += `<div class="sec-h">${r.name}<small>${owned}/4 placed</small></div><div class="grid2">`;
        for (const d of items) {
          const own = g.decor.includes(d.id);
          const foot = own ? '<div class="placed">✓ Placed</div>'
            : `<button class="btn small" data-act="decor" data-item="${d.id}">${heart(fmt(d.hearts))}</button>`;
          h += `<div class="tile${own ? ' owned' : ''}" data-item-tile="${d.id}" data-tip="<h4>${d.name}</h4>+${d.cozy} Cozy: all income +${Math.round(d.cozy * RULES.cozyPer * 100)}%.">
            <div class="ti">${decorIcon(d)}</div><div class="tn">${d.name}</div><div class="tc">+${d.cozy} Cozy</div>${foot}</div>`;
        }
        h += '</div>';
      });
      pane.innerHTML = h;
      pane.scrollTop = top;
    }
    setText(pane.querySelector('[data-f="cozy"]'), String(g.cozy()));
    setText(pane.querySelector('[data-f="cozym"]'), `income x${g.cozyMult().toFixed(2)}`);
    for (const b of pane.querySelectorAll('[data-act="decor"]')) setDisabled(b, !g.canBuyDecor(b.dataset.item));
  }

  // ---------- hats ----------
  renderHats(g) {
    const pane = $('pane-hats');
    const key = `${Object.keys(g.hats).join(',')}|${g.cats.map((c) => `${c.id}:${c.hat || ''}`).join(',')}`;
    if (!this.busy(pane) && this.keyChanged('hats', key)) {
      let h = '<div class="hint">A cat in a hat cooks faster at its station.</div><div class="list">';
      for (const hat of HATS) {
        const own = hat.id in g.hats;
        let foot;
        if (own) {
          const opts = ['<option value="">On the hat stand</option>'];
          for (const c of g.cats) {
            const d = CAT_BY_ID[c.id];
            const has = c.hat && c.hat !== hat.id ? ` · swap ${HAT_BY_ID[c.hat].name}` : '';
            opts.push(`<option value="${c.id}">${d.name}${c.station ? ` · ${STATION_BY_ID[c.station].name}` : ' · lounging'}${has}</option>`);
          }
          foot = `<select class="sel" data-wear="${hat.id}" aria-label="Who wears the ${hat.name}">${opts.join('')}</select>`;
        } else {
          foot = `<button class="btn small" data-act="buy-hat" data-hat="${hat.id}">${heart(fmt(hat.hearts))}</button>`;
        }
        const top = `<div class="hn"><span>${hat.name}</span><small class="hb">+${pct(hat.bonus)} at its station</small></div>`;
        h += `<div class="lrow hat-card${own ? ' owned' : ''}"><div class="pic">${hatIcon(hat)}</div>
          ${own ? `<div class="hc-mid">${top}${foot}</div>` : `<div class="hc-mid">${top}</div>${foot}`}</div>`;
      }
      pane.innerHTML = `${h}</div>`;
    }
    for (const b of pane.querySelectorAll('[data-act="buy-hat"]')) setDisabled(b, !g.canBuyHat(b.dataset.hat));
    for (const sel of pane.querySelectorAll('select[data-wear]')) {
      const v = g.hats[sel.dataset.wear] || '';
      if (document.activeElement !== sel && sel.value !== v) sel.value = v;
    }
  }

  // ---------- the goal pill ----------
  renderGoal(g) {
    const goal = g.goal();
    setText($('goalText'), goal.text);
    const num = goal.kind === 'festival' ? `Lv ${goal.have} / ${goal.need}` : goal.kind === 'done' ? `${fmtTime(g.festivalTime || g.time)}` : `${fmt(Math.min(goal.have, goal.need))} / ${fmt(goal.need)}`;
    setText($('goalNum'), num);
    setWidth($('goalFill'), goal.need ? goal.have / goal.need : 1);
    toggle($('goal'), 'done', goal.kind === 'done');
  }

  // A quiet dot on a dock button when something there wants a look.
  renderAlerts(g) {
    const freeStation = STATIONS.some((s) => g.isBuilt(s.id) && !g.catOn(s.id)) && g.cats.some((c) => !c.station);
    const alerts = {
      stations: BY_ROOM.some((list, r) => r < g.rooms && r !== this.view && list.some((s) => g.canBuild(s.id))),
      cats: g.canAdopt() || freeStation,
      decor: DECOR.some((d) => g.canBuyDecor(d.id)),
      hats: HATS.some((h) => g.canBuyHat(h.id)) || Object.values(g.hats).some((c) => c === null),
    };
    for (const t of document.querySelectorAll('.dock-btn')) toggle(t, 'alert', !!alerts[t.dataset.tab] && !(this.open && t.dataset.tab === this.tab));
  }

  // ---------- navigation ----------
  setView(i) {
    const g = this.game;
    if (!g || i < 0 || i >= g.rooms) return false;
    this.view = i;
    this.closePop();
    this.setViewCb(i);
    this.render(0, true);
    return true;
  }

  openSheet(name) {
    this.closePop();
    this.tab = name;
    this.open = true;
    const sh = $('sheet');
    sh.classList.add('on');
    sh.dataset.tab = name;
    sh.setAttribute('aria-hidden', 'false');
    setText($('sheetTitle'), TITLES[name]);
    toggle($('multBox'), 'on', name === 'stations');
    for (const t of document.querySelectorAll('.dock-btn')) toggle(t, 'on', t.dataset.tab === name);
    for (const p of document.querySelectorAll('.pane')) toggle(p, 'on', p.id === `pane-${name}`);
    this.render(0, true);
  }

  closeSheet() {
    if (!this.open) return false;
    this.open = false;
    const sh = $('sheet');
    sh.classList.remove('on');
    sh.setAttribute('aria-hidden', 'true');
    for (const t of document.querySelectorAll('.dock-btn')) toggle(t, 'on', false);
    this.render(0, true);
    return true;
  }

  setMult(m) {
    this.mult = m === 'max' ? 'max' : Number(m);
    for (const b of document.querySelectorAll('[data-act="mult"]')) toggle(b, 'on', b.dataset.mult === String(m));
    this.render(0, true);
  }

  flashStation(id) {
    for (const els of [this.stEls, this.popEls]) {
      const el = els && els[id];
      if (el && el.root.isConnected) pulse(el.root, 'flash');
    }
  }

  // ---------- clicks and selects (game actions) ----------
  // Returns null when the element was not a game control.
  act(t) {
    const g = this.game;
    const a = t.dataset.act;
    const d = t.dataset;
    let ok = null;
    if (a === 'view') ok = this.setView(Number(d.room));
    else if (a === 'step') ok = this.setView(this.view + Number(d.dir));
    else if (a === 'room') ok = g.unlockRoom(Number(d.room));
    else if (a === 'build') ok = g.build(d.station);
    else if (a === 'upgrade') ok = g.upgrade(d.station, this.mult);
    else if (a === 'mult') { this.setMult(d.mult); ok = true; }
    else if (a === 'adopt') ok = g.adopt();
    else if (a === 'decor') ok = g.buyDecor(d.item);
    else if (a === 'buy-hat') ok = g.buyHat(d.hat);
    else if (a === 'close-sheet') ok = this.closeSheet();
    else if (a === 'close-pop') { this.closePop(); ok = true; }
    else if (d.tab) {
      if (this.open && this.tab === d.tab) this.closeSheet(); else this.openSheet(d.tab);
      ok = true;
    }
    if (ok === null) return null;
    this.flush();
    this.render(0, true);
    return ok;
  }

  change(t) {
    const g = this.game;
    let ok = null;
    if (t.dataset.assign !== undefined) ok = g.assign(t.dataset.assign, t.value || null);
    else if (t.dataset.wear !== undefined) ok = g.wearHat(t.dataset.wear, t.value || null);
    if (ok === null) return null;
    this.flush();
    this.render(0, true);
    return ok;
  }

  // ---------- reactions to game events: few, short notices ----------
  handle(events, g) {
    for (const e of events) {
      const name = (id) => CAT_BY_ID[id].name;
      switch (e.type) {
        case 'dish': {
          const now = performance.now();
          if (now - this.coinT > 2500) { this.coinT = now; pulse($('chipCoins'), 'wiggle'); }
          break;
        }
        case 'friend':
          toast(`<b>${name(e.cat)}</b> is now friend level ${e.level}`, 'heart');
          break;
        case 'upgrade':
        case 'build':
          this.flashStation(e.station);
          break;
        case 'milestone': {
          const s = STATION_BY_ID[e.station];
          banner(`${s.name} Lv ${e.level}`, `cooks x${e.speed} as fast`, `dish_${s.id}`);
          break;
        }
        case 'adopt':
          toast(`<b>${CAT_BY_ID[e.cat].name}</b> moved in!`, 'cat_icon');
          break;
        case 'room': {
          const r = ROOMS[e.room];
          banner(`${r.name} is open!`, '', null);
          this.keys.stations = null;
          this.setView(e.room);
          break;
        }
        case 'decor': {
          const d = DECOR_BY_ID[e.item];
          toast(`<b>${d.name}</b> placed · +${d.cozy} Cozy`, ATLAS[d.sprite] && ATLAS[d.sprite][3] <= 40 ? d.sprite : 'spark');
          this.render(0, true);
          pulse(document.querySelector(`[data-item-tile="${e.item}"]`), 'pop');
          break;
        }
        case 'hat':
          toast(`<b>${HAT_BY_ID[e.hat].name}</b> bought. Pick a cat to wear it!`, `hat_${e.hat}`);
          break;
        case 'gift':
          if (e.kind === 'coins') toast(`The bird brought <b>${fmt(e.amount)}</b> coins`, 'coin');
          else if (e.kind === 'hearts') toast(`The bird brought <b>${e.amount}</b> hearts`, 'heart');
          else banner('Tea Party!', `all stations x${RULES.partyMult} for ${RULES.partyTime} s`, 'dish_tea');
          break;
        default:
      }
    }
  }
}
