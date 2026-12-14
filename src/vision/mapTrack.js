// Follows the in-game map from frame to frame (built on mapLocate.js). Pure JS, so the
// capture window runs it and tests run it on screenshots.
//
// step(frame) with a frame { data RGBA, width, height } (any size; 360p is enough) returns
//   { open: false }                              map closed
//   { open: true, slug, s, ox, oy, width, height } where the map is (site px → frame px)
//   { open: true, slug: null|slug, lost: true }  open, but not placed right now
// Per frame: the help box says whether the map is open. While it is, the view is moved by how
// far the picture slid since the last frame (mapShift.js, a few ms) and checked; only when that
// fails (a zoom), and once when a pan stops (to undo drift), is it searched for near the old
// one, then from scratch. Which map is open is decided once per opening.
import { prepareFrame, identifyMap, locateMap, scoreAt, uiMask } from './mapLocate.js';
import { shiftImage, frameShift } from './mapShift.js';
import { mapScreenOpen } from './mapScreen.js';

// Quick check: the view hasn't moved if it scores nearly as well as when last found. A fixed
// bar fails both ways: a zoomed-in still view scores ~0.65, and a zoomed-out 80 px pan still 0.89.
const DROP = 0.05;
const ACCEPT = 0.75; // a search result good enough to draw on

// maps: { [slug]: prepared map (prepareMap) }
export function createMapTracker(maps) {
  let slug = null;
  let last = null; // the map seen last: tried first at the next opening
  let t = null;
  let ref = 0; // scoreAt of t when it was last found: same grid as the quick check
  let img = null; // shiftImage of the last frame
  let moving = false; // t was moved by frame shifts since the last search

  function reset() {
    slug = null;
    t = null;
    img = null;
    moving = false;
  }

  function step(frame) {
    if (!mapScreenOpen(frame).open) {
      reset();
      return { open: false };
    }
    const F = prepareFrame(frame);
    const size = { width: frame.width, height: frame.height };
    const prev = img;
    img = shiftImage(frame, uiMask(frame.width, frame.height));
    if (!slug) {
      const id = identifyMap(F, maps, { minScore: ACCEPT, hint: last });
      if (!id) return { open: true, slug: null, lost: true };
      slug = last = id.slug;
      t = { s: id.s, ox: id.ox, oy: id.oy };
      ref = scoreAt(F, maps[slug], t);
      return { open: true, slug, ...t, score: id.score, how: 'identify', ...size };
    }
    const M = maps[slug];
    if (t) {
      const d = prev?.levels[0].w === frame.width && prev.levels[0].h === frame.height ? frameShift(prev, img) : { dx: 0, dy: 0 };
      const moved = { s: t.s, ox: t.ox + d.dx, oy: t.oy + d.dy };
      const q = scoreAt(F, M, moved);
      if (q >= Math.max(ref - DROP, ACCEPT)) {
        if (d.dx || d.dy) {
          t = moved;
          moving = true;
          return { open: true, slug, ...t, score: q, how: 'shift', ...size };
        }
        if (!moving) return { open: true, slug, ...t, score: q, how: 'keep', ...size };
      }
      moving = false;
      // A search can settle on a worse fit (a wrong zoom level): keep whichever scores higher.
      const near = locateMap(F, M, { prev: moved });
      const nt = near && near.score >= ACCEPT ? { s: near.s, ox: near.ox, oy: near.oy } : null;
      const nq = nt ? scoreAt(F, M, nt) : -1;
      if (nt && nq >= q) {
        t = nt;
        ref = nq;
        return { open: true, slug, ...t, score: near.score, how: 'near', ...size };
      }
      if (q >= ACCEPT) {
        t = moved;
        ref = q;
        return { open: true, slug, ...t, score: q, how: 'near', ...size };
      }
    }
    const cold = locateMap(F, M);
    if (cold && cold.score >= ACCEPT) {
      t = { s: cold.s, ox: cold.ox, oy: cold.oy };
      ref = scoreAt(F, M, t);
      return { open: true, slug, ...t, score: cold.score, how: 'cold', ...size };
    }
    t = null;
    return { open: true, slug, lost: true };
  }

  return { step, reset };
}
