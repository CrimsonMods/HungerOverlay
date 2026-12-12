// Where the in-game map sits on screen. The game draws the same picture the site serves
// (data/images), only scaled and shifted, so a frame is described by
//   screen = (ox, oy) + sitePx × s
// (measured on data/screens/map-*.jpg; see test/mapLocate.test.js).
//
// - Default view: a square of side DEFAULT_SIDE × frame height, centred.
// - You pan with the mouse and zoom with the wheel (the close-ups were exactly 6×).
//
// Method: normalised cross-correlation (NCC) between box averages of the frame and of the
// map picture, read in O(1) from integral images. Frame cells that fall off the map are
// compared with a dark value, so the paper's edge against the dark background counts too.
//  1. Coarse: frame grid 32 cells wide; for each scale from the default view to 7× the map
//     is averaged onto the same cell size and every whole-cell shift is tried.
//  2. Refine the best few on grids 96, 192 and 320 cells wide with halving steps; only the
//     best two go on to 192 and only the winner to 320.
// The coarse grid also blurs out the diagonal hatching near the map's edges, which repeats
// closely enough to fool a fine search on its own.
// Pure JS (no Node APIs) so the capture renderer can run it too.
import { toGray } from './image.js';

export const DEFAULT_SIDE = 793 / 837; // map side / frame height in the default view
const MAX_ZOOM = 7;
const COARSE = 32; // coarse frame grid width in cells
const SCALE_STEP = 1.08;
const LEVELS = [96, 192, 320]; // refinement grids (width in cells)
const KEEP = 4; // candidates carried from the coarse pass
const STRONG = 0.9; // a quick identification must fit this well (right maps 0.96+, a zoomed-in wrong one 0.82)
const MIN_ON_MAP = 0.12; // share of usable cells that must be on the map
const BG = 20; // grey level standing in for the dark background around the map

// Integral image of a grey image: I[y*(w+1)+x] = sum of g over [0,x)×[0,y).
export function integral(g, w, h) {
  const W1 = w + 1;
  // Sums stay below 2^32 up to ~16.8 M pixels (a 2048² map, a 4K frame), so 32-bit ints
  // are exact and take half the memory of doubles.
  const I = w * h * 255 < 2 ** 32 ? new Uint32Array(W1 * (h + 1)) : new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    const r = y * w, o = (y + 1) * W1, p = y * W1;
    for (let x = 0; x < w; x++) {
      row += g[r + x];
      I[o + x + 1] = I[p + x + 1] + row;
    }
  }
  return { I, w, h };
}

// Mean of the box [x0,x1)×[y0,y1) after rounding and clipping; NaN when empty.
function boxMean({ I, w, h }, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.min(w, Math.round(x0)));
  x1 = Math.max(0, Math.min(w, Math.round(x1)));
  y0 = Math.max(0, Math.min(h, Math.round(y0)));
  y1 = Math.max(0, Math.min(h, Math.round(y1)));
  const n = (x1 - x0) * (y1 - y0);
  if (n <= 0) return NaN;
  const W1 = w + 1;
  return (I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0]) / n;
}

// Frame areas that are not map: the help box (bottom-left) and the build text (top-right).
// The UI scales with the frame height.
export function uiMask(width, height) {
  return [
    { x0: 0, y0: height * 0.79, x1: height * 0.28, y1: height },
    { x0: width - height * 0.45, y0: 0, x1: width, y1: height * 0.05 },
  ];
}

// Prepares a map picture (grey Uint8Array, side × side) once. siteSide: the picture's size
// on the site (4096 / 4670); transforms in and out are in those pixels. A 2048 copy is plenty.
export function prepareMap(grey, side, siteSide = side) {
  return { side, siteSide, ii: integral(grey, side, side), grids: new Map() };
}

// Prepares a frame ({ data RGBA, width, height }) once per frame.
export function prepareFrame(frame) {
  const g = toGray(frame);
  return { width: frame.width, height: frame.height, ii: integral(g, frame.width, frame.height), mask: uiMask(frame.width, frame.height), grids: new Map() };
}

// Default view in site pixels.
export function defaultView(width, height, siteSide) {
  const px = DEFAULT_SIDE * height;
  return { s: px / siteSide, ox: (width - px) / 2, oy: (height - px) / 2 };
}

// Frame grid: cell means and which cells are usable (not under the UI).
function frameGrid(F, cols) {
  if (F.grids.has(cols)) return F.grids.get(cols);
  const c = F.width / cols;
  const rows = Math.max(1, Math.floor(F.height / c));
  const v = new Float32Array(cols * rows);
  const ok = new Uint8Array(cols * rows);
  let usable = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x0 = i * c, y0 = j * c, x1 = x0 + c, y1 = y0 + c;
      if (F.mask.some((m) => x1 > m.x0 && x0 < m.x1 && y1 > m.y0 && y0 < m.y1)) continue;
      v[j * cols + i] = boxMean(F.ii, x0, y0, x1, y1);
      ok[j * cols + i] = 1;
      usable++;
    }
  }
  const G = { c, cols, rows, v, ok, usable };
  F.grids.set(cols, G);
  return G;
}

function ncc(n, sa, sb, saa, sbb, sab) {
  const cov = sab - (sa * sb) / n, va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return va > 1e-6 && vb > 1e-6 ? cov / Math.sqrt(va * vb) : -1;
}

// NCC of the frame grid against the map for transform t (internal px: s per M.side px).
function score(M, G, s, ox, oy) {
  let on = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const k = G.c / s; // cell size in map px
  for (let j = 0; j < G.rows; j++) {
    const my0 = (j * G.c - oy) / s;
    const yIn = my0 >= 0 && my0 + k <= M.side;
    for (let i = 0; i < G.cols; i++) {
      const q = j * G.cols + i;
      if (!G.ok[q]) continue;
      const mx0 = (i * G.c - ox) / s;
      let a = BG;
      if (yIn && mx0 >= 0 && mx0 + k <= M.side) {
        a = boxMean(M.ii, mx0, my0, mx0 + k, my0 + k);
        on++;
      }
      const b = G.v[q];
      sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
  }
  if (on < G.usable * MIN_ON_MAP) return -1;
  return ncc(G.usable, sa, sb, saa, sbb, sab);
}

// The map averaged onto cells of k map px, starting at the map's corner (coarse pass).
function mapGrid(M, k) {
  const n = Math.max(1, Math.floor(M.side / k));
  const v = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v[j * n + i] = boxMean(M.ii, i * k, j * k, (i + 1) * k, (j + 1) * k);
  return { n, v };
}

// Coarse pass at one scale: whole-cell shifts (u, v) put map cell (i - u, j - v) under frame
// cell (i, j), i.e. ox = u·c, oy = v·c. Pushes { s, ox, oy, score } candidates.
function coarseAt(M, G, s, out, win) {
  const k = G.c / s;
  const { n, v: mv } = mapGrid(M, k);
  const need = G.usable * MIN_ON_MAP;
  for (let v = -n + 1; v < G.rows; v++) {
    if (win && (v * G.c < win.y0 || v * G.c > win.y1)) continue;
    for (let u = -n + 1; u < G.cols; u++) {
      if (win && (u * G.c < win.x0 || u * G.c > win.x1)) continue;
      let on = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (let j = 0; j < G.rows; j++) {
        const mj = j - v;
        const yIn = mj >= 0 && mj < n;
        const row = mj * n - u;
        for (let i = 0; i < G.cols; i++) {
          const q = j * G.cols + i;
          if (!G.ok[q]) continue;
          const mi = i - u;
          let a = BG;
          if (yIn && mi >= 0 && mi < n) {
            a = mv[row + i];
            on++;
          }
          const b = G.v[q];
          sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
        }
      }
      if (on < need) continue;
      const r = ncc(G.usable, sa, sb, saa, sbb, sab);
      if (r > -1) out.push({ s, ox: u * G.c, oy: v * G.c, score: r });
    }
  }
}

const toInternal = (M, t) => t && { ...t, s: (t.s * M.siteSide) / M.side };
const toSite = (M, t) => t && { ...t, s: (t.s * M.side) / M.siteSide };

// Scores a given transform (site px) on a fine grid: to check a tracked transform cheaply.
export function scoreAt(F, M, t) {
  const i = toInternal(M, t);
  return score(M, frameGrid(F, LEVELS[1]), i.s, i.ox, i.oy);
}

// Finds { s, ox, oy, score } (site px) for map M in prepared frame F, or null.
// opts.prev: last known transform; only scales within ×/÷1.6 and offsets near where a
// zoom about the screen centre would put the map are tried (tracking, much faster).
export function locateMap(F, M, { prev = null } = {}) {
  const p = toInternal(M, prev);
  const d = toInternal(M, defaultView(F.width, F.height, M.siteSide));
  const G0 = frameGrid(F, COARSE);
  const cands = [];
  const sMin = p ? p.s / 1.6 : d.s * 0.97;
  const sMax = p ? p.s * 1.6 : d.s * MAX_ZOOM;
  for (let s = sMin; s <= sMax; s *= SCALE_STEP) {
    let win = null;
    if (p) {
      const r = F.width * 0.4, cx = F.width / 2, cy = F.height / 2;
      const px = cx - ((cx - p.ox) * s) / p.s, py = cy - ((cy - p.oy) * s) / p.s;
      win = { x0: px - r, x1: px + r, y0: py - r, y1: py + r };
    }
    coarseAt(M, G0, s, cands, win);
  }
  for (const t of p ? [p] : [d]) cands.push({ ...t, score: score(M, G0, t.s, t.ox, t.oy) });
  cands.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of cands) {
    if (kept.length >= KEEP) break;
    if (kept.some((k) => Math.abs(Math.log(k.s / c.s)) < 0.04 && Math.hypot(k.ox - c.ox, k.oy - c.oy) < G0.c * 1.5)) continue;
    kept.push(c);
  }

  const cx = F.width / 2, cy = F.height / 2;
  let list = kept.map((c) => ({ ...c, ds: 0.04, dp: G0.c / 2 }));
  for (const [li, cols] of LEVELS.entries()) {
    const G = frameGrid(F, cols);
    list = list.map((start) => {
      let b = { ...start, score: score(M, G, start.s, start.ox, start.oy) };
      let { ds, dp } = start;
      for (let pass = 0; pass < 3; pass++) {
        const c = b;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
          if (!i && !j && !k) continue;
          // Scale about the frame centre so scale and shift stay independent.
          const s = c.s * (1 + i * ds);
          const ox = cx - ((cx - c.ox) * s) / c.s + j * dp, oy = cy - ((cy - c.oy) * s) / c.s + k * dp;
          const r = score(M, G, s, ox, oy);
          if (r > b.score) b = { s, ox, oy, score: r };
        }
        if (b === c) { ds /= 2; dp /= 2; }
      }
      return { ...b, ds, dp };
    });
    list.sort((a, b) => b.score - a.score);
    list = list.slice(0, li === 0 ? 2 : 1);
  }
  const best = list[0];
  return best ? snapDefault(F, M, toSite(M, { s: best.s, ox: best.ox, oy: best.oy, score: best.score })) : null;
}

// The default view is a known exact state: a result this close to it is snapped onto it.
export function snapDefault(F, M, t) {
  if (!t) return t;
  const d = defaultView(F.width, F.height, M.siteSide);
  const near = Math.abs(t.s / d.s - 1) < 0.015 && Math.abs(t.ox - d.ox) < F.height * 0.012 && Math.abs(t.oy - d.oy) < F.height * 0.012;
  return near ? { ...d, score: t.score } : t;
}

// Which map is open. maps: { [slug]: prepared map }; hint: the slug seen last, tried first.
// Locates the view once with one map, then ranks every map at that view: opened zoomed out,
// all maps share the square's place, only their details differ, and the right one ranks first.
// When nothing fits there (zoomed in on another map) it searches each map in full.
// Returns { slug, ...transform } or null when nothing scores at least minScore.
export function identifyMap(F, maps, { minScore = 0.75, hint = null } = {}) {
  const slugs = Object.keys(maps);
  const first = maps[hint] ? hint : slugs[0];
  const t = locateMap(F, maps[first]);
  const found = { [first]: t }; // searches already run, reused by the full search below
  if (t) {
    const G = frameGrid(F, LEVELS[1]);
    let top = null;
    for (const slug of slugs) {
      const M = maps[slug];
      const tt = { s: (t.s * maps[first].siteSide) / M.siteSide, ox: t.ox, oy: t.oy };
      const i = toInternal(M, tt);
      const r = score(M, G, i.s, i.ox, i.oy);
      if (!top || r > top.score) top = { slug, t: tt, score: r };
    }
    if (top.score >= STRONG) {
      if (top.slug === first) return { slug: first, ...t };
      const r = locateMap(F, maps[top.slug], { prev: top.t });
      if (r && r.score >= STRONG) return { slug: top.slug, ...r };
      if (r) found[top.slug] = r;
    }
  }
  let best = null;
  for (const [slug, M] of Object.entries(maps)) {
    const r = slug in found ? found[slug] : locateMap(F, M);
    if (r && (!best || r.score > best.score)) best = { slug, ...r };
  }
  return best && best.score >= minScore ? best : null;
}

// Screen position of a site-picture point.
export const toScreen = (t, x, y) => ({ x: t.ox + x * t.s, y: t.oy + y * t.s });
