// Icon fingerprints and matching. Pure JS (runs in Node and in the capture renderer).
//
// A fingerprint is the icon area resampled to N×N RGB. In game the icon is drawn over a
// rarity-tinted background with badges in three corners (rarity dots top-left, lock /
// cross / "!" top-right, stack count bottom-right), so each downloaded icon carries a
// weight per pixel: high on the item itself, zero on its flat background and on the badge
// corners. Matching is weighted correlation, which ignores overall brightness and contrast.
import { sampleBox } from './image.js';

export const N = 20;

// The in-game icon fills this share of the cell, centred on it.
export const ICON_IN_CELL = 0.97;

// Badge corners, in N×N grid units: [x0, y0, x1, y1) .
const BADGES = [
  [0, 0, 6, 5], // rarity dots
  [14, 0, 20, 6], // lock, cross, "!"
  [13, 14, 20, 20], // stack count
];
export const badgeMask = (() => {
  const m = new Uint8Array(N * N).fill(1);
  for (const [x0, y0, x1, y1] of BADGES) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * N + x] = 0;
  return m;
})();

// Weights for a downloaded icon (N×N RGB floats): its background colour is the median of
// the outer ring; pixels close to it get low weight.
export function iconWeights(vec) {
  const ring = [];
  for (let i = 0; i < N; i++) for (const [x, y] of [[i, 0], [i, N - 1], [0, i], [N - 1, i]]) ring.push(y * N + x);
  const med = [0, 1, 2].map((c) => {
    const v = ring.map((p) => vec[p * 3 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
  const w = new Float32Array(N * N);
  for (let p = 0; p < N * N; p++) {
    const d = Math.hypot(vec[p * 3] - med[0], vec[p * 3 + 1] - med[1], vec[p * 3 + 2] - med[2]);
    w[p] = badgeMask[p] * Math.min(1, Math.max(0, (d - 8) / 24));
  }
  return w;
}

// Weighted Pearson correlation of cell vs icon over all three channels.
export function score(cell, icon, w) {
  let sw = 0, sx = 0, sy = 0;
  for (let p = 0; p < N * N; p++) {
    const k = w[p];
    if (!k) continue;
    const o = p * 3;
    sw += 3 * k;
    sx += k * (cell[o] + cell[o + 1] + cell[o + 2]);
    sy += k * (icon[o] + icon[o + 1] + icon[o + 2]);
  }
  if (sw < 30) return -1; // icon has almost no foreground
  const mx = sx / sw, my = sy / sw;
  let sxx = 0, syy = 0, sxy = 0;
  for (let p = 0; p < N * N; p++) {
    const k = w[p];
    if (!k) continue;
    for (let c = 0; c < 3; c++) {
      const a = cell[p * 3 + c] - mx, b = icon[p * 3 + c] - my;
      sxx += k * a * a;
      syy += k * b * b;
      sxy += k * a * b;
    }
  }
  return sxy / Math.sqrt(sxx * syy + 1e-6);
}

// Icon box for a cell: centred, ICON_IN_CELL of the cell height (wide slots: left-aligned
// square is not right, so wide slots use their full height centred too).
export function iconBox(cell, dx = 0, dy = 0, scale = 1) {
  const s = cell.h * ICON_IN_CELL * scale;
  return { x: cell.x + (cell.w - s) / 2 + dx, y: cell.y + (cell.h - s) / 2 + dy, s };
}

export function cellVector(frame, cell, dx = 0, dy = 0, scale = 1) {
  const b = iconBox(cell, dx, dy, scale);
  return sampleBox(frame, b.x, b.y, b.s, b.s, N);
}

// An empty slot is dark and flat apart from its corner brackets.
export function looksEmpty(vec) {
  let s = 0, ss = 0, n = 0;
  for (let y = 3; y < N - 3; y++)
    for (let x = 3; x < N - 3; x++) {
      const p = (y * N + x) * 3;
      const v = (vec[p] + vec[p + 1] + vec[p + 2]) / 3;
      s += v;
      ss += v * v;
      n++;
    }
  const mean = s / n;
  const sd = Math.sqrt(Math.max(0, ss / n - mean * mean));
  return mean < 28 && sd < 6;
}

// index: { icons: [{ vec: Float32Array, w: Float32Array, items: [...] }] }
// Returns { best, second, score, margin } or { empty: true }.
const SHIFTS = [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]];
const SCALES = [1, 0.96, 1.04];

// Summed-area table of the frame around a cell, so the many shifted/scaled resamples of the
// cell cost a few lookups per sample instead of re-reading every pixel. Gives exactly what
// sampleBox gives for boxes inside the area.
function cellSampler(frame, cell) {
  const { data, width, height } = frame;
  const unit = cell.h / 105;
  const big = iconBox(cell, 0, 0, Math.max(...SCALES));
  const pad = Math.ceil(2 * unit) + 2;
  const X0 = Math.max(0, Math.floor(big.x) - pad), Y0 = Math.max(0, Math.floor(big.y) - pad);
  const X1 = Math.min(width, Math.ceil(big.x + big.s) + pad + 1), Y1 = Math.min(height, Math.ceil(big.y + big.s) + pad + 1);
  const w = X1 - X0, h = Y1 - Y0, W1 = w + 1;
  const S = new Float64Array((h + 1) * W1 * 3); // S[(y*W1+x)*3+c] = sum over [0,x)×[0,y)
  for (let y = 0; y < h; y++) {
    let r = 0, g = 0, b = 0;
    let p = ((Y0 + y) * width + X0) * 4;
    const above = y * W1 * 3, row = (y + 1) * W1 * 3;
    for (let x = 0; x < w; x++, p += 4) {
      r += data[p];
      g += data[p + 1];
      b += data[p + 2];
      const o = row + (x + 1) * 3, a = above + (x + 1) * 3;
      S[o] = S[a] + r;
      S[o + 1] = S[a + 1] + g;
      S[o + 2] = S[a + 2] + b;
    }
  }
  return (dx = 0, dy = 0, scale = 1) => {
    const bx = iconBox(cell, dx, dy, scale);
    const sx = bx.s / N, sy = bx.s / N;
    if (bx.x < X0 || bx.y < Y0 || bx.x + bx.s > X1 - 1 || bx.y + bx.s > Y1 - 1) return sampleBox(frame, bx.x, bx.y, bx.s, bx.s, N);
    const out = new Float32Array(N * N * 3);
    const xs = new Int32Array(N + 1), ys = new Int32Array(N + 1);
    for (let i = 0; i < N; i++) {
      xs[i] = Math.floor(bx.x + i * sx) - X0;
      ys[i] = Math.floor(bx.y + i * sy) - Y0;
    }
    for (let j = 0; j < N; j++) {
      const y0 = ys[j], y1 = Math.max(y0 + 1, Math.floor(bx.y + (j + 1) * sy) - Y0);
      for (let i = 0; i < N; i++) {
        const x0 = xs[i], x1 = Math.max(x0 + 1, Math.floor(bx.x + (i + 1) * sx) - X0);
        const c = (x1 - x0) * (y1 - y0);
        const a = (y0 * W1 + x0) * 3, b = (y0 * W1 + x1) * 3, d = (y1 * W1 + x0) * 3, e = (y1 * W1 + x1) * 3;
        const o = (j * N + i) * 3;
        out[o] = (S[e] - S[b] - S[d] + S[a]) / c;
        out[o + 1] = (S[e + 1] - S[b + 1] - S[d + 1] + S[a + 1]) / c;
        out[o + 2] = (S[e + 2] - S[b + 2] - S[d + 2] + S[a + 2]) / c;
      }
    }
    return out;
  };
}

// score() rewritten as one pass: with the icon's weighted, centred values precomputed,
// correlation = Σ a·wb / sqrt((Σ k·a² − (Σ k·a)²/sw) · syy). Same result as score().
const prepared = new WeakMap();
function prep(icon) {
  let p = prepared.get(icon);
  if (p) return p;
  const { vec, w } = icon;
  let sw = 0, sy = 0;
  for (let q = 0; q < N * N; q++) {
    sw += 3 * w[q];
    sy += w[q] * (vec[q * 3] + vec[q * 3 + 1] + vec[q * 3 + 2]);
  }
  const my = sw ? sy / sw : 0;
  const wb = new Float32Array(N * N * 3);
  let syy = 0;
  for (let q = 0; q < N * N; q++)
    for (let c = 0; c < 3; c++) {
      const b = vec[q * 3 + c] - my;
      wb[q * 3 + c] = w[q] * b;
      syy += w[q] * b * b;
    }
  p = { w, wb, sw, syy };
  prepared.set(icon, p);
  return p;
}
function cellSums(a) {
  const s1 = new Float32Array(N * N), s2 = new Float32Array(N * N);
  for (let q = 0; q < N * N; q++) {
    const r = a[q * 3], g = a[q * 3 + 1], b = a[q * 3 + 2];
    s1[q] = r + g + b;
    s2[q] = r * r + g * g + b * b;
  }
  return { a, s1, s2 };
}
function fastScore(cs, ip) {
  if (ip.sw < 30) return -1;
  const { a, s1, s2 } = cs, { w, wb } = ip;
  let xy = 0, A1 = 0, A2 = 0;
  for (let q = 0, o = 0; q < N * N; q++, o += 3) {
    const k = w[q];
    A1 += k * s1[q];
    A2 += k * s2[q];
    xy += a[o] * wb[o] + a[o + 1] * wb[o + 1] + a[o + 2] * wb[o + 2];
  }
  const sxx = A2 - (A1 * A1) / ip.sw;
  return xy / Math.sqrt(Math.max(0, sxx) * ip.syy + 1e-6);
}

export function matchCell(frame, cell, index, { top = 6 } = {}) {
  const sample = cellSampler(frame, cell);
  const base = sample();
  if (looksEmpty(base)) return { empty: true };
  const bs = cellSums(base);
  const all = index.icons.map((ic, i) => ({ i, s: fastScore(bs, prep(ic)) })).sort((a, b) => b.s - a.s);
  // The shortlist always reaches the best icon of another item than the leader: an item can
  // have several icons (the site's and ones you taught), and the lead that counts is over
  // the best other item, not over another picture of the same one.
  const itemOf = (i) => index.icons[i].items.map((it) => it.path).join('|');
  const lead = all.length ? itemOf(all[0].i) : '';
  let end = Math.min(top, all.length);
  if (!all.slice(0, end).some(({ i }) => itemOf(i) !== lead)) {
    const k = all.findIndex(({ i }) => itemOf(i) !== lead);
    if (k >= 0) end = k + 1;
  }
  const coarse = all.slice(0, end);
  // Refine the shortlist over small shifts and scales (cell boxes can be off by a line).
  const unit = cell.h / 105;
  const vecs = [];
  for (const sc of SCALES) for (const [dx, dy] of SHIFTS) vecs.push(cellSums(sample(dx * unit, dy * unit, sc)));
  const ranked = coarse
    .map(({ i }) => {
      const ip = prep(index.icons[i]);
      let s = -1;
      for (const v of vecs) s = Math.max(s, fastScore(v, ip));
      return { i, s };
    })
    .sort((a, b) => b.s - a.s);
  const best = ranked[0];
  const second = ranked.find(({ i }) => itemOf(i) !== itemOf(best.i)) ?? { s: -1 };
  return { best: best.i, score: best.s, second: second.i, margin: best.s - second.s };
}
