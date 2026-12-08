// "Items to keep": items your unfinished quests will ask for, with quantities.
// Pure functions, used by the overlay and by test/keep.test.js.

const pathOf = (href) => (href ? href.replace(/[?#].*$/, '').replace(/\/$/, '') : null);

// Items one objective asks for: [{ path, qty }].
// Linked item  -> "Find 10x Flour." (qty from "<n>x", default 1)
// No link      -> match item names in the text: "Deposit 1x Robust Ampoule, 1x Fresh Baguette …"
export function objectiveNeeds(o, itemsByName) {
  if (!['Collect', 'Deposit'].includes(o.type)) return [];
  const qtyIn = (s) => Number(s.match(/(\d+)\s*x\b/i)?.[1] ?? 1);
  if (o.items?.length) return [{ path: pathOf(o.items[0].href), qty: qtyIn(o.text) }];
  // Unlinked Collect text is route notes ("Bronze Key → Gold Key"), not items to bring.
  if (o.type !== 'Deposit') return [];

  const found = [];
  const text = o.text.toLowerCase();
  // Longest names first so "Grey Ham" isn't shadowed by a shorter name inside it.
  for (const [name, path] of itemsByName) {
    const i = text.indexOf(name);
    if (i < 0 || found.some((f) => i >= f.at && i < f.at + f.len)) continue;
    const before = o.text.slice(Math.max(0, i - 6), i);
    found.push({ path, qty: qtyIn(before), at: i, len: name.length });
  }
  return found.map(({ path, qty }) => ({ path, qty }));
}

// Index of item names (lower-case, length >= 4), longest first.
export function itemNameIndex(items) {
  return items
    .filter((i) => i.title && i.title.length >= 4)
    .map((i) => [i.title.toLowerCase(), pathOf(new URL(i.url).pathname)])
    .sort((a, b) => b[0].length - a[0].length);
}

// group: 'story' (unfinished story quests), 'repeat' (standalone/repeatable)
// Returns Map(itemPath -> { need, quests: [{ id, title, qty, group }] })
export function itemsToKeep({ quests, items, done = [], objDone = [], pinned = [] }) {
  const d = new Set(done);
  const od = new Set(objDone);
  const pin = new Set(pinned);
  const names = itemNameIndex(items);
  const out = new Map();
  for (const q of quests) {
    if (d.has(q.id)) continue;
    const group = q.type === 'Standalone' ? 'repeat' : 'story';
    for (const o of q.objectives ?? []) {
      if (o.key && od.has(o.key)) continue;
      for (const { path, qty } of objectiveNeeds(o, names)) {
        if (!path) continue;
        const e = out.get(path) ?? { need: 0, quests: [] };
        e.need += qty;
        const prev = e.quests.find((x) => x.id === q.id);
        if (prev) prev.qty += qty;
        else e.quests.push({ id: q.id, title: q.title, qty, group, pinned: pin.has(q.id) });
        out.set(path, e);
      }
    }
  }
  return out;
}

// What the in-game marker on an item's cell says: { path: { kind, left } }.
// kind: 'pinned' (a pinned quest needs it), 'story', 'repeat' (only repeatable quests), or
// 'done' (you already have enough); left = need minus have, never below 0.
// have(path) -> your counted stock for the current character.
export function badgeMap(keep, have = () => 0) {
  const out = {};
  for (const [path, e] of keep) {
    const left = Math.max(0, e.need - (have(path) || 0));
    const kind = left === 0 ? 'done' : e.quests.some((q) => q.pinned) ? 'pinned' : e.quests.some((q) => q.group === 'story') ? 'story' : 'repeat';
    out[path] = { kind, left };
  }
  return out;
}

// Narrow to one tab: 'all' | 'pinned' | 'story' | 'repeat'; need is re-summed for that tab.
export function keepTab(keep, tab) {
  const res = [];
  for (const [path, e] of keep) {
    const qs = e.quests.filter((q) => tab === 'all' || (tab === 'pinned' ? q.pinned : q.group === tab));
    if (qs.length) res.push({ path, need: qs.reduce((s, q) => s + q.qty, 0), quests: qs });
  }
  return res;
}
