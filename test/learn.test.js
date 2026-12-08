import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createLearnStore, learnedFile, learnedItemPath } from '../src/vision/learn.js';

// A 100×100 "icon": dark background with a bright shape whose position/kind varies.
async function icon(kind, shade = 0) {
  const raw = Buffer.alloc(100 * 100 * 3, 20);
  for (let y = 0; y < 100; y++)
    for (let x = 0; x < 100; x++) {
      const on = kind === 'bar' ? x > 30 && x < 70 : (x - 50) ** 2 + (y - 50) ** 2 < 600 && y > 40;
      if (on) raw.fill(200 + shade, (y * 100 + x) * 3, (y * 100 + x) * 3 + 3);
    }
  return sharp(raw, { raw: { width: 100, height: 100, channels: 3 } }).png().toBuffer();
}

test('learned file names round-trip to item paths', () => {
  assert.equal(learnedFile('/items/rusty-bucket', 123), 'rusty-bucket--123.png');
  assert.equal(learnedItemPath('rusty-bucket--123.png'), '/items/rusty-bucket');
  assert.equal(learnedItemPath('../evil--1.png'), null);
});

test('inbox keeps each unknown icon once; name, ignore and forget move it', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ho-learn-'));
  try {
    const store = createLearnStore(dir);
    const a = await store.addUnknown(await icon('bar'));
    assert.ok(a);
    assert.equal(await store.addUnknown(await icon('bar', 20)), null, 'a slightly brighter copy is a repeat');
    const b = await store.addUnknown(await icon('blob'));
    assert.ok(b);
    assert.deepEqual((await store.inbox()).sort(), [a, b].sort());

    const learned = await store.label(a, '/items/rusty-bucket');
    assert.equal(learnedItemPath(learned), '/items/rusty-bucket');
    await store.ignore(b);
    assert.deepEqual(await store.inbox(), []);
    assert.equal(await store.addUnknown(await icon('blob')), null, 'ignored icons are not asked again');
    assert.equal(await store.addUnknown(await icon('bar')), null, 'learned icons are not asked again');

    await store.unlearn(learned);
    assert.deepEqual(await store.learned(), []);
    assert.equal((await store.inbox()).length, 1, 'a forgotten icon goes back to be named');
    await assert.rejects(store.label('../x.png', '/items/a'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
