import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemsToKeep, keepTab, objectiveNeeds, itemNameIndex } from '../src/overlay/keep.js';

const B = 'https://hunger-companion.com';
const items = ['Flour', 'Robust Ampoule', 'Fresh Baguette', 'Boiled Water', 'Grey Ham', 'Ham', 'Heavy Ammunition'].map((t) => ({
  title: t,
  url: `${B}/items/${t.toLowerCase().replace(/ /g, '-')}`,
}));
const quests = [
  { id: 'making-dough', title: 'Making Dough', type: 'Story Quest', objectives: [{ key: 'making-dough|ID_Common_Flour', type: 'Collect', text: 'Find 10x Flour.', items: [{ href: '/items/flour' }] }] },
  { id: 'bearing-arms', title: 'Bearing Arms', type: 'Story Quest', objectives: [{ key: 'bearing-arms|x', type: 'Collect', text: 'Find 10x Heavy Ammunition.', items: [{ href: '/items/heavy-ammunition' }] }] },
  { id: 'cache', title: 'Cache', type: 'Standalone', objectives: [
    { key: 'cache|a', type: 'Deposit', text: 'Deposit 1x Robust Ampoule, 1x Fresh Baguette, 1x Boiled Water in the strongbox', items: [] },
    { key: 'cache|b', type: 'Deposit', text: 'Deposit 1x Robust Ampoule, 1x Fresh Baguette, 1x Boiled Water in the other strongbox', items: [] },
  ] },
  { id: 'bait', title: 'Bait', type: 'Standalone', objectives: [{ key: 'bait|a', type: 'Deposit', text: 'Deposit Grey Ham in the hollow stump.', items: [] }] },
  { id: 'talk', title: 'Talk', type: 'Story Quest', objectives: [{ key: 'talk|a', type: 'Talk', text: 'Talk to Flour merchant', items: [] }] },
];

test('linked item with quantity', () => {
  assert.deepEqual(objectiveNeeds(quests[0].objectives[0], []), [{ path: '/items/flour', qty: 10 }]);
});

test('unlinked deposit: names matched in text, longest name wins', () => {
  const idx = itemNameIndex(items);
  assert.deepEqual(objectiveNeeds(quests[3].objectives[0], idx), [{ path: '/items/grey-ham', qty: 1 }]);
  assert.equal(objectiveNeeds(quests[2].objectives[0], idx).length, 3);
});

test('sums across objectives; skips done quests, done objectives and non-collect types', () => {
  const keep = itemsToKeep({ quests, items, done: ['making-dough'], objDone: ['cache|b'], pinned: ['bearing-arms'] });
  assert.ok(!keep.has('/items/flour'));
  assert.equal(keep.get('/items/robust-ampoule').need, 1);
  assert.equal(keep.get('/items/heavy-ammunition').need, 10);
});

test('tabs split story, repeatable and pinned', () => {
  const keep = itemsToKeep({ quests, items, pinned: ['bearing-arms'] });
  const paths = (tab) => keepTab(keep, tab).map((e) => e.path).sort();
  assert.deepEqual(paths('story'), ['/items/flour', '/items/heavy-ammunition']);
  assert.deepEqual(paths('pinned'), ['/items/heavy-ammunition']);
  assert.equal(keepTab(keep, 'repeat').find((e) => e.path === '/items/robust-ampoule').need, 2);
  assert.equal(keepTab(keep, 'all').length, 6);
});
