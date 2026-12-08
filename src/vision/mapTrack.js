// Follows the in-game map from frame to frame (built on mapLocate.js). Pure JS, so the
// capture window runs it and tests run it on screenshots.
//
// step(frame) with a frame { data RGBA, width, height } (any size; 720p is plenty) returns
//   { open: false }                              map closed
//   { open: true, slug, s, ox, oy, width, height } where the map is (site px → frame px)
//   { open: true, slug: null|slug, lost: true }  open, but not placed right now
// Per frame: the help box says whether the map is open. While it is, the last transform
// is checked first (a few ms); only when that fails (you panned or zoomed) is it searched
// for near the old one, then from scratch. Which map is open is decided once per opening.
import { prepareFrame, identifyMap, locateMap, scoreAt } from './mapLocate.js';
import { mapScreenOpen } from './mapScreen.js';

const KEEP = 0.85; // quick check: the view hasn't moved
const ACCEPT = 0.75; // a search result good enough to draw on

// maps: { [slug]: prepared map (prepareMap) }
export function createMapTracker(maps) {
  let slug = null;
  let t = null;

  function reset() {
    slug = null;
    t = null;
  }

  function step(frame) {
    if (!mapScreenOpen(frame).open) {
      reset();
      return { open: false };
    }
    const F = prepareFrame(frame);
    const size = { width: frame.width, height: frame.height };
    if (!slug) {
      const id = identifyMap(F, maps, { minScore: ACCEPT });
      if (!id) return { open: true, slug: null, lost: true };
      slug = id.slug;
      t = { s: id.s, ox: id.ox, oy: id.oy };
      return { open: true, slug, ...t, score: id.score, ...size };
    }
    const M = maps[slug];
    if (t) {
      const q = scoreAt(F, M, t);
      if (q >= KEEP) return { open: true, slug, ...t, score: q, ...size };
      const near = locateMap(F, M, { prev: t });
      if (near && near.score >= ACCEPT) {
        t = { s: near.s, ox: near.ox, oy: near.oy };
        return { open: true, slug, ...t, score: near.score, ...size };
      }
    }
    const cold = locateMap(F, M);
    if (cold && cold.score >= ACCEPT) {
      t = { s: cold.s, ox: cold.ox, oy: cold.oy };
      return { open: true, slug, ...t, score: cold.score, ...size };
    }
    t = null;
    return { open: true, slug, lost: true };
  }

  return { step, reset };
}
