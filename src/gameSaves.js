// What the game itself keeps on disk, read without touching the game: HUNGER writes no log,
// but it saves a few small Unreal SaveGame files and its settings ini under
// %LOCALAPPDATA%\Hunger\Saved while you play:
//
//   SaveGames\TrackedQuests.sav   quests pinned in the game, per hero (rewritten on pin/unpin)
//   SaveGames\VisitedItems.sav    quests whose Journal entry was opened, per hero ("new" badge gone)
//   Config\Windows\GameUserSettings.ini   resolution, window mode, language (written on exit/apply)
//
// The files are only read, never written. Quest tags ("Quest.Eloise.Q02") are the keys of
// data/maps/raw/expedition/quests.en.json, so tagsToSlugs() turns them into overlay quest ids.
// Heroes come as "Character.Hero.Eva" and are keyed "eva", like the site's characters.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_SAVED_DIR = path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Hunger', 'Saved');

const TAG = /Character\.Hero\.([A-Za-z0-9_]+)|(Quest\.[A-Za-z0-9_]+\.[A-Za-z0-9_]+)/g;

// The tags in a GVAS file, quest tags grouped under the hero tag before them, in file order.
// from: a property name to start at (e.g. 'VisitedQuests'); returns {} when it isn't there.
export function heroQuestTags(buf, from = null) {
  let text = Buffer.isBuffer(buf) ? buf.toString('latin1') : String(buf);
  if (!text.startsWith('GVAS')) return null; // not a save, or caught mid-write
  if (from) {
    const at = text.indexOf(from);
    if (at < 0) return {};
    text = text.slice(at + from.length);
  }
  const out = {};
  let hero = null;
  for (const m of text.matchAll(TAG)) {
    if (m[1]) out[(hero = m[1].toLowerCase())] ??= [];
    else if (hero && !out[hero].includes(m[2])) out[hero].push(m[2]);
  }
  return out;
}

export const parseTrackedQuests = (buf) => heroQuestTags(buf, 'UserPinnedQuests');
export const parseVisitedQuests = (buf) => heroQuestTags(buf, 'VisitedQuests');

// GameUserSettings.ini -> the few values the overlay cares about. FullscreenMode:
// 0 fullscreen, 1 windowed fullscreen (borderless), 2 windowed.
export function parseUserSettings(text) {
  if (typeof text !== 'string' || !text) return null;
  const get = (k) => text.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim();
  const num = (k) => {
    const v = Number(get(k));
    return Number.isFinite(v) ? v : null;
  };
  return {
    width: num('ResolutionSizeX'),
    height: num('ResolutionSizeY'),
    fullscreenMode: num('FullscreenMode'),
    culture: get('Culture') ?? null,
    resolutionQuality: num('sg.ResolutionQuality'),
    ultrawide: get('bUltrawideMode') === 'True',
  };
}

const MODES = ['fullscreen', 'borderless', 'windowed'];

// Things in the game's settings that stop the overlay working well, as short sentences.
export function settingsWarnings(s) {
  if (!s) return [];
  const out = [];
  if (s.fullscreenMode === 0) out.push('The game is in exclusive fullscreen: switch Display Mode to windowed fullscreen (borderless) so the overlay can show on top.');
  if (s.culture && !/^en/i.test(s.culture)) out.push(`The game language is "${s.culture}": Journal sync reads English quest titles only.`);
  return out;
}
export const modeName = (m) => MODES[m] ?? null;

// tags -> quest slugs, through quests.en.json's { quests: { "<tag>": { slug } } }. Unknown tags are dropped.
export function tagsToSlugs(tags, questsJson) {
  const q = questsJson?.quests ?? {};
  return (tags ?? []).map((t) => q[t]?.slug).filter(Boolean);
}

// Per hero: { pinned: [slug], seen: [slug] }.
export function gameProgress({ tracked, visited }, questsJson) {
  const out = {};
  for (const [hero, tags] of Object.entries(tracked ?? {})) (out[hero] ??= { pinned: [], seen: [] }).pinned = tagsToSlugs(tags, questsJson);
  for (const [hero, tags] of Object.entries(visited ?? {})) (out[hero] ??= { pinned: [], seen: [] }).seen = tagsToSlugs(tags, questsJson);
  return out;
}

// Watches the SaveGames folder and keeps the latest readings.
// onChange(state) after a save file changed and was read. state: { tracked, visited, settings, readAt }.
export function createGameSaves({ dir = DEFAULT_SAVED_DIR, onChange = () => {}, debounceMs = 400 } = {}) {
  const saves = path.join(dir, 'SaveGames');
  const ini = path.join(dir, 'Config', 'Windows', 'GameUserSettings.ini');
  const state = { tracked: {}, visited: {}, settings: null, readAt: null };
  const FILES = { 'TrackedQuests.sav': ['tracked', parseTrackedQuests], 'VisitedItems.sav': ['visited', parseVisitedQuests] };
  let watcher = null;
  let timer = null;
  const changed = new Set();

  // A file caught mid-write fails to parse: try again a moment later.
  async function readSave(name, tries = 3) {
    const [field, parse] = FILES[name];
    for (let i = 0; i < tries; i++) {
      const buf = await fsp.readFile(path.join(saves, name)).catch(() => null);
      const v = buf && parse(buf);
      if (v) {
        state[field] = v;
        return true;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  }

  async function readAll() {
    await Promise.all(Object.keys(FILES).map((f) => readSave(f, 1)));
    state.settings = parseUserSettings(await fsp.readFile(ini, 'utf8').catch(() => null));
    state.readAt = new Date().toISOString();
    return state;
  }

  async function flush() {
    const names = [...changed];
    changed.clear();
    let any = false;
    for (const n of names) any = (await readSave(n)) || any;
    if (any) {
      state.readAt = new Date().toISOString();
      onChange(state);
    }
  }

  function start() {
    if (watcher) return;
    try {
      watcher = fs.watch(saves, (_ev, name) => {
        if (!name || !FILES[name]) return;
        changed.add(name);
        clearTimeout(timer);
        timer = setTimeout(flush, debounceMs);
      });
      watcher.on('error', () => stop());
    } catch {
      watcher = null; // game never run on this PC: nothing to watch
    }
  }

  function stop() {
    clearTimeout(timer);
    try {
      watcher?.close();
    } catch {}
    watcher = null;
  }

  return { readAll, start, stop, state: () => state, watching: () => Boolean(watcher) };
}
