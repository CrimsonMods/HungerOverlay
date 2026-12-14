// Frame -> recognised cells. Shared by the offline recogniser (cli.js) and the live
// scanner (capture renderer).
import { toGray, sampleBox } from './image.js';
import { findCells, findCellsInRegion, mergeCells } from './grid.js';
import { matchCell } from './match.js';
import { menuOpen } from './screen.js';

// A match is accepted when it is very good and ahead of the runner-up, or good and far
// ahead. Tuned on the gathered screenshots: right matches score 0.94–1.00 (one 0.89 with a
// 0.24 lead); empty slots' grey silhouettes reach 0.92 but never lead by more than 0.10.
export function accepted(score, margin) {
  return (score >= 0.93 && margin >= 0.05) || (score >= 0.85 && margin >= 0.15);
}

// Coarse 8×8 colour samples of a cell, to skip re-matching cells that did not change.
const cellSamples = (frame, c) => sampleBox(frame, c.x + c.w * 0.1, c.y + c.h * 0.1, c.w * 0.8, c.h * 0.8, 8);

// The same content, give or take the game's shimmer: small average change and no sample far
// off (a cursor, tooltip or different icon moves some samples a lot).
function sameContent(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > 40) return false;
    sum += d;
  }
  return sum / a.length < 5;
}

const hashOf = (v) => {
  let s = '';
  for (let i = 0; i < v.length; i += 3) s += String.fromCharCode(48 + (((v[i] + v[i + 1] + v[i + 2]) / 3) >> 4));
  return s;
};

export function createRecogniser(index, { cacheSize = 600 } = {}) {
  const cache = new Map(); // cell position -> { v, res } from the last time it was matched
  const stats = { matched: 0, reused: 0, waited: 0 };

  // A cell found a pixel or two off from last time (cell boxes jitter between searches).
  function near(cell) {
    const bx = Math.round(cell.x / 4), by = Math.round(cell.y / 4);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const hit = cache.get(`${bx + dx},${by + dy},${cell.wide ? 1 : 0}`);
        if (hit) return hit;
      }
    return null;
  }

  // eager: the cell was just found by a search, which runs only once the screen holds still,
  // so a change is matched at once instead of waiting for a second scan.
  function classify(frame, cell, eager) {
    const pos = `${Math.round(cell.x / 4)},${Math.round(cell.y / 4)},${cell.wide ? 1 : 0}`;
    const v = cellSamples(frame, cell);
    const hit = cache.get(pos) ?? near(cell);
    if (hit) {
      cache.set(pos, hit);
      if (sameContent(hit.v, v)) {
        hit.pending = null;
        stats.reused++;
        return hit.res;
      }
      // Changed: match it once it holds still for two scans (a tooltip or the cursor passing
      // over keeps changing it). Until then it has no result: the old one may be a moved item.
      if (!eager && !(hit.pending && sameContent(hit.pending, v))) {
        hit.pending = v;
        stats.waited++;
        return { status: 'pending' };
      }
    }
    stats.matched++;
    const m = matchCell(frame, cell, index);
    let res;
    if (m.empty) res = { status: 'empty' };
    else {
      const ic = index.icons[m.best];
      const ok = accepted(m.score, m.margin);
      res = {
        status: ok ? (ic.items.length === 1 ? 'item' : 'shared') : 'unknown',
        image: ic.image,
        items: ic.items,
        score: m.score,
        margin: m.margin,
        runnerUp: index.icons[m.second]?.image,
      };
    }
    res.key = `${pos}:${hashOf(v)}`; // same position and content -> same key (used to collect unknown icons once)
    cache.delete(pos);
    if (cache.size >= cacheSize) cache.delete(cache.keys().next().value);
    cache.set(pos, { v, res });
    return res;
  }

  let layout = null; // cells found by the last full search

  // region: { crop, changed } searches for cells only in crop (a rectangle around the
  // changed area) and keeps the earlier cells elsewhere.
  // force: skip the BACK-button check (used to test the cell finder on any screenshot).
  // relayout: false reuses the cell positions from the last call and only re-reads what is
  // in them (the live scanner searches for cells about once a second, not every frame).
  // stats: cells matched against the icons vs. reused from the cache, since the last read.
  recognise.stats = () => {
    const out = { ...stats };
    stats.matched = stats.reused = stats.waited = 0;
    return out;
  };
  return recognise;

  function recognise(frame, { force = false, relayout = true, region = null } = {}) {
    const screen = menuOpen(frame);
    if (!screen.open && !force) {
      layout = null;
      return { open: false, screen, cells: [] };
    }
    const sameSize = layout && layout.w === frame.width && layout.h === frame.height;
    if (region && sameSize) {
      layout.cells = mergeCells(layout.cells, findCellsInRegion(frame, region.crop), region.changed);
    } else if (relayout || !sameSize) {
      layout = { w: frame.width, h: frame.height, cells: findCells(frame, { gray: toGray(frame) }) };
    }
    const eager = Boolean(relayout || region);
    const cells = layout.cells.map((c) => ({ ...c, ...classify(frame, c, eager) }));
    return { open: screen.open, screen, cells };
  }
}
