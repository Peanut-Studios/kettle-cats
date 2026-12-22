// Kettle Cats floaters: crisp HTML numbers that rise over the pixel scene ("+12" when a dish is
// done, a gift's coins). A few at a time; a station's numbers merge while one is still rising.
// They move in tick(), called with the scene's frames (15 to 30 fps), not by CSS animations,
// which would keep the browser compositing at 60 fps all the time.
import { fmt } from './data.js';

const MAX = 8;
const MERGE_MS = 450;
const LIFE_MS = 1300;

export class Floaters {
  constructor(layer) {
    this.el = layer;
    this.last = {}; // station id -> { node, coins, t }
    this.live = []; // { n, t0 }
  }

  tick(now = performance.now()) {
    if (!this.live.length) return;
    this.live = this.live.filter(({ n, t0 }) => {
      const u = (now - t0) / LIFE_MS;
      if (u >= 1 || !n.isConnected) { n.remove(); return false; }
      const y = Math.round(4 - 32 * (1 - (1 - u) * (1 - u)));
      const a = u < 0.12 ? u / 0.12 : u > 0.75 ? (1 - u) / 0.25 : 1;
      n.style.translate = `0 ${y}px`;
      n.style.opacity = a.toFixed(2);
      return true;
    });
  }

  resize(w, h, k) {
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
    this.el.style.setProperty('--k', k);
  }

  clear() { this.el.replaceChildren(); this.last = {}; this.live = []; }

  // A station's coins (merged with its previous number if that one just started).
  coins(station, x, y, coins) {
    const now = performance.now();
    const prev = this.last[station];
    if (prev && prev.node.isConnected && now - prev.t < MERGE_MS) {
      prev.coins += coins;
      prev.node.textContent = `+${fmt(prev.coins)}`;
      return;
    }
    const node = this.text(`+${fmt(coins)}`, x, y, 'coin');
    this.last[station] = { node, coins, t: now };
  }

  text(str, x, y, cls = '') {
    while (this.el.childElementCount >= MAX) this.el.firstElementChild.remove();
    const n = document.createElement('span');
    n.className = `fl ${cls}`;
    n.textContent = str;
    n.style.left = `${Math.round(x)}px`;
    n.style.top = `${Math.round(y)}px`;
    n.style.opacity = '0';
    this.el.appendChild(n);
    this.live.push({ n, t0: performance.now() });
    return n;
  }
}
