// Main-process side of Journal sync: reads the in-game Journal's quest list off the
// screen and keeps the result in data/journal-progress.json (see ./progress.js).
//
// Two triggers:
// - the Journal key (J by default) pressed while the game is in front: wait for the
//   Journal to draw, check it is really open, read it once. Quiet when it isn't open
//   (J also closes it, or was typed into chat).
// - the Sync button in the My progress tab: same, but says why when it can't read.
//
// The frame comes from the same window-capture list a screen-share picker uses; the game
// process is never touched.
import { desktopCapturer, BrowserWindow, ipcMain, screen } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { menuOpen } from '../vision/screen.js';
import { listImage } from './region.js';
import { ocr } from './ocr.js';
import { journalHeading, matchJournal } from './match.js';
import { applySync, setMarked, mergeProgress, emptyLocal, LOCAL_CHARACTER } from './progress.js';

export const DEFAULT_JOURNAL = { key: 'J', onKey: true };
// After the key: when to look. The Journal takes a moment to open and draw its list.
const KEY_TRIES_MS = [450, 400, 600];

// sharedFrame(): a frame from the markers' capture stream, or null when it isn't running.
// input: the shared key/focus watcher (keys.js createInputWatch), or null where there is none.
// game(): what the game's own save files say (gameSaves.js gameProgress(): { [hero]: { pinned, seen } }), or null.
export function createJournal({ dataDir, getSettings, saveSettings, progressChanged, notify, sharedFrame = async () => null, input = null, game = () => null }) {
  const file = path.join(dataDir, 'journal-progress.json');
  const cfg = () => ({ ...DEFAULT_JOURNAL, ...getSettings().journal });
  const gameTitle = () => getSettings().markers?.windowTitle ?? 'HUNGER';
  let local = null;
  let quests = null;
  let busy = false;
  let last = { message: '', at: null };

  const load = async () => (local ??= await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => emptyLocal()));
  // One write at a time: overlapping writes to one file can leave the tail of a longer one behind.
  let saving = Promise.resolve();
  const save = () => (saving = saving.catch(() => {}).then(() => fs.writeFile(file, JSON.stringify(local, null, 2))));
  const status = (message, extra = {}) => {
    last = { message, at: new Date().toISOString(), ...extra };
    notify(last);
  };
  async function questList() {
    if (quests) return quests;
    const db = await fs.readFile(path.join(dataDir, 'db.json'), 'utf8').then(JSON.parse).catch(() => null);
    quests = db?.sections?.quests ?? [];
    return quests;
  }
  const character = () => getSettings().character || LOCAL_CHARACTER;

  // From the markers' running capture when there is one (same frames, nothing extra on the
  // GPU). Otherwise a one-off snapshot: Windows makes one of every open window at display
  // size to hand back the game's, a short spike of graphics memory.
  async function grabFrame() {
    const shared = await sharedFrame();
    if (shared) return shared;
    const own = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()));
    const title = gameTitle().toLowerCase();
    // Ask for thumbnails as large as the biggest display, so the game's frame comes back at
    // (about) its own size.
    const big = screen.getAllDisplays().reduce((m, d) => {
      const w = Math.round(d.size.width * d.scaleFactor), h = Math.round(d.size.height * d.scaleFactor);
      return w * h > m.width * m.height ? { width: w, height: h } : m;
    }, { width: 0, height: 0 });
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: big });
    const game = sources.find((s) => !own.has(s.id) && s.name.trim().toLowerCase().startsWith(title) && !/overlay/i.test(s.name));
    if (!game || game.thumbnail.isEmpty()) return null;
    const { width, height } = game.thumbnail.getSize();
    const data = game.thumbnail.toBitmap(); // BGRA
    for (let i = 0; i < data.length; i += 4) {
      const b = data[i];
      data[i] = data[i + 2];
      data[i + 2] = b;
    }
    return { data, width, height };
  }

  // Returns { ok, message }.
  async function readOnce() {
    const frame = await grabFrame();
    if (!frame) return { ok: false, message: `Couldn't find the game window (title starting "${gameTitle()}").` };
    // Cheap check first: every full-screen menu, the Journal included, has the BACK button.
    if (!menuOpen(frame).open) return { ok: false, message: 'The Journal isn\'t open in the game.' };
    const lines = await ocr(await listImage(frame));
    const kind = journalHeading(lines);
    if (!kind) return { ok: false, message: 'The Journal isn\'t open in the game (no quest list found).' };
    const all = await questList();
    if (!all.length) return { ok: false, message: 'No quest data yet: data/db.json is missing.' };
    const g = game()?.[character()];
    const known = g ? new Set([...g.seen, ...g.pinned]) : null;
    const { quests: found, unmatched } = matchJournal(lines, all, { known });
    if (!found.length) return { ok: false, message: `Read the Journal but recognised no quests${unmatched.length ? ` (read: ${unmatched.slice(0, 3).join(', ')})` : ''}.` };
    await load();
    const name = character();
    const change = applySync(local, name, kind, found.map((q) => q.id), all);
    await save();
    progressChanged();
    const list = kind === 'active' ? 'active' : 'completed';
    const parts = [`${found.length} ${list} quest${found.length === 1 ? '' : 's'}`];
    if (change.added.length) parts.push(`${change.added.length} marked done`);
    if (unmatched.length) parts.push(`couldn't place: ${unmatched.slice(0, 3).join(', ')}`);
    return { ok: true, message: `Synced ${parts.join(' · ')}.`, quests: found.map((q) => q.title), unmatched };
  }

  // from: 'key' | 'button'
  async function sync(from) {
    if (busy) return { ok: false, message: 'Already reading the Journal…' };
    busy = true;
    try {
      if (from === 'key') {
        let res = null;
        for (const wait of KEY_TRIES_MS) {
          await new Promise((r) => setTimeout(r, wait));
          res = await readOnce();
          if (res.ok) break;
        }
        // Quiet unless it read something: J also closes the Journal.
        if (res.ok) status(res.message, { ok: true });
        return res;
      }
      status('Reading the Journal…');
      const res = await readOnce();
      status(res.message, { ok: res.ok });
      return res;
    } catch (e) {
      const res = { ok: false, message: `Journal sync failed: ${e.message}` };
      status(res.message, { ok: false });
      return res;
    } finally {
      busy = false;
    }
  }

  function apply() {
    input?.setKey(cfg().onKey ? { key: cfg().key, onPress: () => sync('key'), onError: (m) => status(`Journal key watcher: ${m}`) } : null);
  }

  ipcMain.handle('journal:sync', () => sync('button'));
  ipcMain.handle('journal:get', () => ({ ...cfg(), last }));
  ipcMain.on('journal:set', (_e, j) => {
    const cur = cfg();
    getSettings().journal = {
      key: typeof j?.key === 'string' && /^[a-z0-9]$/i.test(j.key) ? j.key.toUpperCase() : cur.key,
      onKey: typeof j?.onKey === 'boolean' ? j.onKey : cur.onKey,
    };
    saveSettings();
    apply();
  });
  // Hand marking: { id, done } for the current character.
  ipcMain.handle('journal:mark', async (_e, { id, done } = {}) => {
    if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) throw new Error('bad quest id');
    await load();
    setMarked(local, character(), id, Boolean(done));
    await save();
    progressChanged();
  });

  return {
    apply,
    stop: () => input?.setKey(null),
    // Lays the local progress over what was imported from the site.
    merge: async (decoded) => mergeProgress(decoded, await load(), game()),
    // The game data changed (new quests): forget the cached list.
    reloadQuests: () => (quests = null),
  };
}
