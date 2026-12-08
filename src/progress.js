// Decodes the site's local-storage progress (data/progress.json) into
// per-character sets. Keys look like:
//   hc_progress:<owner>:<character>:hunger_quest_done      {"quest-id":1,…}
//   hc_progress:<owner>:<character>:hunger_quest_tracked   {"quest-id":1,…}
//   hc_progress:<owner>:<character>:hunger_obj_done        {"quest-id|Obj.Id":1,…}
// "*_base" keys are the last server snapshot; the plain keys are current.
// <owner> is "guest" or the account id; account data wins over guest data.

const KEY = /^hc_progress:([^:]+):([^:]+):hunger_(quest_done|quest_tracked|obj_done)$/;
const FIELD = { quest_done: 'done', quest_tracked: 'tracked', obj_done: 'objDone' };

function parseSet(raw) {
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.map(String);
    if (v && typeof v === 'object') return Object.keys(v).filter((k) => v[k]);
  } catch {}
  return [];
}

export function decodeProgress(progress) {
  if (!progress?.keys) return null;
  const byOwner = {};
  for (const [k, raw] of Object.entries(progress.keys)) {
    const m = k.match(KEY);
    if (!m) continue;
    const [, owner, character, kind] = m;
    const c = ((byOwner[owner] ??= {})[character] ??= { done: [], tracked: [], objDone: [] });
    c[FIELD[kind]] = parseSet(raw);
  }
  // Merge owners, account before guest, so an account's data is used when both exist.
  const owners = Object.keys(byOwner).sort((a, b) => (a === 'guest') - (b === 'guest'));
  const characters = {};
  for (const o of owners) for (const [name, c] of Object.entries(byOwner[o])) characters[name] ??= c;
  return { importedAt: progress.importedAt, account: owners.some((o) => o !== 'guest'), characters };
}

// Quests you can pick up now: not done, and either no prerequisite or the
// prerequisite is done.
export function availableQuests(quests, done) {
  const d = new Set(done);
  return quests.filter((q) => !d.has(q.id) && (!q.after || d.has(q.after)));
}
