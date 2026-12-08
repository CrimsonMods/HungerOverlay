// Which badge a recognised cell gets. Pure; used by markers.js and test/markers.test.js.
//
// items: item paths the cell's icon belongs to (usually one; a few icons are shared).
// badges: { path: { kind, left } } from badgeMap() in src/overlay/keep.js.
// kinds: { pinned, story, repeat, done } booleans from Settings.

const ORDER = ['pinned', 'story', 'repeat', 'done'];
const TEXT = { pinned: (n) => `★ ${n}`, story: (n) => `${n}`, repeat: (n) => `R ${n}`, done: () => '✓' };

export function badgeFor(items, badges, kinds) {
  let best = null;
  for (const p of items) {
    const b = badges[p];
    if (!b || !kinds[b.kind]) continue;
    if (!best || ORDER.indexOf(b.kind) < ORDER.indexOf(best.kind) || (b.kind === best.kind && b.left > best.left)) best = b;
  }
  return best ? { kind: best.kind, text: TEXT[best.kind](best.left) } : null;
}
