// Cheap check for "an inventory-type screen is open". Inventory, stash, loot container
// and creature loot screens all show a framed BACK button at the bottom-left; normal play
// never does. At 3440×1440 its double frame line runs x 63–276, y 1339–1396. The UI
// scales with the frame height and is anchored to the left edge.
//
// Only the pixels around that rectangle are read, so this is fine to run every second.

const BOX_1440 = { x0: 63, y0: 1339, x1: 276, y1: 1396 };

const lum = (d, i) => (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;

// Share of positions along a line (±tol px across it) where a pixel is a thin bright line:
// brighter by `rise` than the pixels 3 px either side across the line.
// (x, y) are full-frame coordinates; the frame may hold only a region starting at (ox, oy).
function lineShare(frame, horizontal, at, from, to, tol, rise = 10) {
  const { data, width, height, ox = 0, oy = 0 } = frame;
  let hit = 0, n = 0;
  for (let i = from; i <= to; i++) {
    n++;
    for (let d = -tol; d <= tol; d++) {
      const x = (horizontal ? i : at + d) - ox;
      const y = (horizontal ? at + d : i) - oy;
      if (x < 3 || y < 3 || x >= width - 3 || y >= height - 3) continue;
      const c = lum(data, (y * width + x) * 4);
      const a = horizontal ? lum(data, ((y - 3) * width + x) * 4) : lum(data, (y * width + x - 3) * 4);
      const b = horizontal ? lum(data, ((y + 3) * width + x) * 4) : lum(data, (y * width + x + 3) * 4);
      if (c >= 40 && c - a >= rise && c - b >= rise) {
        hit++;
        break;
      }
    }
  }
  return n ? hit / n : 0;
}

export function backButtonBox(height) {
  const k = height / 1440;
  return { x0: Math.round(BOX_1440.x0 * k), y0: Math.round(BOX_1440.y0 * k), x1: Math.round(BOX_1440.x1 * k), y1: Math.round(BOX_1440.y1 * k) };
}

// The area menuOpen reads, with a margin: the live scanner copies only this out of the
// captured frame while no menu is open.
export function backButtonRegion(width, height) {
  const { x0, y0, x1, y1 } = backButtonBox(height);
  const m = Math.ceil(height / 120);
  const x = Math.max(0, x0 - m), y = Math.max(0, y0 - m);
  return { x, y, w: Math.min(width, x1 + m) - x, h: Math.min(height, y1 + m) - y };
}

// Returns { open, sides: [top, bottom, left, right] } with each side's line coverage.
// frame: a whole frame, or a region of one as { data, width, height, ox, oy, fullHeight }.
export function menuOpen(frame) {
  const H = frame.fullHeight ?? frame.height;
  const { x0, y0, x1, y1 } = backButtonBox(H);
  const tol = Math.max(3, Math.round(H / 360));
  const pad = Math.round((x1 - x0) * 0.08);
  const sides = [
    lineShare(frame, true, y0, x0 + pad, x1 - pad, tol),
    lineShare(frame, true, y1, x0 + pad, x1 - pad, tol),
    lineShare(frame, false, x0, y0 + 6, y1 - 6, tol),
    lineShare(frame, false, x1, y0 + 6, y1 - 6, tol),
  ];
  return { open: sides.every((s) => s >= 0.6), sides };
}
