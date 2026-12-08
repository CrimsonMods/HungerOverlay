// Cheap check for "the full-screen map is open": its help box (Pan Around / Adjust Zoom /
// CLOSE) sits at the bottom-left and nothing else looks like it. The box is compared, as a
// 24×17 grid of mean grey levels, with the same grid taken from data/screens/map-default.jpg.
// On the saved screenshots the three map views score 0.91–1.0 and every other screen ≤ 0.13.
// The UI scales with the frame height and is anchored to the left edge. Only the box is
// read, so this can run several times a second.

const BOX = { x0: 28 / 837, y0: 668 / 837, x1: 225 / 837, y1: 807 / 837 }; // share of height
const CW = 24, CH = 17;
const TEMPLATE = [7,7,7,5,4,5,6,5,6,6,6,7,7,5,4,5,5,6,5,6,6,6,7,7,2,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,2,0,30,101,24,12,21,1,3,13,1,1,1,13,0,0,0,0,0,1,1,0,0,1,2,0,48,134,47,35,85,92,60,90,65,67,83,69,0,0,0,0,0,1,1,0,0,1,2,0,19,91,32,7,13,20,17,19,11,13,17,13,0,0,0,0,0,0,0,0,0,1,2,0,0,1,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,1,2,0,2,48,6,1,1,2,0,0,1,1,0,0,0,0,0,0,0,0,0,0,0,1,2,0,30,135,46,12,66,72,41,38,38,46,47,55,21,0,0,0,0,0,0,0,0,1,2,0,33,116,48,17,39,68,36,37,25,35,42,47,18,0,0,0,0,0,0,0,0,1,1,0,4,39,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,0,1,1,1,0,0,0,1,0,0,1,0,0,1,1,0,1,1,1,1,1,0,1,2,0,22,28,29,29,29,29,29,29,29,28,29,29,29,29,29,29,29,29,28,21,0,1,2,0,28,26,29,29,29,29,29,32,34,31,36,35,37,29,29,29,29,29,27,25,0,1,1,0,28,27,29,29,29,29,29,55,54,52,59,56,63,29,29,29,29,29,27,25,0,1,1,0,26,25,27,27,27,27,27,27,27,27,27,27,27,27,27,27,27,27,25,24,0,1,1,0,14,22,22,22,22,22,22,23,23,22,22,22,23,22,22,22,23,22,22,14,0,1,1,1,1,1,1,1,0,1,1,1,1,1,1,1,1,1,1,0,1,1,1,1,1,1];
export const MAP_OPEN_MIN = 0.6;

// The box in pixels for a frame height.
export function mapBox(height) {
  return { x0: Math.round(BOX.x0 * height), y0: Math.round(BOX.y0 * height), x1: Math.round(BOX.x1 * height), y1: Math.round(BOX.y1 * height) };
}

// The area mapScreenOpen reads, with a margin: the live scanner can copy just this.
export function mapBoxRegion(width, height) {
  const b = mapBox(height);
  const m = Math.ceil(height / 120);
  const x = Math.max(0, b.x0 - m), y = Math.max(0, b.y0 - m);
  return { x, y, w: Math.min(width, b.x1 + m) - x, h: Math.min(height, b.y1 + m) - y };
}

// frame: a whole frame { data RGBA, width, height }, or a region of one with
// { ox, oy, fullHeight } like src/vision/screen.js. Returns { open, score }.
export function mapScreenOpen(frame) {
  const { data, width, ox = 0, oy = 0 } = frame;
  const H = frame.fullHeight ?? frame.height;
  const x0 = BOX.x0 * H - ox, y0 = BOX.y0 * H - oy;
  const w = (BOX.x1 - BOX.x0) * H, h = (BOX.y1 - BOX.y0) * H;
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let j = 0; j < CH; j++) {
    for (let i = 0; i < CW; i++) {
      let s = 0, c = 0;
      const ya = Math.max(0, Math.floor(y0 + (j * h) / CH)), yb = Math.min(frame.height, y0 + ((j + 1) * h) / CH);
      const xa = Math.max(0, Math.floor(x0 + (i * w) / CW)), xb = Math.min(width, x0 + ((i + 1) * w) / CW);
      for (let y = ya; y < yb; y++) {
        for (let x = xa; x < xb; x++) {
          const p = (y * width + x) * 4;
          s += (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
          c++;
        }
      }
      if (!c) continue;
      const a = TEMPLATE[j * CW + i], b = s / c;
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
  }
  if (n < CW * CH * 0.9) return { open: false, score: 0 };
  const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  const score = va > 0 && vb > 0 ? (sab - (sa * sb) / n) / Math.sqrt(va * vb) : 0;
  return { open: score >= MAP_OPEN_MIN, score };
}
