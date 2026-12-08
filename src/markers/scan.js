// Helpers for the live scanner (capture.js) that don't need a browser, so they can be tested.

// Rectangles to copy out of a captured frame so every cell (with a margin) is covered:
// cells in the same row are merged into one strip unless more than `gap` cell widths apart.
// Coordinates are even, as copying from a 4:2:0 video frame needs. `extra` rectangles
// (e.g. the BACK-button corner) are added as they are.
export function copyRects(cells, width, height, { margin = 6, gap = 1.5, extra = [] } = {}) {
  const rows = new Map();
  for (const c of cells) {
    const key = Math.round(c.y / 8);
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(c);
  }
  const out = [];
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    let cur = null;
    for (const c of row) {
      if (cur && c.x - (cur.x1 - margin) <= c.w * gap) {
        cur.x1 = Math.max(cur.x1, c.x + c.w + margin);
        cur.y0 = Math.min(cur.y0, c.y - margin);
        cur.y1 = Math.max(cur.y1, c.y + c.h + margin);
      } else {
        if (cur) out.push(cur);
        cur = { x0: c.x - margin, y0: c.y - margin, x1: c.x + c.w + margin, y1: c.y + c.h + margin };
      }
    }
    if (cur) out.push(cur);
  }
  for (const r of extra) out.push({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });
  return out.map((r) => evenRect(r, width, height)).filter((r) => r.w > 0 && r.h > 0);
}

function evenRect({ x0, y0, x1, y1 }, width, height) {
  const W = width & ~1, H = height & ~1;
  const x = Math.max(0, Math.floor(x0) & ~1), y = Math.max(0, Math.floor(y0) & ~1);
  const xe = Math.min(W, (Math.ceil(x1) + 1) & ~1), ye = Math.min(H, (Math.ceil(y1) + 1) & ~1);
  return { x, y, w: xe - x, h: ye - y };
}

// Sparse brightness samples of a luma (Y) plane, to tell cheaply whether the screen changed.
export const SAMPLE_STEP = 24;
export function lumaSamples(y, width, height, stride = width, step = SAMPLE_STEP) {
  const out = new Uint8Array(Math.ceil(width / step) * Math.ceil(height / step));
  let i = 0;
  for (let r = step >> 1; r < height; r += step)
    for (let c = step >> 1; c < width; c += step) out[i++] = y[r * stride + c];
  return out.subarray(0, i);
}

// Share of samples that differ by more than `by` levels, and the rectangle (frame pixels)
// around them: { share, box } (box null when nothing changed; share 1 when sizes differ).
export function changedArea(a, b, width, height, { by = 20, step = SAMPLE_STEP } = {}) {
  if (!a || !b || a.length !== b.length) return { share: 1, box: { x: 0, y: 0, w: width, h: height } };
  const cols = Math.ceil((width - (step >> 1)) / step);
  let n = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) <= by) continue;
    n++;
    const c = i % cols, r = (i / cols) | 0;
    x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, r); y1 = Math.max(y1, r);
  }
  if (!n) return { share: 0, box: null };
  // A change can reach up to a sample spacing past the outermost changed samples.
  const x = Math.max(0, (x0 - 1) * step), y = Math.max(0, (y0 - 1) * step);
  return { share: n / a.length, box: { x, y, w: Math.min(width, (x1 + 2) * step) - x, h: Math.min(height, (y1 + 2) * step) - y } };
}

// Share of samples that differ by more than `by` levels (1 when the sizes differ).
export function changedShare(a, b, by = 20) {
  if (!a || !b || a.length !== b.length) return 1;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > by) n++;
  return n / a.length;
}
