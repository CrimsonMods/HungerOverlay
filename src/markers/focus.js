// Small pure helpers for focus-aware capture (no Electron, no DOM), tested in
// test/focus.test.js.

// Time between scans while the game isn't the window in front. Frames keep arriving at the
// stream's rate; the ones in between are closed without being read.
export const BACKGROUND_MS = 1000;

// Should the frame that arrived at `now` be scanned? Always while the game is in front.
// Behind another window, only when BACKGROUND_MS have passed since the last scan (a small
// allowance, because frames don't arrive exactly on time).
export function scanDue(now, lastScan, focused, gap = BACKGROUND_MS) {
  return focused || now - lastScan >= gap - 50;
}
