// Progress kept by the overlay itself (data/journal-progress.json), per character:
//   active   quests last seen in the in-game Journal's Active Quests list
//   done     quests seen in the Completed list, or that come before an active one
//   marked   quests you marked done by hand
//   unmarked quests you marked not done by hand (wins over everything else)
// It is laid over the progress imported from the site (src/progress.js), so the rest of
// the overlay sees one { done, tracked, objDone } per character either way. Quests pinned in
// the game itself (src/gameSaves.js) join `tracked` too.
import { prerequisites } from './match.js';

export const LOCAL_CHARACTER = 'me'; // used when nothing was imported from the site

export function emptyLocal() {
  return { characters: {} };
}

const charOf = (local, name) => (local.characters[name] ??= { active: [], done: [], marked: [], unmarked: [], syncedAt: null });

// Applies one Journal reading. kind: 'active' | 'done'. Returns what changed.
export function applySync(local, name, kind, ids, quests, at = new Date().toISOString()) {
  const c = charOf(local, name);
  const before = new Set(c.done);
  if (kind === 'active') {
    c.active = [...ids];
    c.done = [...new Set([...c.done.filter((id) => !ids.includes(id)), ...prerequisites(ids, quests)])];
  } else {
    c.done = [...new Set([...c.done, ...ids, ...prerequisites(ids, quests)])];
    c.active = c.active.filter((id) => !ids.includes(id));
  }
  // A Journal reading is newer than a hand mark that disagrees with it.
  const seenDone = new Set(c.done);
  c.unmarked = c.unmarked.filter((id) => !seenDone.has(id));
  if (kind === 'active') c.marked = c.marked.filter((id) => !ids.includes(id));
  c.syncedAt = at;
  return { added: c.done.filter((id) => !before.has(id)), active: c.active.length };
}

// Hand marking from the overlay. done: true / false.
export function setMarked(local, name, id, done) {
  const c = charOf(local, name);
  const drop = (list) => list.filter((x) => x !== id);
  c.marked = drop(c.marked);
  c.unmarked = drop(c.unmarked);
  if (done) {
    c.marked.push(id);
    c.active = drop(c.active);
  } else {
    c.unmarked.push(id);
  }
}

// decoded: decodeProgress() output or null. game: gameProgress() output ({ [hero]: { pinned, seen } })
// or null. Returns the same shape with local data laid over.
export function mergeProgress(decoded, local, game = null) {
  const characters = {};
  for (const [name, c] of Object.entries(decoded?.characters ?? {})) characters[name] = { ...c, done: [...c.done], tracked: [...c.tracked], objDone: [...c.objDone] };
  let syncedAt = null;
  for (const [name, l] of Object.entries(local?.characters ?? {})) {
    const c = (characters[name] ??= { done: [], tracked: [], objDone: [] });
    const off = new Set(l.unmarked);
    c.done = [...new Set([...c.done, ...l.done, ...l.marked])].filter((id) => !off.has(id));
    c.tracked = [...new Set([...c.tracked, ...l.active])];
    c.active = [...l.active];
    c.marked = [...l.marked];
    c.unmarked = [...l.unmarked];
    if (l.syncedAt && (!syncedAt || l.syncedAt > syncedAt)) syncedAt = l.syncedAt;
  }
  // Pinned in the game: tracked, unless done.
  for (const [name, g] of Object.entries(game ?? {})) {
    if (!g.pinned?.length && !g.seen?.length) continue;
    const c = (characters[name] ??= { done: [], tracked: [], objDone: [] });
    const done = new Set(c.done);
    c.gamePinned = g.pinned.filter((id) => !done.has(id));
    c.tracked = [...new Set([...c.tracked, ...c.gamePinned])];
  }
  // Nothing imported or synced yet: one empty character, so quests can be marked by hand.
  if (!Object.keys(characters).length) characters[LOCAL_CHARACTER] = { done: [], tracked: [], objDone: [], active: [], marked: [], unmarked: [] };
  const importedAt = [decoded?.importedAt, syncedAt].filter(Boolean).sort().pop() ?? null;
  return { importedAt, account: decoded?.account ?? false, characters, syncedAt };
}
