// Finds HUNGER inventory cells in a frame. Every slot (inventory, stash, container,
// loot, toolbelt, equipment) is drawn as a square with a thin bright frame line, about
// 105 px at 1440p (cell size scales with the frame height). Toolbelt and stowed-weapon
// slots are two cells wide.
//
// Method:
//  1. Mark thin bright lines: a pixel brighter than the pixels 3 px either side of it.
//     After JPEG/scaling these lines come out dashed and wobble by a pixel, so each
//     map is widened by 1 px across the line.
//  2. Prefix sums per column (vertical lines) and per row (horizontal lines) give, in
//     O(1), how much of any candidate side is covered by line pixels.
//  3. Every point that starts both a vertical and a horizontal line is a possible
//     top-left corner; try each cell size there and keep rectangles whose four sides are
//     mostly covered. Overlapping hits are reduced to the best one.
import { toGray } from './image.js';

export const CELL_AT_1440 = 105;

const RIDGE = 3; // distance to the pixels a line must be brighter than
const MIN_RISE = 8; // grey levels
const MIN_SIDE = 0.4; // share of a side that must be line pixels
const MIN_BOX = 0.68; // share of the whole outline

function lineMaps(g, width, height) {
  const v = new Uint8Array(width * height);
  const h = new Uint8Array(width * height);
  for (let y = RIDGE; y < height - RIDGE; y++) {
    const row = y * width;
    for (let x = RIDGE; x < width - RIDGE; x++) {
      const p = row + x;
      const c = g[p];
      if (c < 35) continue;
      if (c - g[p - RIDGE] >= MIN_RISE && c - g[p + RIDGE] >= MIN_RISE) v[p - 1] = v[p] = v[p + 1] = 1;
      if (c - g[p - RIDGE * width] >= MIN_RISE && c - g[p + RIDGE * width] >= MIN_RISE) h[p - width] = h[p] = h[p + width] = 1;
    }
  }
  return { v, h };
}

// Column prefix sums of v: PV[y * width + x] = number of v pixels in column x above row y.
// Row prefix sums of h: PH[y * (width + 1) + x] = number of h pixels in row y left of x.
function prefixSums(v, h, width, height) {
  const PV = new Int32Array((height + 1) * width);
  for (let y = 0; y < height; y++) {
    const a = y * width, b = a + width;
    for (let x = 0; x < width; x++) PV[b + x] = PV[a + x] + v[a + x];
  }
  const W1 = width + 1;
  const PH = new Int32Array(height * W1);
  for (let y = 0; y < height; y++) {
    const o = y * W1, r = y * width;
    for (let x = 0; x < width; x++) PH[o + x + 1] = PH[o + x] + h[r + x];
  }
  return { PV, PH, W1 };
}

const iou = (p, q) => {
  const x0 = Math.max(p.x, q.x), y0 = Math.max(p.y, q.y);
  const x1 = Math.min(p.x + p.w, q.x + q.w), y1 = Math.min(p.y + p.h, q.y + q.h);
  if (x1 <= x0 || y1 <= y0) return 0;
  const i = (x1 - x0) * (y1 - y0);
  return i / (p.w * p.h + q.w * q.h - i);
};

// Returns [{ x, y, w, h, wide }] in frame pixels, sorted top-to-bottom, left-to-right.
export function findCells(frame, { gray } = {}) {
  return findCellsIn(gray ?? toGray(frame), frame.width, frame.height, frame.height);
}

// sizeHeight: the height the UI was laid out for, in this image's pixels.
function findCellsIn(g, width, height, sizeHeight) {
  const S = (CELL_AT_1440 * sizeHeight) / 1440;
  const lo = Math.round(S * 0.85), hi = Math.round(S * 1.12);
  const gap = Math.round(S * 0.06);
  const { v, h } = lineMaps(g, width, height);
  const { PV, PH, W1 } = prefixSums(v, h, width, height);

  // Coverage of a vertical side (column x, rows y..y+len-1) / horizontal side.
  const vcov = (x, y, len) => PV[(y + len) * width + x] - PV[y * width + x];
  const hcov = (x, y, len) => PH[y * W1 + x + len] - PH[y * W1 + x];

  const cand = [];
  const need = Math.round(lo * MIN_SIDE);
  for (let y = 1; y < height - lo - 1; y++) {
    for (let x = 1; x < width - lo - 1; x++) {
      if (!v[y * width + x] && !h[y * width + x]) continue;
      if (vcov(x, y, lo) < need || hcov(x, y, lo) < need) continue;
      const best = [null, null]; // best square, best wide box from this corner
      for (let s = lo; s <= hi && y + s < height; s++) {
        const left = vcov(x, y, s);
        if (left < s * MIN_SIDE) continue;
        for (const wide of [false, true]) {
          const base = wide ? 2 * s + gap : s;
          for (let w = base - 4; w <= base + 4; w++) {
            if (x + w >= width) break;
            const right = vcov(x + w - 1, y, s);
            if (right < s * MIN_SIDE) continue;
            const top = hcov(x, y, w);
            const bot = hcov(x, y + s - 1, w);
            if (top < w * MIN_SIDE || bot < w * MIN_SIDE) continue;
            const score = (left + right + top + bot) / (2 * s + 2 * w);
            const k = wide ? 1 : 0;
            if (score >= MIN_BOX && (!best[k] || score > best[k].score)) best[k] = { x, y, w, h: s, wide, score };
          }
        }
      }
      for (const b of best) if (b) cand.push(b);
    }
  }

  // Keep the best of each overlapping cluster; squares win over a wide box covering them.
  cand.sort((p, q) => q.score - p.score);
  const squares = [];
  for (const c of cand) if (!c.wide && !squares.some((k) => iou(k, c) > 0.3)) squares.push(c);
  const wides = [];
  for (const c of cand) {
    if (!c.wide || wides.some((k) => iou(k, c) > 0.3)) continue;
    if (squares.some((k) => iou(k, c) > 0.2)) continue;
    // Two cells side by side are not one wide slot: a wide slot has no line down its middle.
    const mid = c.x + Math.round(c.w / 2);
    let midLine = 0;
    for (let x = mid - gap - 3; x <= mid + gap + 3; x++) midLine = Math.max(midLine, vcov(x, c.y, c.h));
    if (midLine >= c.h * MIN_SIDE) continue;
    wides.push(c);
  }
  return [...squares, ...wides].map(({ x, y, w, h, wide }) => ({ x, y, w, h, wide })).sort((p, q) => p.y - q.y || p.x - q.x);
}

// Cells inside one rectangle r = { x, y, w, h } of the frame, in frame coordinates. Used by
// the live scanner to search again only where the screen changed.
export function findCellsInRegion(frame, r) {
  const { data, width } = frame;
  const g = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) {
    for (let x = 0, i = ((r.y + y) * width + r.x) * 4, o = y * r.w; x < r.w; x++, i += 4) g[o + x] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return findCellsIn(g, r.w, r.h, frame.height).map((c) => ({ ...c, x: c.x + r.x, y: c.y + r.y }));
}

// The cell list after the area `changed` was searched again (found = cells from a search of
// a larger rectangle around it): cells touching the changed area are replaced by what the
// search found there; the rest stay.
export function mergeCells(old, found, changed) {
  const touches = (c) => c.x < changed.x + changed.w && c.x + c.w > changed.x && c.y < changed.y + changed.h && c.y + c.h > changed.y;
  return [...old.filter((c) => !touches(c)), ...found.filter(touches)].sort((p, q) => p.y - q.y || p.x - q.x);
}
