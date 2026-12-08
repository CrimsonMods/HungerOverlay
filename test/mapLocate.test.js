import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { imageFile } from '../src/imagePath.js';
import { prepareMap, prepareFrame, locateMap, identifyMap, scoreAt, defaultView, toScreen } from '../src/vision/mapLocate.js';
import { mapScreenOpen } from '../src/vision/mapScreen.js';

// Real data: data/screens/map-*.jpg (2000×837 screenshots) and the map pictures in
// data/images/. Skipped when they are not on this machine.
const SCREENS = 'data/screens';
const mapPic = (slug) => imageFile('data/images', `/media/maps/${slug}.webp`);
const have = fs.existsSync(`${SCREENS}/map-default.jpg`) && fs.existsSync(mapPic('jacques-bridge'));
const skip = have ? false : 'needs data/screens/map-*.jpg and the map pictures in data/images/';

// Measured by hand (scratch NCC fits): screen = o + sitePx × s.
const TRUTH = {
  'map-default.jpg': { s: 0.1938, ox: 603, oy: 22 },
  'map-zoomed.jpg': { s: 1.1628, ox: -1517, oy: -1901 },
  'map-panned-corner.jpg': { s: 1.1628, ox: -3763, oy: 418 },
};

const frameOf = async (f) => {
  const { data, info } = await sharp(`${SCREENS}/${f}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};
const loadMap = async (slug, siteSide = 4096) => prepareMap(await sharp(mapPic(slug)).greyscale().resize(2048, 2048).raw().toBuffer(), 2048, siteSide);

// Largest screen-px difference between two transforms over the part of the frame the map covers.
function maxError(a, b, width, height) {
  const x0 = Math.max(0, -b.ox / b.s), y0 = Math.max(0, -b.oy / b.s);
  const x1 = Math.min(4096, (width - b.ox) / b.s), y1 = Math.min(4096, (height - b.oy) / b.s);
  let e = 0;
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
    const p = toScreen(a, x, y), q = toScreen(b, x, y);
    e = Math.max(e, Math.hypot(p.x - q.x, p.y - q.y));
  }
  return e;
}

test('map screen: the help box is recognised on map views only', { skip }, async () => {
  for (const f of fs.readdirSync(SCREENS).filter((f) => /\.jpg$/.test(f))) {
    const { open, score } = mapScreenOpen(await frameOf(f));
    assert.equal(open, f.startsWith('map-'), `${f}: ${score.toFixed(2)}`);
  }
});

test('locates the map in every screenshot from scratch (within 1 % of frame height)', { skip, timeout: 60000 }, async () => {
  const M = await loadMap('jacques-bridge');
  for (const [f, t] of Object.entries(TRUTH)) {
    const fr = await frameOf(f);
    const r = locateMap(prepareFrame(fr), M);
    assert.ok(r.score > 0.9, `${f}: score ${r.score}`);
    assert.ok(maxError(r, t, fr.width, fr.height) < fr.height * 0.01, `${f}: ${JSON.stringify(r)}`);
  }
});

test('tracks a pan and a zoom from the previous transform', { skip, timeout: 60000 }, async () => {
  const M = await loadMap('jacques-bridge');
  const fr = await frameOf('map-zoomed.jpg');
  const F = prepareFrame(fr);
  const t = TRUTH['map-zoomed.jpg'];
  assert.ok(scoreAt(F, M, t) > 0.9, 'unchanged view passes the quick check');
  for (const prev of [{ ...t, ox: t.ox + 150, oy: t.oy - 80 }, { s: t.s / 1.25, ox: 1000 - (1000 - t.ox) / 1.25, oy: 418 - (418 - t.oy) / 1.25 }]) {
    assert.ok(scoreAt(F, M, prev) < 0.5, 'moved view fails the quick check');
    const r = locateMap(F, M, { prev });
    assert.ok(maxError(r, t, fr.width, fr.height) < fr.height * 0.01, JSON.stringify(r));
  }
});

test('identifies which map is open and snaps to the default view', { skip, timeout: 60000 }, async () => {
  const maps = { 'jacques-bridge': await loadMap('jacques-bridge') };
  for (const slug of ['sarlat-farm', 'sombre-forest']) if (fs.existsSync(mapPic(slug))) maps[slug] = await loadMap(slug);
  const fr = await frameOf('map-default.jpg');
  const r = identifyMap(prepareFrame(fr), maps);
  assert.equal(r.slug, 'jacques-bridge');
  const d = defaultView(fr.width, fr.height, 4096);
  assert.equal(r.s, d.s);
  assert.ok(maxError(r, TRUTH['map-default.jpg'], fr.width, fr.height) < 4);
});

test('default view and toScreen', () => {
  const d = defaultView(3440, 1440, 4096);
  assert.ok(Math.abs(d.s * 4096 - 1364.3) < 1);
  assert.ok(Math.abs(d.ox - (3440 - 1364.3) / 2) < 1);
  assert.deepEqual(toScreen({ s: 2, ox: 10, oy: -5 }, 3, 4), { x: 16, y: 3 });
});
