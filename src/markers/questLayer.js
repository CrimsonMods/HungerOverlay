// Quest markers on the in-game map, drawn in the shared click-through layer over the game (layer.js).
// d: null (nothing to draw) or { view: { s, ox, oy, width, height } (site px → frame px),
//      marks: [{ x, y, n, how, count, label, src }] }; how 'box' is a pinned container, 'item' / 'maybe' a pinned item (sure / possible drop): { x, y, how, label, img, count, src }.
import { PALETTE } from '../overlay/questmap.js';

const layer = document.getElementById('quests');
let drawn = []; // [{ el, x, y, i }] of the markers on screen; i: index in marks
let cursor = null; // last mouse point from main
let held = -1; // marks index hovered last: markers are redrawn on every map move, and the
// redrawn one keeps its label without animating it in again

// The marker nearest the mouse, within about a marker's size, shows its label on top.
function hover() {
  let best = null, bestD = Infinity;
  const r = Math.max(10, window.innerHeight * 0.011) * 1.3;
  for (const m of drawn) {
    m.el.classList.remove('hover');
    const d = cursor ? Math.hypot(m.x - cursor.x, m.y - cursor.y) : Infinity;
    if (d <= r && d < bestD) (best = m), (bestD = d);
  }
  if (best) best.el.classList.add('hover', ...(best.i === held ? ['held'] : []));
  held = best ? best.i : -1;
}
window.hoMarkers.onCursor((p) => {
  cursor = p;
  hover();
});

window.hoMarkers.onQuests((d) => {
  if (!d?.view || !d.marks?.length) {
    layer.replaceChildren();
    drawn = [];
    cursor = null;
    held = -1;
    return;
  }
  const { view, marks, hidden = [] } = d;
  const kx = window.innerWidth / view.width, ky = window.innerHeight / view.height;
  // Marker size follows the screen, not the zoom; a label shows only on the marker under the mouse.
  const em = Math.max(10, window.innerHeight * 0.011);
  const out = [];
  drawn = [];
  for (const [i, m] of marks.entries()) {
    const x = (view.ox + m.x * view.s) * kx, y = (view.oy + m.y * view.s) * ky;
    if (x < -50 || y < -50 || x > window.innerWidth + 50 || y > window.innerHeight + 50) continue;
    if (hidden.some((r) => x > r.x - em && x < r.x + r.w + em && y > r.y - em && y < r.y + r.h + em)) continue;
    const el = document.createElement('div');
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.fontSize = `${em}px`;
    if (m.how === 'box' || m.how === 'item' || m.how === 'maybe') {
      el.className = `qm ${m.how === 'box' ? 'box' : `pin${m.how === 'maybe' ? ' maybe' : ''}`}`;
      const tile = document.createElement('div');
      tile.className = 'tile';
      if (m.img) {
        const im = document.createElement('img');
        im.src = `hoimg://local/?p=${encodeURIComponent(m.img)}`;
        im.onerror = () => im.remove();
        tile.append(im);
      }
      if (m.count > 1) {
        const i = document.createElement('i');
        i.textContent = m.count;
        tile.append(i);
      }
      el.append(tile, tag(m));
      out.push(el);
      drawn.push({ el, x, y, i });
      continue;
    }
    el.className = `qm${m.how === 'placed' ? ' dia' : ''}`;
    el.style.setProperty('--c', PALETTE[(m.n - 1) % PALETTE.length]);
    const dot = document.createElement('div');
    dot.className = 'dot';
    const b = document.createElement('b');
    b.textContent = m.n;
    dot.append(b);
    if (m.count > 1) {
      const i = document.createElement('i');
      i.textContent = m.count;
      dot.append(i);
    }
    el.append(dot, tag(m));
    out.push(el);
    drawn.push({ el, x, y, i });
  }
  layer.replaceChildren(...out);
  hover();
});

function tag(m) {
  const t = document.createElement('div');
  t.className = 'tag';
  t.textContent = m.src ? `${m.label} · ${m.src}` : m.label;
  return t;
}
