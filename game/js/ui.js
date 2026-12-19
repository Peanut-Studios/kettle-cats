// The page around the scene: top bar, room tabs, station cards, the cats / decor / hats
// panels, the goal bar and reactions to game events (toasts, banners, diary).
// Panels are rebuilt only when their structure changes (keyed); numbers update in place,
// so an open <select> is never destroyed under the player's cursor.
import {
  RULES, ROOMS, STATIONS, COATS, DECOR, HATS, KINDS, FACING, mustFlip,
  STATION_BY_ID, CAT_BY_ID, DECOR_BY_ID, HAT_BY_ID, fmt, fmtTime,
} from './data.js';
import { friendLevel } from './logic.js';
import {
  $, SPR, img, coin, esc, setText, setHTML, setWidth, setDisabled, toggle, pulse, toast, banner, diary,
} from './ui-kit.js';

const BY_ROOM = ROOMS.map((_, i) => STATIONS.filter((s) => s.room === i));
const kindChip = (k) => `<span class="kind k-${k}">${KINDS[k].name}</span>`;
const prevMilestone = (lv) => RULES.milestones.filter((m) => m <= lv).pop() || 0;
const pct = (x) => `${Math.round(x * 100)}%`;

export class UI {
  constructor({ sprites, getGame, setView, flush }) {
    this.sprites = sprites;
    this.getGame = getGame;
    this.setViewCb = setView;
    this.flush = flush; // drains game events after an action (main.js)
    this.view = 0;
    this.mult = 1;
    this.tab = 'cats';
    this.keys = {};
    this.portraits = {};
    this.slowT = 0;
    this.coinT = 0;
    this.shown = { coins: '', hearts: '' };
  }

  get game() { return this.getGame(); }

  // ---------- portraits (tinted coats from sprites.js), facing right into the card ----------
  portrait(catId, cls = 'cat') {
    const coat = CAT_BY_ID[catId].coat;
    let src = this.portraits[coat];
    if (!src) {
      try { src = this.sprites && this.sprites.portrait ? this.sprites.portrait(coat) : null; } catch { src = null; }
      src = src || SPR(COATS[coat].base);
      this.portraits[coat] = src;
    }
    const flip = mustFlip(FACING[COATS[coat].base], 'right');
    return `<img src="${src}" alt="" class="${cls}${flip ? ' flip' : ''}">`;
  }

  // ---------- render: cheap per-frame parts and keyed panels at ~8 Hz ----------
  render(dt = 0, force = false) {
    const g = this.game;
    if (!g) return;
    this.renderTop(g);
    this.renderProgress(g);
    this.slowT -= dt;
    if (!force && this.slowT > 0) return;
    this.slowT = 0.125;
    this.renderRooms(g);
    this.renderStations(g);
    this.renderCats(g);
    this.renderDecor(g);
    this.renderHats(g);
    this.renderGoal(g);
    this.renderAlerts(g);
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
    setText($('cozy'), `x${g.cozyMult().toFixed(2)}`);
    const party = $('chipParty');
    toggle(party, 'on', g.party > 0);
    if (g.party > 0) setText($('party'), `${Math.ceil(g.party)}s`);
  }

  renderProgress(g) {
    for (const s of BY_ROOM[this.view] || []) {
      const el = this.stEls && this.stEls[s.id];
      if (!el || !el.prog) continue;
      const info = g.stationInfo(s.id);
      const busy = info.working && info.dishTime < 0.45;
      toggle(el.pbar, 'busy', busy);
      if (!busy) setWidth(el.prog, info.prog);
    }
  }

  // ---------- room tabs ----------
  renderRooms(g) {
    const next = g.rooms < ROOMS.length ? g.rooms : -1;
    const builtCounts = ROOMS.map((_, i) => BY_ROOM[i].filter((s) => g.isBuilt(s.id)).length).join('');
    const key = `${g.rooms}|${this.view}|${next >= 0 && g.canUnlockRoom(next)}|${builtCounts}`;
    if (!this.keyChanged('rooms', key)) return;
    $('rooms').innerHTML = ROOMS.map((r, i) => {
      if (i < g.rooms) {
        const built = BY_ROOM[i].filter((s) => g.isBuilt(s.id)).length;
        return `<button class="room-tab${i === this.view ? ' on' : ''}" data-act="view" data-room="${i}" data-tip="<h4>${r.name}</h4>${esc(r.blurb)}<br>Key <kbd>${i + 1}</kbd>">
          ${img(r.icon)}<span class="rt"><span class="rn">${r.name}</span><span class="rs">${built}/3 stations</span></span></button>`;
      }
      const cost = `${img('coin')}${fmt(r.cost)}`;
      if (i === next) {
        const can = g.canUnlockRoom(i);
        return `<div class="room-tab locked next" data-tip="<h4>${r.name}</h4>${esc(r.blurb)}<br>Opens for <b>${fmt(r.cost)}</b> coins.">
          ${img(r.icon)}<span class="rt"><span class="rn">${r.name}</span><span class="rs">${cost}</span></span>
          ${can ? `<button class="btn matcha ready" data-act="room" data-room="${i}">${img(r.icon)}Open ${fmt(r.cost)}</button>` : ''}</div>`;
      }
      return `<div class="room-tab locked far" data-tip="<h4>${r.name}</h4>Open the rooms before it first."><img src="${SPR(r.icon)}" alt=""><span class="rt"><span class="rn">${r.name}</span><span class="rs">${cost}</span></span></div>`;
    }).join('');
    const r = ROOMS[this.view];
    $('roomIco').src = SPR(r.icon);
    setText($('roomName'), r.name);
  }

  // ---------- stations (left column) ----------
  renderStations(g) {
    const box = $('stations');
    const list = BY_ROOM[this.view];
    const key = `${this.view}|` + list.map((s) => {
      const c = g.catOn(s.id);
      return `${g.isBuilt(s.id) ? 1 : 0}:${c ? c.id : ''}:${c && c.hat ? c.hat : ''}`;
    }).join(',') + `|${g.cats.length}`;
    if (this.keyChanged('stations', key)) {
      box.innerHTML = list.map((s) => this.stationHTML(g, s)).join('');
      this.stEls = {};
      for (const s of list) {
        const root = box.querySelector(`[data-st="${s.id}"]`);
        const f = (n) => root.querySelector(`[data-f="${n}"]`);
        this.stEls[s.id] = { root, lvl: f('lvl'), pbar: f('pbar'), prog: f('prog'), rate: f('rate'), dish: f('dish'), mst: f('mst'), msbar: f('msbar'), ulbl: f('ulbl'), ucost: f('ucost'), btn: root.querySelector('button') };
      }
    }
    for (const s of list) {
      const el = this.stEls[s.id];
      if (!g.isBuilt(s.id)) {
        setDisabled(el.btn, !g.canBuild(s.id));
        toggle(el.btn, 'ready', g.canBuild(s.id));
        continue;
      }
      const info = g.stationInfo(s.id);
      setText(el.lvl, String(info.level));
      setText(el.rate, info.working ? `${fmt(info.rate)}/s` : 'idle');
      setText(el.dish, `${s.dish} · ${fmt(info.dishValue)} each`);
      toggle(el.rate, 'idle', !info.working);
      toggle(el.root, 'purr', info.purring);
      const nm = info.nextMilestone;
      if (nm) {
        setHTML(el.mst, `<b>x${info.speed * 2}</b> speed at Lv ${nm}`);
        const pm = prevMilestone(info.level);
        setWidth(el.msbar, (info.level - pm) / (nm - pm));
      } else {
        setHTML(el.mst, `<b>x${info.speed}</b> speed · all milestones!`);
        setWidth(el.msbar, 1);
      }
      const uc = g.upgradeCost(s.id, this.mult);
      setText(el.ulbl, this.mult === 1 ? 'Upgrade' : `Upgrade +${uc.n}`);
      setHTML(el.ucost, coin(fmt(uc.cost)));
      setDisabled(el.btn, uc.cost > g.coins);
      el.root.dataset.tip = this.stationTip(g, info);
    }
  }

  stationHTML(g, s) {
    const kind = `k-${s.kind}`;
    if (!g.isBuilt(s.id)) {
      const idle = g.cats.some((c) => !c.station);
      return `<div class="st unbuilt ${kind}" data-st="${s.id}">
        <div class="st-top"><div class="st-ico">${img(s.sprite)}</div>
          <div class="st-mid"><div class="st-name">${s.name}</div><div class="st-cat">Cooks <b>&nbsp;${s.dish}&nbsp;</b> ${kindChip(s.kind)}</div></div></div>
        <div class="st-blurb">${idle ? 'A lounging cat will walk over and start cooking.' : 'Adopt a cat at the door to run it.'}</div>
        <button class="btn" data-act="build" data-station="${s.id}">Build ${coin(fmt(s.cost))}</button></div>`;
    }
    const cat = g.catOn(s.id);
    const def = cat && CAT_BY_ID[cat.id];
    const who = cat
      ? `${this.portrait(cat.id)}<span class="nm">${def.name}</span>${def.fav === s.kind ? '<span class="fav" title="Favourite dish">★</span>' : ''}${cat.hat ? img(HAT_BY_ID[cat.hat].sprite, 'hat-mini') : ''}`
      : '<span class="none">No cat here · pick one in Cats</span>';
    return `<div class="st ${kind}" data-st="${s.id}">
      <div class="st-top"><div class="st-ico">${img(s.sprite)}</div>
        <div class="st-mid"><div class="st-name">${s.name}</div><div class="st-cat">${who}</div></div>
        <div class="lvl">Lv <b data-f="lvl">1</b></div></div>
      <div class="st-dish"><div class="st-dl"><span class="dn" data-f="dish"></span><span class="st-rate" data-f="rate"></span></div><div class="bar" data-f="pbar"><i data-f="prog"></i></div></div>
      <div class="st-foot"><div class="ms"><div class="ms-t" data-f="mst"></div><div class="bar"><i data-f="msbar"></i></div></div>
        <button class="btn matcha" data-act="upgrade" data-station="${s.id}"><span data-f="ulbl">Upgrade</span><span class="cost" data-f="ucost"></span></button></div></div>`;
  }

  stationTip(g, info) {
    const s = info.def;
    let t = `<h4>${s.name}</h4>Cooks a <b>${s.dish}</b> every ${info.dishTime < 1 ? info.dishTime.toFixed(2) : info.dishTime.toFixed(1)} s for <b>${fmt(info.dishValue)}</b> coins.`;
    t += `<br>Milestone speed <em>x${info.speed}</em>`;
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

  // ---------- cats pane ----------
  renderCats(g) {
    const pane = $('pane-cats');
    const built = STATIONS.filter((s) => g.isBuilt(s.id)).map((s) => s.id).join(',');
    const key = `${g.door[0] || ''}|${built}|` + g.cats.map((c) => `${c.id}:${c.station || ''}:${c.hat || ''}`).join(',');
    if (!this.busy(pane) && this.keyChanged('cats', key)) {
      const top = pane.scrollTop;
      pane.innerHTML = this.doorHTML(g) + `<div class="sec-h">Your cats <small data-f="count"></small></div>`
        + g.cats.map((c) => this.catHTML(g, c)).join('');
      pane.scrollTop = top;
    }
    const adopt = pane.querySelector('[data-act="adopt"]');
    if (adopt) { setDisabled(adopt, !g.canAdopt()); toggle(adopt, 'ready', g.canAdopt()); }
    const working = g.cats.filter((c) => c.station).length;
    setText(pane.querySelector('[data-f="count"]'), `${g.cats.length} cats · ${working} cooking`);
    for (const c of g.cats) {
      const card = pane.querySelector(`[data-cat="${c.id}"]`);
      if (!card) continue;
      const lv = friendLevel(c.pets);
      const need = RULES.friendLevels[lv];
      const prev = lv ? RULES.friendLevels[lv - 1] : 0;
      setText(card.querySelector('[data-f="flv"]'), `Lv ${lv}`);
      setWidth(card.querySelector('[data-f="fbar"]'), need ? (c.pets - prev) / (need - prev) : 1);
      setText(card.querySelector('[data-f="fpets"]'), need ? `${c.pets}/${need}` : 'best friends');
      toggle(card, 'purr', c.purr > 0);
      const sel = card.querySelector('select');
      if (sel && document.activeElement !== sel && sel.value !== (c.station || '')) sel.value = c.station || '';
    }
  }

  doorHTML(g) {
    const id = g.nextAtDoor();
    if (!id) return '<div class="card door empty">Every cat in town has a home here now. ♥</div>';
    const d = CAT_BY_ID[id];
    return `<div class="card door k-${d.fav}" data-tip="<h4>${d.name}</h4>Loves ${KINDS[d.fav].name.toLowerCase()} dishes: cooks <em>x${RULES.favMult}</em> on a ${KINDS[d.fav].name} station.">
      <div class="door-row"><div class="pic">${this.portrait(id)}${img('door', 'doorico')}</div>
      <div><div class="door-kicker">At the door</div><div class="door-name">${d.name} ${kindChip(d.fav)}</div><div class="door-bio">${esc(d.bio)}</div></div></div>
      <button class="btn berry" data-act="adopt">${img('paws')}Adopt ${d.name} · ${coin(fmt(g.adoptCost()))}</button></div>`;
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
    const hat = c.hat ? img(HAT_BY_ID[c.hat].sprite, 'hat') : '';
    const zz = c.station ? '' : '<span class="zz">z</span>';
    return `<div class="card cat-card k-${d.fav}" data-cat="${c.id}" data-tip="<h4>${d.name}</h4>${esc(d.bio)}<br>Favourite: <em>${KINDS[d.fav].name}</em> (x${RULES.favMult}). Pet ${d.name} in the room to grow your friendship (+${Math.round(RULES.friendPerLevel * 100)}% per level).">
      <div class="pic">${this.portrait(c.id)}${hat}${zz}</div>
      <div class="cc-top"><span class="cc-name">${d.name}</span>${kindChip(d.fav)}</div>
      <div class="friend">${img('heart')}<b data-f="flv">Lv 0</b><div class="bar"><i data-f="fbar"></i></div><span data-f="fpets"></span></div>
      <select class="sel" data-assign="${c.id}" aria-label="Station for ${d.name}">${opts.join('')}</select></div>`;
  }

  // ---------- decor pane ----------
  renderDecor(g) {
    const pane = $('pane-decor');
    const key = `${g.rooms}|${g.decor.join(',')}`;
    if (this.keyChanged('decor', key)) {
      const top = pane.scrollTop;
      let h = `<div class="card cozy-sum">${img('sparkles')}<div><div class="big" data-f="cozy"></div><div class="sm" data-f="cozym"></div></div></div>`;
      ROOMS.forEach((r, i) => {
        const items = DECOR.filter((d) => d.room === i);
        const owned = items.filter((d) => g.decor.includes(d.id)).length;
        h += `<div class="sec-h">${r.name}<small>${i < g.rooms ? `${owned}/4 placed` : 'locked'}</small></div><div class="grid2">`;
        for (const d of items) {
          const own = g.decor.includes(d.id);
          const open = i < g.rooms;
          const foot = own ? '<div class="badge">✓ Placed</div>'
            : open ? `<button class="btn berry small" data-act="decor" data-item="${d.id}">${img('heart')}${fmt(d.hearts)}</button>`
              : `<div class="badge" style="color:var(--ink3)">${img('heart')}${fmt(d.hearts)}</div>`;
          h += `<div class="card tile${own ? ' owned' : ''}${open ? '' : ' locked'}" data-item-tile="${d.id}" data-tip="<h4>${d.name}</h4>+${d.cozy} Cozy: all income +${Math.round(d.cozy * RULES.cozyPer * 100)}%.${open ? '' : `<br>Open the ${r.name} first.`}">
            ${img(d.sprite, 'spr')}<div class="tn">${d.name}</div><div class="tc">+${d.cozy} Cozy</div>${foot}</div>`;
        }
        h += '</div>';
      });
      pane.innerHTML = h;
      pane.scrollTop = top;
    }
    setText(pane.querySelector('[data-f="cozy"]'), `Cozy ${g.cozy()}`);
    setText(pane.querySelector('[data-f="cozym"]'), `All income x${g.cozyMult().toFixed(2)} · decor and lounging cats`);
    for (const b of pane.querySelectorAll('[data-act="decor"]')) setDisabled(b, !g.canBuyDecor(b.dataset.item));
  }

  // ---------- hats pane ----------
  renderHats(g) {
    const pane = $('pane-hats');
    const key = `${Object.keys(g.hats).join(',')}|${g.cats.map((c) => `${c.id}:${c.hat || ''}`).join(',')}`;
    if (!this.busy(pane) && this.keyChanged('hats', key)) {
      let h = '<div class="hint">A cat in a hat cooks faster at its station.</div>';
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
          foot = `<button class="btn berry small" data-act="buy-hat" data-hat="${hat.id}">${img('heart')}Buy · ${fmt(hat.hearts)}</button>`;
        }
        h += `<div class="card hat-card${own ? ' owned' : ''}">${img(hat.sprite, 'spr')}
          <div class="hn">${hat.name}</div><div class="hb">+${pct(hat.bonus)} at its station</div><div>${foot}</div></div>`;
      }
      pane.innerHTML = h;
    }
    for (const b of pane.querySelectorAll('[data-act="buy-hat"]')) setDisabled(b, !g.canBuyHat(b.dataset.hat));
    for (const sel of pane.querySelectorAll('select[data-wear]')) {
      const v = g.hats[sel.dataset.wear] || '';
      if (document.activeElement !== sel && sel.value !== v) sel.value = v;
    }
  }

  // ---------- goal bar ----------
  renderGoal(g) {
    const goal = g.goal();
    const icon = goal.kind === 'room' ? ROOMS[goal.room].icon : goal.kind === 'build' ? 'mooncake' : goal.kind === 'festival' ? 'moon' : 'star';
    const ico = $('goalIco');
    if (!ico.src.endsWith(`/${icon}.png`)) ico.src = SPR(icon);
    setText($('goalText'), goal.text);
    const num = goal.kind === 'festival' ? `Lv ${goal.have} / ${goal.need}` : goal.kind === 'done' ? `${fmtTime(g.festivalTime || g.time)}` : `${fmt(Math.min(goal.have, goal.need))} / ${fmt(goal.need)}`;
    setText($('goalNum'), num);
    setWidth($('goalFill'), goal.need ? goal.have / goal.need : 1);
    toggle($('goal'), 'done', goal.kind === 'done');
  }

  renderAlerts(g) {
    const tabs = document.querySelectorAll('.side-tab');
    const freeStation = STATIONS.some((s) => g.isBuilt(s.id) && !g.catOn(s.id)) && g.cats.some((c) => !c.station);
    const alerts = {
      cats: g.canAdopt() || freeStation,
      decor: DECOR.some((d) => g.canBuyDecor(d.id)),
      hats: HATS.some((h) => g.canBuyHat(h.id)) || Object.values(g.hats).some((c) => c === null),
    };
    for (const t of tabs) toggle(t, 'alert', !!alerts[t.dataset.tab] && t.dataset.tab !== this.tab);
  }

  // ---------- navigation ----------
  setView(i) {
    const g = this.game;
    if (!g || i < 0 || i >= g.rooms) return false;
    this.view = i;
    this.setViewCb(i);
    this.render(0, true);
    return true;
  }

  setTab(name) {
    this.tab = name;
    for (const t of document.querySelectorAll('.side-tab')) toggle(t, 'on', t.dataset.tab === name);
    for (const p of document.querySelectorAll('.pane')) toggle(p, 'on', p.id === `pane-${name}`);
    this.render(0, true);
  }

  setMult(m) {
    this.mult = m === 'max' ? 'max' : Number(m);
    for (const b of document.querySelectorAll('[data-act="mult"]')) toggle(b, 'on', b.dataset.mult === String(m));
    this.render(0, true);
  }

  flashStation(id) {
    const el = this.stEls && this.stEls[id];
    if (el) pulse(el.root, 'flash');
  }

  // ---------- clicks and selects (game actions) ----------
  // Returns true when the element was a game control.
  act(t) {
    const g = this.game;
    const a = t.dataset.act;
    const d = t.dataset;
    let ok = null;
    if (a === 'view') ok = this.setView(Number(d.room));
    else if (a === 'room') ok = g.unlockRoom(Number(d.room));
    else if (a === 'build') ok = g.build(d.station);
    else if (a === 'upgrade') ok = g.upgrade(d.station, this.mult);
    else if (a === 'mult') { this.setMult(d.mult); ok = true; }
    else if (a === 'adopt') ok = g.adopt();
    else if (a === 'decor') ok = g.buyDecor(d.item);
    else if (a === 'buy-hat') ok = g.buyHat(d.hat);
    else if (t.dataset.tab) { this.setTab(t.dataset.tab); ok = true; }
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

  // ---------- reactions to game events ----------
  handle(events, g) {
    for (const e of events) {
      const name = (id) => CAT_BY_ID[id].name;
      switch (e.type) {
        case 'dish': {
          const now = performance.now();
          if (now - this.coinT > 260) { this.coinT = now; pulse($('chipCoins'), 'wiggle'); }
          break;
        }
        case 'friend':
          toast(`<b>${name(e.cat)}</b> is now friend level ${e.level}! ♥`, 'face_love', 'pink');
          diary('face_love', `<b>${name(e.cat)}</b> trusts you more: friend Lv ${e.level}`, g.time);
          break;
        case 'upgrade':
          diary(STATION_BY_ID[e.station].sprite, `${STATION_BY_ID[e.station].name} upgraded to Lv ${e.level}`, g.time, `up-${e.station}`);
          this.flashStation(e.station);
          break;
        case 'milestone': {
          const s = STATION_BY_ID[e.station];
          banner(`${s.name} Lv ${e.level}!`, `Cooks x${e.speed} as fast now`, s.sprite);
          if (s.room !== this.view) toast(`<b>${s.name}</b> reached Lv ${e.level}: x${e.speed} speed!`, s.sprite, 'gold');
          diary('star', `<b>${s.name}</b> milestone: x${e.speed} speed`, g.time);
          break;
        }
        case 'build':
          diary(STATION_BY_ID[e.station].sprite, `Built the <b>${STATION_BY_ID[e.station].name}</b>`, g.time);
          this.flashStation(e.station);
          break;
        case 'adopt': {
          const d = CAT_BY_ID[e.cat];
          toast(`<b>${d.name}</b> moved in! Loves ${KINDS[d.fav].name.toLowerCase()} dishes.`, 'face_grin', 'green');
          diary('paws', `<b>${d.name}</b> moved into the tea house`, g.time);
          break;
        }
        case 'assign':
          diary('paws', e.station ? `<b>${name(e.cat)}</b> now works the ${STATION_BY_ID[e.station].name}` : `<b>${name(e.cat)}</b> curls up for a nap`, g.time);
          break;
        case 'room': {
          const r = ROOMS[e.room];
          banner(`${r.name} is open!`, esc(r.blurb), r.icon, 'room');
          toast(`The <b>${r.name}</b> is open! Build its stations.`, r.icon, 'green');
          diary(r.icon, `Opened the <b>${r.name}</b>`, g.time);
          this.keys.stations = null;
          this.setView(e.room);
          break;
        }
        case 'decor': {
          const d = DECOR_BY_ID[e.item];
          toast(`<b>${d.name}</b> placed · +${d.cozy} Cozy`, d.sprite, 'lilac');
          diary(d.sprite, `Placed the <b>${d.name}</b>`, g.time);
          this.render(0, true);
          pulse(document.querySelector(`[data-item-tile="${e.item}"]`), 'pop');
          break;
        }
        case 'hat':
          toast(`You bought the <b>${HAT_BY_ID[e.hat].name}</b>. Pick a cat to wear it!`, HAT_BY_ID[e.hat].sprite, 'gold');
          diary(HAT_BY_ID[e.hat].sprite, `Bought the <b>${HAT_BY_ID[e.hat].name}</b>`, g.time);
          break;
        case 'wear':
          if (e.cat) diary(HAT_BY_ID[e.hat].sprite, `<b>${name(e.cat)}</b> wears the ${HAT_BY_ID[e.hat].name}`, g.time);
          break;
        case 'bird':
          diary('bird', 'A gift bird flies by. Click it, quick!', g.time);
          break;
        case 'gift': {
          if (e.kind === 'coins') toast(`The bird brought <b>${fmt(e.amount)}</b> coins!`, 'coin', 'gold');
          else if (e.kind === 'hearts') toast(`The bird brought <b>${e.amount}</b> hearts!`, 'heart', 'pink');
          else { toast('<b>Tea Party!</b> Every station cooks x3 for 30 s.', 'teacup', 'pink'); banner('Tea Party!', `All stations x${RULES.partyMult} for ${RULES.partyTime} s`, 'teacup', 'party'); }
          diary('gift', `Caught the gift bird: ${e.kind === 'coins' ? `${fmt(e.amount)} coins` : e.kind === 'hearts' ? `${e.amount} hearts` : 'a tea party'}`, g.time);
          break;
        }
        case 'partyEnd':
          diary('teacup', 'The tea party winds down', g.time);
          break;
        case 'festival':
          toast('<b>The Moon Festival!</b> Thank you for running the tea house.', 'moon', 'lilac');
          diary('moon', '<b>The Moon Festival</b> lights up the garden', g.time);
          break;
        default:
      }
    }
  }
}
