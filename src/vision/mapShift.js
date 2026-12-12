// How far the map slid between two frames, in a few ms: the tracker moves the markers by it on
// every frame instead of waiting for a full search (mapTrack.js). Pure translation only; a zoom
// gives a poor match, which the tracker's score check then rejects.
import { toGray } from './image.js';

const LEVELS = 5; // 1/1 … 1/16 of the frame
const REACH = 12; // search radius at the smallest level: ±192 px at full size
const EDGE = 12; // grey-level step that makes a point worth comparing; flat areas (the black
// margins beside a dragged map) look alike at every shift and would pull the answer into them

function half({ g, w, h }) {
  const w2 = w >> 1, h2 = h >> 1, out = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++)
    for (let x = 0; x < w2; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * w2 + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) / 4;
    }
  return { g: out, w: w2, h: h2 };
}

// frame { data RGBA, width, height } → grey pyramid, finest first, each level with the points
// worth comparing (textured, not UI). mask: [{ x0, y0, x1, y1 }] in frame px that never move
// with the map (the game's UI).
export function shiftImage(frame, mask = []) {
  const levels = [{ g: toGray(frame), w: frame.width, h: frame.height }];
  while (levels.length < LEVELS) levels.push(half(levels.at(-1)));
  levels.forEach((lv, l) => {
    const { g, w, h } = lv, k = 1 / 2 ** l;
    lv.use = new Uint8Array(w * h);
    for (let y = 0; y < h - 1; y++)
      for (let x = 0; x < w - 1; x++) {
        const i = y * w + x;
        lv.use[i] = Math.abs(g[i + 1] - g[i]) + Math.abs(g[i + w] - g[i]) >= EDGE ? 1 : 0;
      }
    for (const r of mask)
      for (let y = Math.max(0, Math.floor(r.y0 * k)); y < Math.min(h, Math.ceil(r.y1 * k)); y++)
        lv.use.fill(0, y * w + Math.max(0, Math.floor(r.x0 * k)), y * w + Math.min(w, Math.ceil(r.x1 * k)));
    lv.count = {};
  });
  return { levels };
}

// Mean absolute difference of a's points worth comparing and b shifted by (dx, dy), over every
// step-th point; Infinity when under half of them stay in the frame.
function sad(a, b, dx, dy, step) {
  const { g: ga, use, w, h } = a, gb = b.g;
  const x0 = Math.max(0, -dx), x1 = Math.min(w, w - dx), y0 = Math.max(0, -dy), y1 = Math.min(h, h - dy);
  let s = 0, n = 0;
  for (let y = y0; y < y1; y += step)
    for (let x = x0; x < x1; x += step) {
      const i = y * w + x;
      if (!use[i]) continue;
      s += Math.abs(ga[i] - gb[i + dy * w + dx]);
      n++;
    }
  return n && n * 2 >= a.count[step] ? s / n : Infinity;
}

function countUsed({ use, w, h }, step) {
  let n = 0;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) n += use[y * w + x];
  return n;
}

// prev, cur: shiftImage() of two frames of one size. Returns { dx, dy } in frame px: a point
// at (x, y) in prev is at (x + dx, y + dy) in cur.
export function frameShift(prev, cur) {
  let dx = 0, dy = 0;
  for (let l = LEVELS - 1; l >= 0; l--) {
    const a = prev.levels[l], b = cur.levels[l];
    const r = l === LEVELS - 1 ? REACH : 1, step = l === LEVELS - 1 ? 1 : 2;
    a.count[step] ??= countUsed(a, step);
    let best = sad(a, b, dx, dy, step), bx = dx, by = dy; // ties keep the estimate so far
    for (let y = dy - r; y <= dy + r; y++)
      for (let x = dx - r; x <= dx + r; x++) {
        const s = sad(a, b, x, y, step);
        if (s < best) (best = s), (bx = x), (by = y);
      }
    dx = bx;
    dy = by;
    if (l) (dx *= 2), (dy *= 2);
  }
  return { dx, dy };
}
