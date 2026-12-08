import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeMap } from '../src/overlay/keep.js';
import { badgeFor } from '../src/markers/badges.js';

const keep = new Map([
  ['/items/flour', { need: 10, quests: [{ id: 'a', qty: 10, group: 'story', pinned: true }] }],
  ['/items/rye', { need: 4, quests: [{ id: 'b', qty: 4, group: 'story', pinned: false }] }],
  ['/items/lead-bar', { need: 2, quests: [{ id: 'c', qty: 2, group: 'repeat', pinned: false }] }],
  ['/items/wine', { need: 3, quests: [{ id: 'd', qty: 3, group: 'story', pinned: false }] }],
]);
const stock = { '/items/flour': 7, '/items/wine': 5 };

test('badgeMap: kind by pinned > story > repeat, done once you have enough', () => {
  const b = badgeMap(keep, (p) => stock[p]);
  assert.deepEqual(b['/items/flour'], { kind: 'pinned', left: 3 });
  assert.deepEqual(b['/items/rye'], { kind: 'story', left: 4 });
  assert.deepEqual(b['/items/lead-bar'], { kind: 'repeat', left: 2 });
  assert.deepEqual(b['/items/wine'], { kind: 'done', left: 0 });
});

test('badgeFor: text per kind, Settings filter, shared icons take the most important item', () => {
  const b = badgeMap(keep, (p) => stock[p]);
  const all = { pinned: true, story: true, repeat: true, done: true };
  assert.deepEqual(badgeFor(['/items/flour'], b, all), { kind: 'pinned', text: '★ 3' });
  assert.deepEqual(badgeFor(['/items/rye'], b, all), { kind: 'story', text: '4' });
  assert.deepEqual(badgeFor(['/items/lead-bar'], b, all), { kind: 'repeat', text: 'R 2' });
  assert.deepEqual(badgeFor(['/items/wine'], b, all), { kind: 'done', text: '✓' });
  assert.equal(badgeFor(['/items/wine'], b, { ...all, done: false }), null);
  assert.equal(badgeFor(['/items/unknown'], b, all), null);
  assert.deepEqual(badgeFor(['/items/lead-bar', '/items/rye'], b, all), { kind: 'story', text: '4' });
});

import { copyRects, lumaSamples, changedShare, changedArea } from '../src/markers/scan.js';

test('copyRects merges a row of cells into one even-aligned strip and keeps far groups apart', () => {
  const row = (x0, n, y) => Array.from({ length: n }, (_, i) => ({ x: x0 + i * 112, y, w: 105, h: 105 }));
  const cells = [...row(101, 3, 201), ...row(2001, 2, 201), ...row(101, 3, 313)];
  const rects = copyRects(cells, 3440, 1440, { margin: 6 });
  assert.equal(rects.length, 3);
  for (const r of rects) for (const v of [r.x, r.y, r.w, r.h]) assert.equal(v % 2, 0);
  const first = rects.find((r) => r.x < 200 && r.y < 300);
  assert.ok(first.x <= 95 && first.x + first.w >= 101 + 2 * 112 + 105 + 6);
  for (const c of cells) assert.ok(rects.some((r) => c.x >= r.x && c.y >= r.y && c.x + c.w <= r.x + r.w && c.y + c.h <= r.y + r.h));
  const clipped = copyRects([{ x: 3400, y: 1400, w: 105, h: 105 }], 3440, 1440);
  assert.ok(clipped[0].x + clipped[0].w <= 3440 && clipped[0].y + clipped[0].h <= 1440);
});

test('changedShare counts samples that moved', () => {
  const y = new Uint8Array(480 * 240).fill(50);
  const a = lumaSamples(y, 480, 240);
  assert.equal(a.length, 20 * 10);
  y.fill(200, 0, 480 * 24); // top band
  const b = lumaSamples(y, 480, 240);
  assert.equal(changedShare(a, b), 0.1);
  assert.equal(changedShare(a, a), 0);
  assert.equal(changedShare(a, null), 1);
});

test('changedArea boxes the samples that changed', () => {
  const y = new Uint8Array(480 * 240).fill(50);
  const a = lumaSamples(y, 480, 240);
  for (let r = 100; r < 150; r++) y.fill(220, r * 480 + 200, r * 480 + 260);
  const { share, box } = changedArea(a, lumaSamples(y, 480, 240), 480, 240);
  assert.ok(share > 0 && share < 0.05);
  assert.ok(box.x <= 200 && box.x + box.w >= 260 && box.y <= 100 && box.y + box.h >= 150, JSON.stringify(box));
  assert.deepEqual(changedArea(a, a, 480, 240), { share: 0, box: null });
});
