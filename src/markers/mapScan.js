// Capture-window side of the quest markers on the in-game map. capture.js hands every idle
// frame (no inventory-type menu open) to scan(f) first; it returns true while the map is
// open, and then capture.js skips its own menu check for that frame.
//
// - Map closed: only the help-box corner is copied out of the frame (like the BACK-button
//   check), a few hundred bytes, at the idle frame rate.
// - Map open: a 720p copy of the whole frame goes to the tracker (src/vision/mapTrack.js)
//   at MAP_FPS; while a search runs, frames that arrive are skipped.
// Results go to main, which draws the markers in their own click-through window.
import { prepareMap } from '../vision/mapLocate.js';
import { createMapTracker } from '../vision/mapTrack.js';
import { mapScreenOpen, mapBoxRegion } from '../vision/mapScreen.js';
import { copyRects } from './scan.js';

const MAP_FPS = 4;
const WORK_HEIGHT = 720;

export function createMapScan(api, { setRate, idleFps }) {
  let tracker = null;
  let loading = null;
  let noMaps = false;
  let open = false;
  let busy = false;
  let lastSent = '';
  let box = null, boxKey = '';
  let canvas = null, ctx = null;

  async function loadMaps() {
    const raw = await api.getMaps();
    const maps = {};
    for (const [slug, m] of Object.entries(raw ?? {})) maps[slug] = prepareMap(new Uint8Array(m.grey), m.side, m.siteSide);
    if (!Object.keys(maps).length) {
      noMaps = true; // no map pictures yet; the item markers carry on as before
      return;
    }
    tracker = createMapTracker(maps);
  }

  function send(res) {
    const key = JSON.stringify(res, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));
    if (key === lastSent) return;
    lastSent = key;
    api.sendMap(res);
  }

  // Help box only: is the map open?
  async function boxOpen(f, W, H) {
    const key = `${W}x${H}`;
    if (key !== boxKey) {
      box = copyRects([], W, H, { extra: [mapBoxRegion(W, H)] })[0];
      boxKey = key;
    }
    const vr = f.visibleRect;
    const data = new Uint8ClampedArray(box.w * (box.h + 1) * 4);
    await f.copyTo(data, { rect: { x: vr.x + box.x, y: vr.y + box.y, width: box.w, height: box.h }, format: 'RGBA', layout: [{ offset: 0, stride: box.w * 4 }] });
    return mapScreenOpen({ data, width: box.w, height: box.h, ox: box.x, oy: box.y, fullHeight: H }).open;
  }

  // The whole frame, scaled to WORK_HEIGHT on the GPU.
  async function workFrame(f, W, H) {
    const h = Math.min(H, WORK_HEIGHT), w = Math.round((W * h) / H);
    if (!canvas || canvas.width !== w || canvas.height !== h) {
      canvas = new OffscreenCanvas(w, h);
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    const bmp = await createImageBitmap(f, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const img = ctx.getImageData(0, 0, w, h);
    return { data: img.data, width: w, height: h };
  }

  function close() {
    if (!open) return;
    open = false;
    tracker?.reset();
    setRate(idleFps);
    send({ open: false });
  }

  async function scan(f) {
    if (noMaps) return false;
    const vr = f.visibleRect;
    const W = vr.width, H = vr.height;
    if (!open) {
      if (!(await boxOpen(f, W, H))) return false;
      if (!tracker) {
        loading ??= loadMaps().catch((e) => {
          api.sendError(`Map pictures: ${e.message ?? e}`);
          noMaps = true;
        });
        await loading;
        if (!tracker) return false;
      }
      open = true;
      setRate(MAP_FPS);
    }
    if (busy) return true; // a search is still running on an earlier frame
    busy = true;
    try {
      const res = tracker.step(await workFrame(f, W, H));
      if (!res.open) {
        close();
        return false;
      }
      send(res);
      return true;
    } finally {
      busy = false;
    }
  }

  return { scan, reset: () => { tracker?.reset(); open = false; lastSent = ''; } };
}
