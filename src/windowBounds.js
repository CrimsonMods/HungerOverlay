// Where the overlay window opens. Saved bounds are kept only while enough of the window lands on a
// connected display; otherwise (monitor unplugged or rearranged) it falls back to the default spot
// at the top right of the primary display.

const MIN_VISIBLE = 80; // px of width and height that must be on one display to grab and move it

function overlapOf(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return { w, h };
}

export function defaultBounds(workArea) {
  return { width: 360, height: 520, x: workArea.x + workArea.width - 380, y: workArea.y + 80 };
}

// saved: { x, y, width, height } | null; workAreas: the displays' work areas; primary: the primary's.
export function pickBounds(saved, workAreas, primary) {
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return defaultBounds(primary);
  const visible = workAreas.some((area) => {
    const { w, h } = overlapOf(saved, area);
    return w >= Math.min(MIN_VISIBLE, saved.width) && h >= Math.min(MIN_VISIBLE, saved.height);
  });
  return visible ? saved : defaultBounds(primary);
}
