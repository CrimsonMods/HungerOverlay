// Turns OCR lines from the Journal's quest list into quest ids.
//
// The list shows each quest as two lines: the giver in small capitals ("MR SWEET"),
// then the title ("Sweet Lubrication"). OCR only has to get close: every line is
// compared with the known quest titles and givers, so "REMS AULD" still finds Reynauld
// and "Active Qyests" still reads as the Active Quests heading.

// Lowercase letters only, with OCR's usual look-alike mix-ups folded together
// (0/o, 1/l, 5/s, rn/m), applied to both sides of every comparison.
const norm = (s) => (s ?? '').toLowerCase().normalize('NFKD')
  .replace(/0/g, 'o').replace(/[1|!]/g, 'l').replace(/5/g, 's')
  .replace(/[^a-z]/g, '').replace(/rn/g, 'm');

function distance(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// 0..1, 1 = same letters. Case, spaces and punctuation are ignored.
export function similarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  return 1 - distance(x, y) / Math.max(x.length, y.length);
}

const TITLE_MIN = 0.8; // a line is this quest's title
// For a quest the game says you have seen (its Journal entry opened, or pinned; src/gameSaves.js):
// it is far more likely to be on the list, so a rougher read still counts, and it wins ties.
const KNOWN_TITLE_MIN = 0.7;
const KNOWN_BONUS = 0.1;
const GIVER_MIN = 0.6; // the line above names this quest's giver (small caps read worse)
const HEADING_MIN = 0.7;
const HEADINGS = { active: 'Active Quests', done: 'Completed Quests' };

// Which list is on screen: 'active', 'done' or null when neither heading is there
// (the Journal isn't open, or another tab is).
export function journalHeading(lines) {
  let best = null, score = HEADING_MIN;
  for (const l of lines) {
    for (const [kind, text] of Object.entries(HEADINGS)) {
      const s = similarity(l.text, text);
      if (s >= score) (best = kind), (score = s);
    }
  }
  return best;
}

// lines: OCR lines top to bottom. quests: [{ id, title, giver, giverName }].
// known: optional Set of quest ids the game says the player has seen.
// Returns { quests: [{ id, title, score }], unmatched: [text] } in list order.
export function matchJournal(lines, quests, { known = null } = {}) {
  const found = [], unmatched = [];
  const seen = new Set();
  lines.forEach((line, i) => {
    let best = null, bestScore = 0;
    for (const q of quests) {
      const isKnown = Boolean(known?.has(q.id));
      const min = isKnown ? KNOWN_TITLE_MIN : TITLE_MIN;
      let s = similarity(line.text, q.title);
      // A title that is a prefix of the line (OCR read a trailing pin icon as letters).
      if (s < min && norm(line.text).startsWith(norm(q.title)) && norm(q.title).length >= 6) s = min;
      if (s < min) continue;
      if (isKnown) s += KNOWN_BONUS;
      // Prefer the quest whose giver is named on the line above.
      const above = lines[i - 1]?.text;
      if (above && similarity(above, q.giverName ?? q.giver) >= GIVER_MIN) s += 0.5;
      if (s > bestScore) (best = q), (bestScore = s);
    }
    if (best) {
      if (!seen.has(best.id)) found.push({ id: best.id, title: best.title, score: Math.min(1, bestScore) });
      seen.add(best.id);
    } else if (!journalHeading([line]) && !isGiverLine(line.text, quests)) {
      unmatched.push(line.text);
    }
  });
  return { quests: found, unmatched };
}

function isGiverLine(text, quests) {
  return quests.some((q) => similarity(text, q.giverName ?? q.giver) >= GIVER_MIN);
}

// Quests that must be done for these to be active: everything earlier in their chains.
export function prerequisites(ids, quests) {
  const byId = new Map(quests.map((q) => [q.id, q]));
  const out = new Set();
  for (const id of ids) {
    let q = byId.get(id);
    while (q?.after && !out.has(q.after)) {
      out.add(q.after);
      q = byId.get(q.after);
    }
  }
  for (const id of ids) out.delete(id);
  return [...out];
}
