// Cheap check for "an inventory-type screen is open". Inventory, stash, loot container
// and creature loot screens all show a framed BACK button at the bottom-left; normal play
// never does. At 3440×1440 its double frame line runs x 63–276, y 1339–1396. The UI
// scales with the frame height and is anchored to the left edge.
//
// The button is looked for up to SLACK � height away from that spot (one screenshot at
// 1920�1080 had it 6 px right and 8 px up), but its four sides must still make a box of
// the right size, which a stray line in the game world doesn't.
//
// Only the pixels around that rectangle are read, so this is fine to run every second.

const BOX_1440 = { x0: 63, y0: 1339, x1: 276, y1: 1396 };
const SLACK = 1 / 90; // how far the button may sit from where it is expected (share of height)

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
  const m = Math.ceil(height / 120) + Math.ceil(height * SLACK);
  const x = Math.max(0, x0 - m), y = Math.max(0, y0 - m);
  return { x, y, w: Math.min(width, x1 + m) - x, h: Math.min(height, y1 + m) - y };
}

// The offset in [-slack, slack] where a side's line is covered best: { at, share }.
function bestLine(frame, horizontal, at, from, to, tol, slack) {
  let best = { at, share: -1 };
  for (let d = -slack; d <= slack; d++) {
    const share = lineShare(frame, horizontal, at + d, from, to, tol);
    if (share > best.share || (share === best.share && Math.abs(d) < Math.abs(best.at - at))) best = { at: at + d, share };
  }
  return best;
}

// Returns { open, sides: [top, bottom, left, right] } with each side's line coverage.
// frame: a whole frame, or a region of one as { data, width, height, ox, oy, fullHeight }.
export function menuOpen(frame) {
  const H = frame.fullHeight ?? frame.height;
  const { x0, y0, x1, y1 } = backButtonBox(H);
  const tol = Math.max(3, Math.round(H / 360));
  const slack = Math.ceil(H * SLACK);
  // Top and bottom first: the button is wide, so their middle part is sampled even when it
  // sits a little to one side. That gives its height on screen; the left and right sides
  // are then read at that height.
  const padX = Math.round((x1 - x0) * 0.08) + slack;
  const top = bestLine(frame, true, y0, x0 + padX, x1 - padX, tol, slack);
  const bot = bestLine(frame, true, y1, x0 + padX, x1 - padX, tol, slack);
  const dy = Math.round((top.at - y0 + bot.at - y1) / 2);
  const left = bestLine(frame, false, x0, y0 + dy + 6, y1 + dy - 6, tol, slack);
  const right = bestLine(frame, false, x1, y0 + dy + 6, y1 + dy - 6, tol, slack);
  const sides = [top.share, bot.share, left.share, right.share];
  // Lines found at different offsets must still be the button's height and width apart.
  const fits = Math.abs(bot.at - top.at - (y1 - y0)) <= 2 * tol && Math.abs(right.at - left.at - (x1 - x0)) <= 2 * tol;
  return { open: fits && sides.every((s) => s >= 0.6), sides };
}
