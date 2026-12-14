// Item badges, drawn in the shared full-screen, transparent, click-through layer (layer.js).
// A badge goes in the free bottom-left corner of each recognised cell (the other corners
// hold the game's own rarity dots, lock/cross/"!" marks and stack counts).
import { badgeFor } from './badges.js';

const layer = document.getElementById('badges');
let shown = new Set(); // badges drawn last time: only new ones fade in

// d: null (nothing to draw) or { frame: { width, height, cells: [{ x, y, w, h, items }] }, badges, kinds }
window.hoMarkers.onDraw((d) => {
  const f = d?.frame;
  if (!f?.cells?.length) {
    layer.replaceChildren();
    shown = new Set();
    return;
  }
  const sx = window.innerWidth / f.width;
  const sy = window.innerHeight / f.height;
  const out = [];
  const now = new Set();
  for (const c of f.cells) {
    const b = badgeFor(c.items, d.badges, d.kinds);
    if (!b) continue;
    const el = document.createElement('div');
    const key = `${Math.round((2 * c.x) / c.w)},${Math.round((2 * c.y) / c.h)},${b.kind},${b.text}`; // cells jitter a pixel or two between searches
    now.add(key);
    el.className = `badge ${b.kind}${shown.has(key) ? '' : ' new'}`;
    el.textContent = b.text;
    const size = Math.max(11, c.h * sy * 0.17);
    el.style.fontSize = `${size}px`;
    el.style.left = `${(c.x + c.w * 0.06) * sx}px`;
    el.style.bottom = `${window.innerHeight - (c.y + c.h * 0.94) * sy}px`;
    out.push(el);
  }
  layer.replaceChildren(...out);
  shown = now;
});
