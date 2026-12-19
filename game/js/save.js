// Saving: localStorage plus an IndexedDB mirror, newest wins. Never loses progress:
// nothing is written until the page has loaded (and the player started), and when
// one store is blocked (itch.io iframes can block localStorage) the other keeps going.
import { Game } from './logic.js';

export const SAVE_KEY = 'kettle-cats.save.v1';
const DB_NAME = 'kettle-cats';
const STORE = 'saves';
const AUTOSAVE_MS = 5000;

function lsOk() {
  try {
    const k = `${SAVE_KEY}.probe`;
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch { return false; }
}

function openDb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

function parse(text) {
  if (!text || typeof text !== 'string') return null;
  try {
    const rec = JSON.parse(text);
    if (!rec || typeof rec !== 'object' || !rec.game || !Number.isFinite(rec.savedAt)) return null;
    return rec;
  } catch { return null; }
}

export class Saver {
  constructor({ onSaved = () => {} } = {}) {
    this.onSaved = onSaved;
    this.local = lsOk();
    this.db = null;
    this.idb = false;
    this.getGame = null;
    this.timer = 0;
    this.memory = null; // last record, for when both stores fail
    this.lastSavedAt = 0;
  }

  // 'both' | 'local' | 'idb' | 'memory': where saves go.
  get where() {
    if (this.local && this.idb) return 'both';
    if (this.local) return 'local';
    if (this.idb) return 'idb';
    return 'memory';
  }

  // Reads both stores and returns the newer record { savedAt, game } (or null).
  async load() {
    this.db = await openDb();
    this.idb = !!this.db;
    let a = null;
    if (this.local) { try { a = parse(localStorage.getItem(SAVE_KEY)); } catch { a = null; } }
    let b = null;
    if (this.db) {
      b = await new Promise((resolve) => {
        try {
          const req = this.db.transaction(STORE, 'readonly').objectStore(STORE).get(SAVE_KEY);
          req.onsuccess = () => resolve(parse(req.result));
          req.onerror = () => resolve(null);
        } catch { resolve(null); }
      });
    }
    const recs = [a, b].filter(Boolean).sort((x, y) => y.savedAt - x.savedAt);
    for (const rec of recs) {
      try {
        const game = Game.fromJSON(rec.game);
        this.lastSavedAt = rec.savedAt;
        return { savedAt: rec.savedAt, game };
      } catch { /* a broken record: try the other store */ }
    }
    return null;
  }

  // Writes the game now (both stores). Safe to call often.
  save(game = this.getGame && this.getGame()) {
    if (!game) return false;
    const rec = { savedAt: Date.now(), game: game.toJSON() };
    const text = JSON.stringify(rec);
    this.memory = text;
    let ok = false;
    if (this.local) {
      try { localStorage.setItem(SAVE_KEY, text); ok = true; } catch { this.local = lsOk(); }
    }
    if (this.db) {
      try {
        const tx = this.db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(text, SAVE_KEY);
        ok = true;
      } catch { this.idb = false; }
    }
    this.lastSavedAt = rec.savedAt;
    this.onSaved(ok, this.where);
    return ok;
  }

  // Autosave every 5 s and whenever the page is hidden or closed.
  start(getGame) {
    this.getGame = getGame;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.save(), AUTOSAVE_MS);
    if (!this.hooked) {
      this.hooked = true;
      const now = () => { if (this.getGame) this.save(); };
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') now(); });
      window.addEventListener('pagehide', now);
    }
  }

  stop() { clearInterval(this.timer); this.getGame = null; }

  // Removes the save from both stores (Reset in settings).
  async clear() {
    this.stop();
    this.memory = null;
    try { localStorage.removeItem(SAVE_KEY); } catch { /* blocked */ }
    if (this.db) {
      await new Promise((resolve) => {
        try {
          const tx = this.db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).delete(SAVE_KEY);
          tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
        } catch { resolve(); }
      });
    }
  }

  // Save code: base64 of the save JSON (UTF-8 safe).
  static exportCode(game) {
    const json = JSON.stringify({ savedAt: Date.now(), game: game.toJSON() });
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  }

  // Returns { game, savedAt } or throws with a friendly message.
  static importCode(code) {
    let rec;
    try {
      const bin = atob(String(code).trim().replace(/\s+/g, ''));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      rec = JSON.parse(new TextDecoder().decode(bytes));
    } catch { throw new Error('That code does not look like a Kettle Cats save.'); }
    const data = rec && rec.game ? rec.game : rec; // also accept a bare game JSON
    let game;
    try { game = Game.fromJSON(data); } catch { throw new Error('That code does not look like a Kettle Cats save.'); }
    return { game, savedAt: Number.isFinite(rec.savedAt) ? rec.savedAt : Date.now() };
  }
}
