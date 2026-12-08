import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuestMarkers, markersFor } from '../src/questMarkers.js';

const files = {
  quests: {
    pack_version: 'b1',
    maps: [{ key: 'Map02', id: 2, slug: 'jacques-bridge', name: 'Jacques Bridge', w: 4096, h: 4096, image: '/media/maps/jacques-bridge.webp?v=1' }],
    quests: {
      'Quest.Reynauld.Q02': { slug: 'bearing-arms', title: 'Bearing Arms', giver: 'reynauld', kind: 'story', maps: ['Map02'], objectives: [{ okey: 'bearing-arms|ID_Ammo', label: 'Find Heavy Ammunition', type: 'collect', count: 10 }] },
      'Quest.Piro.Q01': { slug: 'remains', title: 'Remains', giver: 'piro', kind: 'story', maps: ['Map02'], objectives: [] },
    },
  },
  geo: {
    Map02: {
      obj: {
        'bearing-arms|ID_Ammo': [
          [100, 100, 1, 99, 1, 1, 'h', 0, null], // crate 9.9 %
          [2000, 2000, 3, 161, 2, 2, 'h', 0, null], // placed 16.1 %
          [2050, 2050, 3, 161, 2, 3, 'h', 0, null], // close to the one above
          [2050, 2050, 3, 161, 2, 3, 'h', 0, null], // duplicate
        ],
      },
      pl: { 'Quest.Piro.Q01': [[500, 600, 0, null, 'h']], 'Quest.Unknown': [[1, 1, 0, null, 'h']] },
    },
  },
  str: { Map02: { s: ['Convoy', 'Munitions Crate', 'Heavy Ammunition'] } },
};

test('builds maps, quests and markers per map', () => {
  const d = buildQuestMarkers(files);
  assert.equal(d.build, 'b1');
  assert.equal(d.maps[0].image, '/media/maps/jacques-bridge.webp');
  assert.deepEqual(d.quests['bearing-arms'].maps, ['jacques-bridge']);
  const ba = d.markers['jacques-bridge']['bearing-arms'];
  assert.equal(ba.length, 3, 'duplicates dropped');
  assert.deepEqual(ba[0], { okey: 'bearing-arms|ID_Ammo', x: 100, y: 100, how: 'container', chance: 0.099, source: 'Munitions Crate' });
  assert.deepEqual(d.markers['jacques-bridge'].remains, [{ okey: null, x: 500, y: 600, how: 'place', chance: null, source: 'Convoy' }]);
});

test('filters low chances and merges nearby spots', () => {
  const d = buildQuestMarkers(files);
  const m = markersFor(d, 'jacques-bridge', [{ slug: 'bearing-arms', n: 3 }, { slug: 'remains', n: 1 }]);
  assert.equal(m.length, 2);
  assert.equal(m[0].spots.length, 2);
  assert.equal(m[0].x, 2025);
  assert.equal(m[0].n, 3);
  assert.equal(m[1].how, 'place');
  assert.equal(markersFor(d, 'jacques-bridge', [{ slug: 'bearing-arms', n: 1 }], { minChance: 0 }).length, 2);
  assert.deepEqual(markersFor(d, 'nowhere', [{ slug: 'bearing-arms', n: 1 }]), []);
});
