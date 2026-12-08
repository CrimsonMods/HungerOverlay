// Hidden capture window. Receives the game window's capture id from main, reads frames
// through the same Windows window-capture path OBS and Discord use, and sends back which
// items are in which cells. It never touches the game process.
//
// Frames are read straight from the stream (no <video> element) and only the pixels that
// are needed are copied out of them:
// - no menu open: 3 frames/s, only the BACK-button corner;
// - menu open: 5 frames/s, only the known cells plus that corner. About once a second a
//   sparse grid of brightness samples says whether, and where, the screen changed; cells
//   are then searched for again only around the change (a tooltip, a container opening),
//   or in the whole frame when most of it changed. Unchanged cells come from the
//   recogniser's cache.
// - game not in front (main says so): about one scan a second; the frames in between are
//   closed unread. The stream keeps its rate, because raising a desktop stream's rate again
//   later isn't reliable.
// - no frames for a while on a stream that had them (game minimised or not drawing): the
//   stream stays open and main is told once; see STALLED_MS.
import { decodeIndex } from '../vision/iconIndex.js';
import { createRecogniser } from '../vision/recognise.js';
import { menuOpen, backButtonRegion } from '../vision/screen.js';
import { iconBox } from '../vision/match.js';
import { copyRects, changedArea, SAMPLE_STEP } from './scan.js';
import { createMapScan } from './mapScan.js';
import { scanDue } from './focus.js';

const IDLE_FPS = 3; // a menu opening is seen within a third of a second
const OPEN_FPS = 5; // 5 scans/s; a menu closing is seen within 0.2 s
const CHECK_MS = 150; // the screen-changed check runs on every scan while a menu is open
const CHANGED = 0.002; // share of brightness samples that must change to search for cells again there
const WHOLE = 0.4; // a change covering more of the frame than this searches all of it
const STEADY_SCANS = 3; // an unknown cell must look the same this many scans before it is collected
const STALLED_MS = 10000; // no frame this long: a new stream failed to start, or the game stopped drawing
const YUV = new Set(['I420', 'I420A', 'I422', 'I444', 'NV12']);

const api = window.hoMarkers;
// Quest markers on the in-game map (mapScan.js): looks at idle frames before the menu check.
const mapScan = createMapScan(api, { setRate, idleFps: IDLE_FPS });

let recognise = null;
let stream = null;
let reader = null;
let watchdog = null;
let lastFrame = 0;
let gotFrame = false; // this stream delivered at least one frame (else capture failed to start)
let stalled = false; // main was told this stream stopped delivering frames
let focused = true; // the game is the window in front
let lastScan = 0;
let run = null; // token of the running read loop
let open = false;
let W = 0, H = 0;
let full = null; // RGBA copy of the frame; only the copied rectangles are current
let back = null; // BACK-button corner (even-aligned)
let rects = null; // what to copy each scan while a menu is open; null = search the grid
let baseline = null; // brightness samples when the grid was last searched
let previous = null; // brightness samples at the last check
let lastCheck = 0;
let lastSent = '';
let yBuf = null;
let collect = false; // send crops of unrecognised cells to main (Settings: keep icons to teach)
// Counters for the last 10 s, sent to main (logged with HO_PERF=1).
const stats = { frames: 0, skipped: 0, open: 0, relayouts: 0, regions: 0, checks: 0, checkMs: 0, ms: 0, copyMs: 0, layoutMs: 0, matchMs: 0 };
setInterval(() => {
  if (!stats.frames && !stats.skipped) return;
  const r = recognise?.stats?.() ?? {};
  api.sendStats({ ...stats, ms: Math.round(stats.ms), checkMs: Math.round(stats.checkMs), copyMs: Math.round(stats.copyMs), layoutMs: Math.round(stats.layoutMs), matchMs: Math.round(stats.matchMs), ...r });
  Object.keys(stats).forEach((k) => (stats[k] = 0));
}, 10000);
let grabs = []; // ids of whole-frame requests from main (Journal sync), served with the next frame
const seen = new Map(); // unknown cell key -> scans seen in a row (Infinity once sent)

async function loadIndex() {
  const index = decodeIndex(await api.getIndex());
  if (!index) throw new Error('No item icons yet: data/images/ is missing or empty.');
  recognise = createRecogniser(index);
}

function stop() {
  run = null;
  clearInterval(watchdog);
  watchdog = null;
  reader?.cancel().catch(() => {});
  reader = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  open = false;
  rects = null;
  lastSent = '';
  mapScan.reset();
}

async function start(sourceId) {
  stop();
  if (!sourceId) return;
  const token = (run = {});
  gotFrame = false;
  stalled = false;
  try {
    if (!recognise) await loadIndex();
    const s = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, maxWidth: 7680, maxHeight: 4320, maxFrameRate: IDLE_FPS } },
    });
    if (run !== token) return s.getTracks().forEach((t) => t.stop());
    stream = s;
    reader = new MediaStreamTrackProcessor({ track: s.getVideoTracks()[0] }).readable.getReader();
    lastFrame = performance.now();
    // A stream that never delivered a frame failed to start: end it, and main retries with
    // a growing wait. One that did deliver frames has only paused (minimised window): keep
    // it, since a new one means a new capture session and graphics device. Main checks that
    // the window still exists, and ends it when it doesn't.
    watchdog = setInterval(() => {
      if (run !== token || performance.now() - lastFrame <= STALLED_MS) return;
      if (!gotFrame) {
        stop();
        api.sendEnded({ frames: false });
      } else if (!stalled) {
        stalled = true;
        api.sendStalled();
      }
    }, 2000);
    pump(token, reader);
  } catch (e) {
    api.sendError(e.message ?? e);
    if (run === token) api.sendEnded({ frames: false });
  }
}

async function pump(token, rd) {
  while (run === token) {
    const { value: f, done } = await rd.read().catch(() => ({ done: true }));
    if (done) break;
    lastFrame = performance.now();
    // First frame of this stream (capture works), or the first after a stall (game back).
    if (!gotFrame || stalled) api.sendLive();
    // Main cleared the drawings during the stall, and the screen may have changed meanwhile:
    // start the scans afresh, as on a new stream, so the next results are sent even if
    // they match the last ones from before.
    if (stalled) {
      open = false;
      rects = null;
      lastSent = '';
      mapScan.reset();
      setRate(IDLE_FPS);
    }
    gotFrame = true;
    stalled = false;
    try {
      if (grabs.length) await serveGrabs(f);
      if (run !== token) continue;
      if (!scanDue(lastFrame, lastScan, focused)) stats.skipped++;
      else {
        lastScan = lastFrame;
        await scan(f);
      }
    } catch (e) {
      api.sendError(e.message ?? e);
    } finally {
      f.close();
    }
  }
  if (run === token) {
    stop();
    api.sendEnded({ frames: gotFrame });
  }
}

// One RGBA copy of the whole frame for each waiting request. Only made when asked (a Journal
// read), so the scans keep copying just the pixels they need.
async function serveGrabs(f) {
  const ids = grabs;
  grabs = [];
  const vr = f.visibleRect, w = vr.width & ~1, h = vr.height & ~1;
  const buf = new Uint8Array(w * (h + 1) * 4); // spare row, as in scanFrame
  await f.copyTo(buf, { rect: { x: vr.x, y: vr.y, width: w, height: h }, format: 'RGBA', layout: [{ offset: 0, stride: w * 4 }] });
  const data = buf.subarray(0, w * h * 4);
  for (const id of ids) api.sendFrame(id, { width: w, height: h, data });
}

function setRate(fps) {
  stream?.getVideoTracks()[0]?.applyConstraints({ frameRate: { max: fps } }).catch(() => {});
}

// Copies rectangle r of the frame into the full-size RGBA buffer at the same place.
function copyInto(f, r) {
  const vr = f.visibleRect;
  return f.copyTo(full, {
    rect: { x: vr.x + r.x, y: vr.y + r.y, width: r.w, height: r.h },
    format: 'RGBA',
    layout: [{ offset: (r.y * W + r.x) * 4, stride: W * 4 }],
  });
}

// Sparse brightness samples of the frame, or null when it isn't a YUV frame.
// Same layout as scan.js lumaSamples, but only the sampled rows are copied out of the frame
// (2-row strips, as 4:2:0 frames need), so it is cheap enough to run on every scan.
async function samples(f) {
  if (!YUV.has(f.format)) return null;
  const vr = f.visibleRect, half = SAMPLE_STEP >> 1, w = W & ~1;
  const rows = [];
  for (let r = half; r < H; r += SAMPLE_STEP) rows.push(Math.min(r & ~1, (H & ~1) - 2));
  const opt = (y) => ({ rect: { x: vr.x, y: vr.y + y, width: w, height: 2 } });
  const size = f.allocationSize(opt(0));
  if (yBuf?.length !== size * rows.length) yBuf = new Uint8Array(size * rows.length);
  const layouts = await Promise.all(rows.map((y, k) => f.copyTo(yBuf.subarray(k * size, (k + 1) * size), opt(y))));
  const cols = Math.ceil((W - half) / SAMPLE_STEP);
  const out = new Uint8Array(rows.length * cols);
  rows.forEach((_, k) => {
    const base = k * size + layouts[k][0].offset;
    for (let c = 0, x = half; c < cols; c++, x += SAMPLE_STEP) out[k * cols + c] = yBuf[base + Math.min(x, w - 1)];
  });
  return out;
}

async function scan(f) {
  const t0 = performance.now();
  stats.frames++;
  try {
    await scanFrame(f);
  } finally {
    stats.ms += performance.now() - t0;
  }
}

async function scanFrame(f) {
  const vr = f.visibleRect;
  if (vr.width !== W || vr.height !== H) {
    W = vr.width;
    H = vr.height;
    // One spare row: copying a rectangle that touches the bottom edge needs room for a whole
    // last row in Chromium, even though only part of it is written.
    full = new Uint8ClampedArray(W * (H + 1) * 4);
    back = copyRects([], W, H, { extra: [backButtonRegion(W, H)] })[0];
    rects = null;
  }

  if (!open) {
    if (await mapScan.scan(f)) return;
    await copyInto(f, back);
    const region = new Uint8ClampedArray(back.w * back.h * 4);
    for (let y = 0; y < back.h; y++) region.set(full.subarray(((back.y + y) * W + back.x) * 4, ((back.y + y) * W + back.x + back.w) * 4), y * back.w * 4);
    if (!menuOpen({ data: region, width: back.w, height: back.h, ox: back.x, oy: back.y, fullHeight: H }).open) return;
    open = true;
    rects = null;
    setRate(OPEN_FPS);
  }

  const now = performance.now();
  let relayout = !rects; // search the whole frame for cells
  let region = null; // or only around what changed
  let fresh = null;
  if (!relayout && now - lastCheck >= CHECK_MS) {
    lastCheck = now;
    stats.checks++;
    const tk = performance.now();
    fresh = await samples(f);
    stats.checkMs += performance.now() - tk;
    const ch = fresh ? changedArea(fresh, baseline, W, H) : { share: 1 };
    // Search only once the screen holds still between two checks (not while a container
    // opens or a tooltip follows the mouse).
    const settled = fresh && previous && changedArea(fresh, previous, W, H).share < CHANGED;
    previous = fresh;
    if (ch.share >= 1 || (settled && ch.box && ch.box.w * ch.box.h > W * H * WHOLE)) relayout = true;
    else if (settled && ch.box && ch.share >= CHANGED) {
      const m = Math.round((H / 1440) * 140); // a cell and a bit, so cells crossing the edge are whole
      const crop = copyRects([], W, H, { extra: [{ x: ch.box.x - m, y: ch.box.y - m, w: ch.box.w + 2 * m, h: ch.box.h + 2 * m }] })[0];
      region = { crop, changed: ch.box };
    }
  }
  const t = performance.now();
  if (!relayout) {
    try {
      await Promise.all([...rects, ...(region ? [region.crop] : [])].map((r) => copyInto(f, r)));
    } catch (e) {
      // Shouldn't happen; if a rectangle can't be copied, read and search the whole frame.
      api.sendError(e.message ?? e);
      relayout = true;
      region = null;
    }
  }
  if (relayout) await copyInto(f, { x: 0, y: 0, w: W & ~1, h: H & ~1 });
  const tc = performance.now();
  stats.copyMs += tc - t;
  const res = recognise({ data: full, width: W, height: H }, { relayout, region });
  stats[relayout || region ? 'layoutMs' : 'matchMs'] += performance.now() - tc;
  stats.open++;
  if (relayout || region) {
    stats[relayout ? 'relayouts' : 'regions']++;
    lastCheck = now;
    baseline = fresh ?? (await samples(f));
    rects = copyRects(res.cells, W, H, { extra: [back] });
  }
  open = res.open;
  if (!open) {
    rects = null;
    setRate(IDLE_FPS);
  }
  if (collect && open) collectUnknown(res.cells);
  send({
    open,
    width: W,
    height: H,
    cells: res.cells.filter((c) => c.status === 'item' || c.status === 'shared').map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h, items: c.items.map((i) => i.path) })),
  }, Math.round(performance.now() - t));
}

// Only results that differ from the last one go to main (the badges stay as they are).
function send(res, ms) {
  const key = JSON.stringify(res);
  if (key === lastSent) return;
  lastSent = key;
  api.sendResult({ ...res, ms });
}

// Crops of cells nobody could name go to main, which keeps new ones in data/icons/inbox for
// you to name in the overlay's Teach view. Only cells that stayed the same for a few scans
// (no tooltip over them, no animation), and each only once.
function collectUnknown(cells) {
  const now = new Set();
  for (const c of cells) {
    if (c.status !== 'unknown' || c.wide) continue;
    now.add(c.key);
    const n = (seen.get(c.key) ?? 0) + 1;
    if (n === STEADY_SCANS) sendCrop(c);
    seen.set(c.key, n === STEADY_SCANS ? Infinity : n);
  }
  for (const [k, n] of seen) if (!now.has(k) && n !== Infinity) seen.delete(k);
  if (seen.size > 2000) seen.clear();
}

function sendCrop(c) {
  const b = iconBox(c);
  const s = Math.round(b.s), x0 = Math.max(0, Math.round(b.x)), y0 = Math.max(0, Math.round(b.y));
  if (s < 8 || x0 + s > W || y0 + s > H) return;
  const img = new ImageData(s, s);
  for (let y = 0; y < s; y++) img.data.set(full.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + s) * 4), y * s * 4);
  const crop = new OffscreenCanvas(s, s);
  crop.getContext('2d').putImageData(img, 0, 0);
  crop.convertToBlob({ type: 'image/png' }).then((blob) => blob.arrayBuffer()).then((buf) => api.sendUnknown(buf), () => {});
}

api.onSource((id) => start(id));
api.onCollect((on) => (collect = on));
api.onGrab((id) => grabs.push(id));
api.onFocus((on) => (focused = on));
// After you name an icon in the Teach view the index grows: start matching with the new one.
api.onReloadIndex(() => loadIndex().catch((e) => api.sendError(e.message ?? e)));
