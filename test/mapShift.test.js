import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shiftImage, frameShift } from '../src/vision/mapShift.js';

// A 1280×720 view (the tracker's work size) into a larger random-blob texture, offset by
// (ox, oy); ui: a fixed light box.
const TW = 1800, TH = 1200;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const tex = new Uint8Array(TW * TH).fill(200);
for (let k = 0; k < 2400; k++) {
  const cx = rnd() * TW, cy = rnd() * TH, r = 4 + rnd() * 14, v = rnd() * 150;
  for (let y = Math.max(0, cy - r | 0); y < Math.min(TH, cy + r); y++)
    for (let x = Math.max(0, cx - r | 0); x < Math.min(TW, cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) tex[y * TW + x] = v;
}
function view(ox, oy, ui = false) {
  const w = 1280, h = 720, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = ui && x < 200 && y > 560 ? 255 : tex[(y + oy) * TW + x + ox];
      data.set([v, v, v, 255], (y * w + x) * 4);
    }
  return { data, width: w, height: h };
}

test('frameShift finds the slide between two frames, small to large, both ways', () => {
  for (const [dx, dy] of [[0, 0], [3, -2], [-37, 15], [120, 80], [-170, -60]]) {
    const a = shiftImage(view(300, 250)), b = shiftImage(view(300 - dx, 250 - dy));
    assert.deepEqual(frameShift(a, b), { dx, dy }, `slide ${dx},${dy}`);
  }
});

test('frameShift ignores masked UI that stays put while the map slides', () => {
  const mask = [{ x0: 0, y0: 560, x1: 200, y1: 720 }];
  const a = shiftImage(view(300, 250, true), mask), b = shiftImage(view(260, 240, true), mask);
  assert.deepEqual(frameShift(a, b), { dx: 40, dy: 10 });
});

test('frameShift keeps a still view still when most of the frame is flat (map dragged to a corner)', () => {
  const corner = (ox, oy, noise) => {
    const fr = view(ox, oy);
    for (let y = 0; y < 720; y++)
      for (let x = 0; x < 1280; x++) {
        const i = (y * 1280 + x) * 4, n = Math.round((noise() - 0.5) * 16);
        const v = x < 1088 || y < 576 ? 20 + n : fr.data[i] + n; // map only in the bottom-right 15 % × 20 %
        fr.data.set([v, v, v], i);
      }
    return fr;
  };
  for (let k = 0; k < 5; k++) {
    const a = shiftImage(corner(300, 250, rnd)), b = shiftImage(corner(300, 250, rnd));
    assert.deepEqual(frameShift(a, b), { dx: 0, dy: 0 });
  }
});
