import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeProgress, availableQuests } from '../src/progress.js';

const progress = {
  importedAt: '2026-12-07T00:00:00Z',
  keys: {
    'hc_progress:u1:eva:hunger_quest_done': '{"a-warm-welcome":1,"making-dough":1,"old":0}',
    'hc_progress:u1:eva:hunger_quest_done_base': '{"stale":1}',
    'hc_progress:u1:eva:hunger_quest_tracked': '{}',
    'hc_progress:u1:eva:hunger_obj_done': '{"still-alive|#0":1}',
    'hc_progress:guest:eva:hunger_quest_done': '{"guest-only":1}',
    'hc_progress:guest:hugo:hunger_quest_done': '{"x":1}',
    'hc.support.views': '7',
  },
};

test('decodes per character, ignores _base and zero flags', () => {
  const p = decodeProgress(progress);
  assert.equal(p.account, true);
  assert.deepEqual(p.characters.eva.done, ['a-warm-welcome', 'making-dough']);
  assert.deepEqual(p.characters.eva.objDone, ['still-alive|#0']);
  assert.deepEqual(p.characters.eva.tracked, []);
});

test('account data wins over guest data; guest-only characters kept', () => {
  const p = decodeProgress(progress);
  assert.ok(!p.characters.eva.done.includes('guest-only'));
  assert.deepEqual(p.characters.hugo.done, ['x']);
});

test('available = not done and prerequisite met', () => {
  const quests = [
    { id: 'a-warm-welcome', after: null },
    { id: 'making-dough', after: 'a-warm-welcome' },
    { id: 'the-gavroche-family', after: 'making-dough' },
    { id: 'last-embers', after: 'the-gavroche-family' },
    { id: 'mushroom-hunting', after: null },
  ];
  const ids = availableQuests(quests, ['a-warm-welcome', 'making-dough']).map((q) => q.id);
  assert.deepEqual(ids, ['the-gavroche-family', 'mushroom-hunting']);
});
