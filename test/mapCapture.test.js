import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyMapResponse, slugFromPage, mergeIndex } from '../src/mapCapture.js';

const S = 'https://hunger-companion.com';
const B = `${S}/api/expedition/v1/ea-51749-hotfix-r1.c22aca72`;

test('keeps the expedition files under their own names', () => {
  assert.deepEqual(classifyMapResponse(`${B}/geo.Map02.json`, `${S}/quest-tracker/chateau`), { file: 'expedition/geo.Map02.json', build: 'ea-51749-hotfix-r1.c22aca72' });
  assert.equal(classifyMapResponse(`${B}/str.Chateau.en.json`, '').file, 'expedition/str.Chateau.en.json');
  assert.equal(classifyMapResponse(`${B}/quests.en.json`, '').file, 'expedition/quests.en.json');
  assert.equal(classifyMapResponse(`${B}/items.en.json`, '').file, 'expedition/items.en.json');
});

test('points are tied to the map slug of the page on screen', () => {
  assert.deepEqual(classifyMapResponse(`${S}/api/maps/7/points`, `${S}/`, `${S}/quest-tracker/chateau?quest=Q`), { file: 'points/7.json', mapId: '7', slug: 'chateau' });
  assert.equal(classifyMapResponse(`${S}/api/maps/2/points`, `${S}/quest-tracker`, `${S}/quest-tracker`).slug, 'default');
  assert.equal(classifyMapResponse(`${S}/api/maps/9/points`, `${S}/`, `${S}/`).slug, null);
});

test('ignores other endpoints, other hosts and odd paths', () => {
  assert.equal(classifyMapResponse(`${S}/api/ev`, `${S}/maps/chateau`), null);
  assert.equal(classifyMapResponse(`${S}/api/preferences/gather`, ''), null);
  assert.equal(classifyMapResponse(`${B}/../secret.json`, ''), null);
  assert.equal(classifyMapResponse(`${B}/sub/geo.Map01.json`, ''), null);
  assert.equal(classifyMapResponse('https://evil.example/api/maps/7/points', `${S}/maps/chateau`), null);
  assert.equal(slugFromPage(`${S}/quest-tracker/group/abc`), null);
  assert.equal(classifyMapResponse('not a url', ''), null);
});

test('index keeps build and map ids; a real slug beats "default"', () => {
  let i = mergeIndex(null, { file: 'x', build: 'b1' }, 't1');
  i = mergeIndex(i, { file: 'points/2.json', mapId: '2', slug: 'jacques-bridge' }, 't2');
  i = mergeIndex(i, { file: 'points/2.json', mapId: '2', slug: 'default' }, 't3');
  i = mergeIndex(i, { file: 'points/7.json', mapId: '7', slug: 'chateau' }, 't4');
  assert.deepEqual(i, { build: 'b1', maps: { 2: 'jacques-bridge', 7: 'chateau' }, capturedAt: 't4' });
});
