import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { seedData } from '../src/dataDir.js';

test('seedData copies on first run and on a new version, keeps user files', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'seed-'));
  const bundled = path.join(tmp, 'bundled');
  const target = path.join(tmp, 'target');
  await fs.mkdir(path.join(bundled, 'images'), { recursive: true });
  await fs.writeFile(path.join(bundled, 'db.json'), 'v1');
  await fs.writeFile(path.join(bundled, 'images', 'a.png'), 'png');

  assert.equal(await seedData(bundled, target, '1.0.0'), true);
  assert.equal(await fs.readFile(path.join(target, 'images', 'a.png'), 'utf8'), 'png');
  await fs.writeFile(path.join(target, 'progress.json'), 'mine');

  await fs.writeFile(path.join(bundled, 'db.json'), 'v2');
  assert.equal(await seedData(bundled, target, '1.0.0'), false);
  assert.equal(await fs.readFile(path.join(target, 'db.json'), 'utf8'), 'v1');

  assert.equal(await seedData(bundled, target, '1.1.0'), true);
  assert.equal(await fs.readFile(path.join(target, 'db.json'), 'utf8'), 'v2');
  assert.equal(await fs.readFile(path.join(target, 'progress.json'), 'utf8'), 'mine');
  await fs.rm(tmp, { recursive: true, force: true });
});
