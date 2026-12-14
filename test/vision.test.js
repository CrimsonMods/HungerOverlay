import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findCells } from '../src/vision/grid.js';
import { menuOpen, backButtonBox, backButtonRegion } from '../src/vision/screen.js';
import { accepted } from '../src/vision/recognise.js';

// A synthetic 1440p frame: dark background, optional cells and BACK button drawn as
// double thin frame lines like the game's.
function frame(width = 1600, height = 1440, bg = 14) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = bg;
    data[i + 3] = 255;
  }
  return { data, width, height };
}
function px(f, x, y, v) {
  const i = (y * f.width + x) * 4;
  f.data[i] = f.data[i + 1] = f.data[i + 2] = v;
}
function rect(f, x, y, w, h, v = 90) {
  for (const d of [0, 2]) {
    for (let i = x + d; i < x + w - d; i++) {
      px(f, i, y + d, v);
      px(f, i, y + h - 1 - d, v);
    }
    for (let j = y + d; j < y + h - d; j++) {
      px(f, x + d, j, v);
      px(f, x + w - 1 - d, j, v);
    }
  }
}

test('findCells finds a row of square cells and a wide slot', () => {
  const f = frame();
  for (let i = 0; i < 5; i++) rect(f, 100 + i * 112, 200, 106, 106);
  rect(f, 100, 500, 218, 106);
  const cells = findCells(f);
  assert.equal(cells.filter((c) => !c.wide).length, 5);
  assert.equal(cells.filter((c) => c.wide).length, 1);
  // Either line of the double frame may be returned; the icon box is centred, so both work.
  for (const [i, c] of cells.filter((c) => !c.wide).entries()) {
    assert.ok(Math.abs(c.w - 106) <= 8 && Math.abs(c.h - 106) <= 8);
    assert.ok(Math.abs(c.x + c.w / 2 - (153 + i * 112)) <= 2 && Math.abs(c.y + c.h / 2 - 253) <= 2);
  }
});

test('findCells ignores boxes far from the cell size and empty frames', () => {
  const f = frame();
  rect(f, 100, 200, 50, 50);
  rect(f, 300, 200, 300, 300);
  assert.deepEqual(findCells(f), []);
});

test('menuOpen sees the BACK button, also from a copied region', () => {
  const f = frame(3440, 1440);
  assert.equal(menuOpen(f).open, false);
  const b = backButtonBox(1440);
  rect(f, b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
  assert.equal(menuOpen(f).open, true);

  const r = backButtonRegion(f.width, f.height);
  const data = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) data.set(f.data.subarray(((r.y + y) * f.width + r.x) * 4, ((r.y + y) * f.width + r.x + r.w) * 4), y * r.w * 4);
  assert.equal(menuOpen({ data, width: r.w, height: r.h, ox: r.x, oy: r.y, fullHeight: f.height }).open, true);
});

test('menuOpen finds a BACK button a few pixels off, but not stray lines', () => {
  const H = 1080;
  const b = backButtonBox(H);
  const shifted = frame(1920, H);
  rect(shifted, b.x0 + 6, b.y0 - 8, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1); // as on a real 1080p stash screenshot
  assert.equal(menuOpen(shifted).open, true);

  const r = backButtonRegion(shifted.width, H);
  const data = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) data.set(shifted.data.subarray(((r.y + y) * shifted.width + r.x) * 4, ((r.y + y) * shifted.width + r.x + r.w) * 4), y * r.w * 4);
  assert.equal(menuOpen({ data, width: r.w, height: r.h, ox: r.x, oy: r.y, fullHeight: H }).open, true);

  // Four lines near the spot that don't make a box of the button's size.
  const stray = frame(1920, H);
  rect(stray, b.x0, b.y0, b.x1 - b.x0 + 1, Math.round((b.y1 - b.y0) * 0.6));
  assert.equal(menuOpen(stray).open, false);
});

test('findCells finds cells in a small frame (searched on an upscaled copy)', () => {
  const f = frame(1024, 576);
  // 1-px frame lines as at 576 px high: 42 px cells whose neighbouring lines are 3 px apart,
  // the distance the line test compares against, so at this size each hides the other.
  const one = (x, y, w, h, v = 90) => {
    for (let i = x; i < x + w; i++) { px(f, i, y, v); px(f, i, y + h - 1, v); }
    for (let j = y; j < y + h; j++) { px(f, x, j, v); px(f, x + w - 1, j, v); }
  };
  for (let i = 0; i < 6; i++) one(450 + i * 44, 290, 42, 42);
  const cells = findCells(f);
  assert.equal(cells.length, 6, JSON.stringify(cells));
  for (const [i, c] of cells.entries()) assert.ok(Math.abs(c.x - (450 + i * 44)) <= 2 && Math.abs(c.w - 42) <= 3, JSON.stringify(c));
});

test('accepted needs a high score with a lead, or a clear lead', () => {
  assert.equal(accepted(0.99, 0.2), true);
  assert.equal(accepted(0.94, 0.06), true);
  assert.equal(accepted(0.89, 0.24), true);
  assert.equal(accepted(0.915, 0.08), false); // grey silhouette of an empty toolbelt slot
  assert.equal(accepted(0.99, 0.01), false);
});

// Regression check on the gathered screenshots (skipped when they or the icon index are missing).
const ROOT = path.resolve(import.meta.dirname, '..');
const shot = (n) => path.join(ROOT, 'data', 'screens', n);
const haveShots = fs.existsSync(shot('inventory.jpg')) && fs.existsSync(path.join(ROOT, 'data', 'icon-index.json'));

test('screenshots: inventory items recognised, gameplay ignored', { skip: !haveShots && 'no screenshots / icon index' }, async () => {
  const sharp = (await import('sharp')).default;
  const { decodeIndex } = await import('../src/vision/iconIndex.js');
  const { createRecogniser } = await import('../src/vision/recognise.js');
  const index = decodeIndex(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'icon-index.json'), 'utf8')));
  const load = async (n) => {
    const { data, info } = await sharp(shot(n)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  };

  const rec = createRecogniser(index);
  const inv = await load('inventory.jpg');
  const res = rec(inv);
  assert.equal(rec.stats().matched, 30);
  rec(inv, { relayout: false });
  assert.deepEqual(rec.stats(), { matched: 0, reused: 30, waited: 0 }, 'unchanged cells are not matched again');
  // A changed cell keeps its result until the change holds for a second scan.
  const blank = { ...inv, data: Buffer.from(inv.data) };
  const c0 = res.cells.find((c) => c.status === 'item');
  for (let y = c0.y + 10; y < c0.y + c0.h - 10; y++) blank.data.fill(0, (y * inv.width + c0.x + 10) * 4, (y * inv.width + c0.x + c0.w - 10) * 4);
  const once = rec(blank, { relayout: false }).cells.find((c) => c.x === c0.x && c.y === c0.y);
  assert.equal(once.status, 'pending', 'first changed scan drops the old result');
  const twice = rec(blank, { relayout: false }).cells.find((c) => c.x === c0.x && c.y === c0.y);
  assert.notEqual(twice.status, 'item', 'second scan with the same change matches again');
  rec.stats();

  // Searching again only around part of the screen finds the same cells there.
  const { findCells, findCellsInRegion, mergeCells } = await import('../src/vision/grid.js');
  const all = findCells(inv);
  const changed = { x: all[4].x, y: all[4].y, w: all[4].w * 2, h: all[4].h };
  const crop = { x: changed.x - 150, y: changed.y - 150, w: changed.w + 300, h: changed.h + 300 };
  const merged = mergeCells(all, findCellsInRegion(inv, crop), changed);
  assert.deepEqual(merged.map((c) => [c.x, c.y, c.w, c.h]), all.map((c) => [c.x, c.y, c.w, c.h]));
  assert.equal(res.open, true);
  assert.equal(res.cells.length, 30);
  const names = res.cells.filter((c) => c.status === 'item').map((c) => c.items[0].title);
  for (const n of ['Thin Gruel', 'Tavern Wine', 'Rye', 'Lead Bar', 'Distilled Water', 'Blackened Striker', 'Dreg Head', 'Shambler Hand', 'Mouldy Baguette', 'Stewed Apple']) {
    assert.ok(names.includes(n), `${n} recognised`);
  }
  assert.ok(!names.includes('Bezoar'), 'empty toolbelt silhouette is not a Bezoar');

  if (fs.existsSync(shot('norrmal-gameplay.jpg'))) {
    const g = createRecogniser(index)(await load('norrmal-gameplay.jpg'));
    assert.equal(g.open, false);
    assert.equal(g.cells.length, 0);
  }
});
