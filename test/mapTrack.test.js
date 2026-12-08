import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { imageFile } from '../src/imagePath.js';
import { prepareMap } from '../src/vision/mapLocate.js';
import { createMapTracker } from '../src/vision/mapTrack.js';
import { activeQuests } from '../src/questMarkers.js';

const mapPic = (slug) => imageFile('data/images', `/media/maps/${slug}.webp`);
const have = fs.existsSync('data/screens/map-default.jpg') && fs.existsSync(mapPic('jacques-bridge'));
const skip = have ? false : 'needs data/screens/map-*.jpg and the map pictures in data/images/';

// Frames as the capture window hands them over: scaled to 720 high.
const frame720 = async (f) => {
  const { data, info } = await sharp(`data/screens/${f}`).resize({ height: 720 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};
// Truth measured on the 837-high shots, scaled to 720.
const k = 720 / 837;
const TRUTH = {
  'map-default.jpg': { s: 0.1938 * k, ox: 603 * k, oy: 22 * k },
  'map-zoomed.jpg': { s: 1.1628 * k, ox: -1517 * k, oy: -1901 * k },
  'map-panned-corner.jpg': { s: 1.1628 * k, ox: -3763 * k, oy: 418 * k },
};
// Largest screen-px difference over the part of the 1720×720 frame the map covers.
function near(a, b, width = 1720, height = 720) {
  const x0 = Math.max(0, -b.ox / b.s), y0 = Math.max(0, -b.oy / b.s);
  const x1 = Math.min(4096, (width - b.ox) / b.s), y1 = Math.min(4096, (height - b.oy) / b.s);
  let e = 0;
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) e = Math.max(e, Math.hypot(a.ox + x * a.s - (b.ox + x * b.s), a.oy + y * a.s - (b.oy + y * b.s)));
  return e < height * 0.01;
}

test('tracks the map through opening, zooming, panning and closing', { skip, timeout: 120000 }, async () => {
  const maps = {};
  for (const slug of ['jacques-bridge', 'sarlat-farm', 'sombre-forest']) {
    if (fs.existsSync(mapPic(slug))) maps[slug] = prepareMap(await sharp(mapPic(slug)).greyscale().resize(2048, 2048).raw().toBuffer(), 2048, 4096);
  }
  const tr = createMapTracker(maps);
  for (const f of ['map-default.jpg', 'map-default.jpg', 'map-zoomed.jpg', 'map-zoomed.jpg', 'map-panned-corner.jpg']) {
    const r = tr.step(await frame720(f));
    assert.equal(r.open, true, f);
    assert.equal(r.slug, 'jacques-bridge', f);
    assert.ok(!r.lost, f);
    assert.ok(near(r, TRUTH[f]), `${f}: ${JSON.stringify(r)} vs ${JSON.stringify(TRUTH[f])}`);
  }
  assert.deepEqual(tr.step(await frame720('inventory.jpg')), { open: false });
});

test('active quests: pins first, then tracked, no duplicates, finished or unknown', () => {
  const data = { quests: { a: {}, b: {}, c: {}, d: {} } };
  assert.deepEqual(activeQuests(data, { pinned: ['c', 'a'], tracked: ['a', 'b', 'zz', 'd'], done: ['d'] }), [
    { slug: 'c', n: 1 },
    { slug: 'a', n: 2 },
    { slug: 'b', n: 3 },
  ]);
  assert.deepEqual(activeQuests(null, { pinned: ['a'] }), []);
});
