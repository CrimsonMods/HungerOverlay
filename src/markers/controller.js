// Main-process side of the in-game markers.
//
// - Finds the game's window among capturable windows by its title (no hooks, no process
//   access: the same list a screen-share picker shows).
// - Runs a hidden capture window (capture.js) that recognises cells in that window's frames.
// - Draws badges in the shared transparent, click-through, never-focused layer over the
//   game's display (layer.js), only while a menu with recognised items is open.
// - While the game isn't the window in front (focus watcher in src/journal/keys.js), scans
//   about once a second and hides the layer; both come back as soon as it is in front again.
// - Keeps crops of cells it couldn't name (data/icons/inbox) and lets you name them in the
//   overlay's Teach tab; named icons join the index straight away.
// Turning markers off closes the capture window and the layer, which stops all capture.
import { BrowserWindow, desktopCapturer, ipcMain, screen } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureIndex, addLearned, removeLearned } from '../vision/buildIndex.js';
import { createLearnStore, learnedItemPath } from '../vision/learn.js';

export const DEFAULT_MARKERS = {
  enabled: false,
  windowTitle: 'HUNGER', // the game window's title starts with this (case ignored)
  kinds: { pinned: true, story: true, repeat: true, done: false },
  collect: true, // keep crops of unrecognised icons to name later in the Teach tab
};

// Listing windows costs ~0.1 s of CPU, so it runs only while the game isn't found: once it is,
// the capture window says when its stream ends (game closed) and the search starts again.
const FIND_EVERY_MS = 10000;
const RETRY_MS = 3000;
// When capture fails to start (Windows can't give a graphics device: GPU memory used up, or
// a driver reset), retrying every 3 s only adds load. Wait longer after each failure.
const FAIL_MAX_MS = 60000;
// A stream that was delivering frames and stopped (game minimised, or not drawing) is kept
// open: opening a new one would make a new capture session and graphics device each time,
// and the old way (end it, start another 3 s later) did that every 13 s while minimised.
// Instead, check this often that the game window still exists (a cheap window list).
const STALL_CHECK_MS = 30000;

// notify(state): marker on/off + status line for the overlay. teachChanged(): the inbox or
// the learned icons changed. layer: the shared drawing window (layer.js). input: the
// shared key/focus watcher (src/journal/keys.js), or null where there is none.
export function createMarkers({ root, dataDir, getSettings, saveSettings, notify, teachChanged = () => {}, layer, input = null }) {
  const dir = path.join(root, 'src', 'markers');
  let capture = null; // hidden capture window
  let sourceId = null;
  let stallTimer = null; // set while the stream is open but has stopped delivering frames
  let focused = true; // the game is the window in front (assumed until the watcher says otherwise)
  let findTimer = null;
  let badges = {};
  let frame = null; // last result from the capture window
  let message = 'Off';
  let failures = 0; // capture starts in a row that delivered no frame
  let live = false; // the capture stream is delivering frames
  const watching = (name) => `Watching "${name}". Badges show while an inventory, stash or loot screen is open.`;
  let gameName = '';
  const grabs = new Map(); // id -> resolve, for grabFrame()
  let grabId = 0;
  const endGrabs = () => {
    for (const done of grabs.values()) done(null);
    grabs.clear();
  };
  const learn = createLearnStore(dataDir);

  const cfg = () => ({ ...DEFAULT_MARKERS, ...getSettings().markers, kinds: { ...DEFAULT_MARKERS.kinds, ...getSettings().markers?.kinds } });
  const perf = Boolean(process.env.HO_PERF); // log status and scan stats to the console
  const status = (m) => {
    if (perf && m !== message) console.log('[markers]', m);
    message = m;
    notify({ enabled: cfg().enabled, message });
  };

  // Windows of this app are never the game, even if their title matches.
  async function findGame() {
    const own = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()));
    const title = cfg().windowTitle.toLowerCase();
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } });
    return sources.find((s) => !own.has(s.id) && s.name.trim().toLowerCase().startsWith(title) && !/overlay/i.test(s.name)) ?? null;
  }

  async function poll() {
    findTimer = null;
    if (!capture) return;
    try {
      const game = await findGame();
      if (game && game.id !== sourceId) {
        endStall();
        sourceId = game.id;
        gameName = game.name;
        live = false;
        capture.webContents.send('markers:source', sourceId);
        if (!failures) status(watching(game.name));
      } else if (!game && sourceId) {
        endStall();
        sourceId = null;
        live = false;
        endGrabs();
        capture.webContents.send('markers:source', null);
        draw(null);
      }
      if (!game) status(`Looking for the game window (title starting "${cfg().windowTitle}")…`);
    } catch (e) {
      status(`Can't list windows: ${e.message}`);
    }
    if (!sourceId) findTimer = setTimeout(poll, FIND_EVERY_MS);
  }

  function start() {
    if (capture) return;
    capture = new BrowserWindow({
      show: false,
      width: 320,
      height: 200,
      skipTaskbar: true,
      webPreferences: { preload: path.join(dir, 'preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
    });
    capture.loadFile(path.join(dir, 'capture.html'));
    capture.webContents.once('did-finish-load', () => {
      capture?.webContents.send('markers:collect', cfg().collect);
      capture?.webContents.send('markers:focus', focused);
      poll();
    });
    capture.on('closed', () => {
      capture = null;
      sourceId = null;
      live = false;
      endStall();
      endGrabs();
    });
    input?.setFocus(onFocus);
    status('Starting…');
  }

  // The game came to the front or went behind another window. Our own windows taking focus
  // (the overlay's Settings, say) don't count: the watcher leaves the state as it was.
  function onFocus(inFront) {
    if (inFront === focused) return;
    focused = inFront;
    if (perf) console.log('[markers]', focused ? 'game in front: full scanning' : 'game behind another window: ~1 scan/s, layer hidden');
    capture?.webContents.send('markers:focus', focused);
    layer.suppress(!focused);
  }

  // Stream open but no frames. Checks now and then that the game window still exists; when
  // it doesn't (or has a new id), the stream is ended and the search starts again.
  function startStall() {
    if (stallTimer) return;
    live = false; // grabFrame() answers null at once instead of waiting for a frame
    endGrabs();
    draw(null);
    layer.hide('quests'); // capture.js scans afresh when frames come back, and sends again
    status('Game minimised or not drawing; waiting.');
    const check = async () => {
      stallTimer = setTimeout(check, STALL_CHECK_MS);
      let game;
      try {
        game = await findGame();
      } catch {
        return; // can't tell; keep waiting
      }
      if (!stallTimer || !capture) return;
      if (game?.id === sourceId) return;
      endStall();
      sourceId = null;
      capture.webContents.send('markers:source', null);
      clearTimeout(findTimer);
      poll();
    };
    stallTimer = setTimeout(check, STALL_CHECK_MS);
  }

  function endStall() {
    clearTimeout(stallTimer);
    stallTimer = null;
  }

  function stop() {
    clearTimeout(findTimer);
    findTimer = null;
    endStall();
    input?.setFocus(null);
    focused = true;
    layer.suppress(false);
    capture?.destroy();
    capture = null;
    sourceId = null;
    failures = 0;
    live = false;
    endGrabs();
    layer.close();
    frame = null;
    status('Off');
  }

  // The display the game covers: the one whose pixel size equals the captured frame.
  function displayFor(w, h) {
    const all = screen.getAllDisplays();
    return all.find((d) => Math.round(d.size.width * d.scaleFactor) === w && Math.round(d.size.height * d.scaleFactor) === h) ?? screen.getPrimaryDisplay();
  }

  function draw(f) {
    frame = f;
    if (!f?.open || !f.cells?.length) return layer.hide('badges');
    layer.show('badges', displayFor(f.width, f.height).bounds, { frame: f, badges, kinds: cfg().kinds });
  }

  function apply() {
    if (cfg().enabled) start();
    else stop();
  }

  // Built on first use and rebuilt when the game data or images change (about a second).
  let indexJob = null;
  ipcMain.handle('markers:index', async () => {
    try {
      indexJob ??= ensureIndex(dataDir).finally(() => (indexJob = null));
      const json = await indexJob;
      if (!json) status('No data yet: data/db.json or data/images/ is missing.');
      return json;
    } catch (e) {
      status(`Couldn't build the icon index: ${e.message}`);
      return null;
    }
  });
  // First frame of a stream: capture is working (again).
  // Also sent when frames start again after a stall (game restored).
  ipcMain.on('markers:live', (e) => {
    if (e.sender !== capture?.webContents) return;
    live = true;
    if (stallTimer) {
      endStall();
      if (!failures) status(watching(gameName));
    }
    if (!failures) return;
    failures = 0;
    status('Capture recovered. Badges show while an inventory, stash or loot screen is open.');
  });
  // The stream delivered frames, then none for a while: keep it open and wait (startStall).
  ipcMain.on('markers:stalled', (e) => {
    if (e.sender !== capture?.webContents || !sourceId) return;
    startStall();
  });
  ipcMain.on('markers:frame', (e, id, f) => {
    if (e.sender !== capture?.webContents || !grabs.has(id)) return;
    const done = grabs.get(id);
    grabs.delete(id);
    const ok = f && f.data && f.width > 0 && f.height > 0 && f.data.byteLength === f.width * f.height * 4;
    done(ok ? { width: f.width, height: f.height, data: Buffer.from(f.data.buffer ?? f.data, f.data.byteOffset ?? 0, f.data.byteLength) } : null);
  });
  ipcMain.on('markers:result', (e, res) => {
    if (e.sender !== capture?.webContents) return;
    draw(res);
  });
  // The capture stream ended (game closed or capture failed): look for the game again.
  ipcMain.on('markers:ended', (e, info) => {
    if (e.sender !== capture?.webContents) return;
    endStall();
    sourceId = null;
    live = false;
    endGrabs();
    draw(null);
    clearTimeout(findTimer);
    failures = info?.frames ? 0 : failures + 1;
    const wait = failures ? Math.min(RETRY_MS * 2 ** (failures - 1), FAIL_MAX_MS) : RETRY_MS;
    if (failures) {
      const why = failures > 1 ? ' Windows may be out of graphics memory; closing other GPU-heavy apps can help.' : '';
      status(`Couldn't start capturing the game window (try ${failures}). Retrying in ${Math.round(wait / 1000)} s.${why}`);
    }
    findTimer = setTimeout(poll, wait);
  });
  ipcMain.on('markers:stats', (e, s) => {
    if (perf && e.sender === capture?.webContents) console.log('[markers] 10 s:', JSON.stringify(s));
  });
  ipcMain.on('markers:capture-error', (e, msg) => {
    if (e.sender !== capture?.webContents) return;
    status(`Capture problem: ${msg}`);
  });
  ipcMain.on('markers:badges', (_e, b) => {
    badges = b && typeof b === 'object' ? b : {};
    if (frame) draw(frame);
  });
  ipcMain.on('markers:unknown', async (e, png) => {
    if (e.sender !== capture?.webContents || !cfg().collect) return;
    try {
      if (await learn.addUnknown(Buffer.from(png))) teachChanged();
    } catch {}
  });

  // Teach tab (overlay).
  const reloadIndex = () => capture?.webContents.send('markers:reload-index');
  ipcMain.handle('teach:list', async () => ({
    inbox: await learn.inbox(),
    learned: (await learn.learned()).map((file) => ({ file, path: learnedItemPath(file) })),
  }));
  ipcMain.handle('teach:label', async (_e, { file, path: itemPath } = {}) => {
    if (typeof itemPath !== 'string' || !/^\/items\/[a-z0-9-]+$/.test(itemPath)) throw new Error('bad item');
    const learned = await learn.label(file, itemPath);
    await addLearned(dataDir, learned);
    reloadIndex();
    teachChanged();
  });
  ipcMain.handle('teach:ignore', async (_e, file) => {
    await learn.ignore(file);
    teachChanged();
  });
  ipcMain.handle('teach:unlearn', async (_e, file) => {
    await learn.unlearn(file);
    await removeLearned(dataDir, file);
    reloadIndex();
    teachChanged();
  });
  // Crop images for the Teach tab, by folder and file name only.
  ipcMain.handle('teach:image', async (_e, { folder, file } = {}) => {
    if (!['inbox', 'learned'].includes(folder) || !/^[a-z0-9-]+\.png$/.test(file ?? '')) return null;
    const buf = await fs.readFile(path.join(learn.dirs[folder], file)).catch(() => null);
    return buf ? `data:image/png;base64,${buf.toString('base64')}` : null;
  });

  ipcMain.handle('markers:get', () => ({ enabled: cfg().enabled, kinds: cfg().kinds, collect: cfg().collect, message }));
  ipcMain.on('markers:set', (_e, m) => {
    const cur = cfg();
    getSettings().markers = {
      ...cur,
      enabled: typeof m?.enabled === 'boolean' ? m.enabled : cur.enabled,
      kinds: { ...cur.kinds, ...Object.fromEntries(Object.entries(m?.kinds ?? {}).filter(([k, v]) => k in cur.kinds && typeof v === 'boolean')) },
      collect: typeof m?.collect === 'boolean' ? m.collect : cur.collect,
    };
    saveSettings();
    capture?.webContents.send('markers:collect', getSettings().markers.collect);
    apply();
    if (frame) draw(frame);
  });

  // One whole RGBA frame of the game window from the running capture stream, or null when
  // markers aren't capturing (off, game not found, capture failing). Used by Journal sync so
  // it doesn't take a second capture of its own.
  function grabFrame(timeoutMs = 1500) {
    if (!capture || !live) return Promise.resolve(null);
    const id = ++grabId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        grabs.delete(id);
        resolve(null);
      }, timeoutMs);
      grabs.set(id, (f) => {
        clearTimeout(timer);
        resolve(f);
      });
      capture.webContents.send('markers:grab', id);
    });
  }

  return {
    apply,
    grabFrame,
    toggle() {
      getSettings().markers = { ...cfg(), enabled: !cfg().enabled };
      saveSettings();
      apply();
    },
    stop,
  };
}
