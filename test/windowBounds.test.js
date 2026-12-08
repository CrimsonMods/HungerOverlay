import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickBounds, defaultBounds } from '../src/windowBounds.js';

const primary = { x: 0, y: 0, width: 3440, height: 1400 };
const left = { x: -1440, y: -547, width: 1440, height: 2520 };

test('no saved bounds opens at the default spot', () => {
  assert.deepEqual(pickBounds(null, [primary], primary), defaultBounds(primary));
});

test('saved bounds on a connected secondary display are kept', () => {
  const saved = { x: -735, y: 1026, width: 463, height: 740 };
  assert.deepEqual(pickBounds(saved, [primary, left], primary), saved);
});

test('saved bounds on a display that is gone fall back to the primary', () => {
  const saved = { x: -735, y: 1026, width: 463, height: 740 };
  assert.deepEqual(pickBounds(saved, [primary], primary), defaultBounds(primary));
});

test('a window with only a sliver on screen falls back', () => {
  const saved = { x: 3420, y: 100, width: 400, height: 500 }; // 20px over the right edge
  assert.deepEqual(pickBounds(saved, [primary], primary), defaultBounds(primary));
});

test('malformed saved bounds fall back', () => {
  assert.deepEqual(pickBounds({ x: 'a', y: 0, width: 1, height: 1 }, [primary], primary), defaultBounds(primary));
});
