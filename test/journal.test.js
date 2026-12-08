import { test } from 'node:test';
import assert from 'node:assert/strict';
import { similarity, journalHeading, matchJournal, prerequisites } from '../src/journal/match.js';
import { applySync, setMarked, mergeProgress, emptyLocal, LOCAL_CHARACTER } from '../src/journal/progress.js';
import { listBox } from '../src/journal/region.js';
import { virtualKey } from '../src/journal/keys.js';

const QUESTS = [
  { id: 'the-gavroche-family', title: 'The Gavroche Family', giver: 'eloise', giverName: 'Eloise', after: null },
  { id: 'last-embers', title: 'Last Embers', giver: 'eloise', giverName: 'Eloise', after: 'the-gavroche-family' },
  { id: 'still-alive', title: 'Still Alive', giver: 'louis', giverName: 'Louis', after: null },
  { id: 'gardon-s-gambit', title: "Gardon's Gambit", giver: 'louis', giverName: 'Louis', after: 'still-alive' },
  { id: 'gardon-s-fort', title: "Gardon's Fort", giver: 'louis', giverName: 'Louis', after: null },
  { id: 'sweet-lubrication', title: 'Sweet Lubrication', giver: 'mr-sweet', giverName: 'Mr Sweet', after: null },
  { id: 'seeing-clearly', title: 'Seeing Clearly', giver: 'piro', giverName: 'Piro', after: null },
  { id: 'bearing-arms', title: 'Bearing Arms', giver: 'reynauld', giverName: 'Reynauld', after: null },
];

// What Windows OCR read from the 2000x837 screenshot in test/fixtures (src/journal/ocr.ps1).
const OCR_LINES = ['Active Qyests', 'ELOISE', 'Last Embers', 'LOUIS', "Gardon's Gambit", 'MR SWEET', 'Sweet Lubrication',
  'PIRO', 'Seeing Clearly', 'REMS AULD', 'Bearing Arms'].map((text, i) => ({ text, y: i * 50 }));

test('similarity ignores case, spaces and punctuation', () => {
  assert.equal(similarity("GARDON'S GAMBIT", 'Gardons Gambit'), 1);
  assert.ok(similarity('Active Qyests', 'Active Quests') > 0.9);
  assert.ok(similarity('Last Embers', 'Bearing Arms') < 0.5);
});

test('journalHeading tells the active list from the completed one', () => {
  assert.equal(journalHeading(OCR_LINES), 'active');
  assert.equal(journalHeading([{ text: 'Completed Qucsts' }]), 'done');
  assert.equal(journalHeading([{ text: 'INVENTORY' }, { text: 'Bearing Arms' }]), null);
});

test('matchJournal finds every quest in the screenshot', () => {
  const { quests, unmatched } = matchJournal(OCR_LINES, QUESTS);
  assert.deepEqual(quests.map((q) => q.id), ['last-embers', 'gardon-s-gambit', 'sweet-lubrication', 'seeing-clearly', 'bearing-arms']);
  assert.deepEqual(unmatched, []);
});

test('matchJournal tolerates OCR noise and a trailing pin icon', () => {
  const { quests } = matchJournal([{ text: 'LOUIS' }, { text: "Gard0n's Garnbit" }, { text: 'Last Embers #' }], QUESTS);
  assert.deepEqual(quests.map((q) => q.id), ['gardon-s-gambit', 'last-embers']);
});

test('prerequisites walks the chain back', () => {
  assert.deepEqual(prerequisites(['last-embers', 'gardon-s-gambit'], QUESTS).sort(), ['still-alive', 'the-gavroche-family']);
});

test('applySync: active quests are not done, what comes before them is', () => {
  const local = emptyLocal();
  const r = applySync(local, 'me', 'active', ['last-embers', 'gardon-s-gambit'], QUESTS, 't1');
  assert.deepEqual(r.added.sort(), ['still-alive', 'the-gavroche-family']);
  assert.deepEqual(local.characters.me.active, ['last-embers', 'gardon-s-gambit']);
  applySync(local, 'me', 'done', ['last-embers'], QUESTS, 't2');
  assert.ok(local.characters.me.done.includes('last-embers'));
  assert.deepEqual(local.characters.me.active, ['gardon-s-gambit']);
});

test('hand marks and their override by a later Journal reading', () => {
  const local = emptyLocal();
  setMarked(local, 'me', 'bearing-arms', true);
  setMarked(local, 'me', 'still-alive', false);
  let m = mergeProgress(null, local);
  assert.deepEqual(m.characters.me.done, ['bearing-arms']);
  // The Journal shows Gardon's Gambit active, so Still Alive must be done after all.
  applySync(local, 'me', 'active', ['gardon-s-gambit', 'bearing-arms'], QUESTS, 't3');
  m = mergeProgress(null, local);
  assert.deepEqual(m.characters.me.done, ['still-alive']);
  assert.deepEqual(m.characters.me.tracked, ['gardon-s-gambit', 'bearing-arms']);
});

test('mergeProgress lays local data over imported progress', () => {
  const decoded = { importedAt: '2026-01-01', account: true, characters: { ana: { done: ['still-alive', 'seeing-clearly'], tracked: ['last-embers'], objDone: [] } } };
  const local = emptyLocal();
  applySync(local, 'ana', 'active', ['gardon-s-gambit'], QUESTS, '2026-02-01');
  setMarked(local, 'ana', 'seeing-clearly', false);
  const m = mergeProgress(decoded, local);
  assert.deepEqual(m.characters.ana.done, ['still-alive']);
  assert.deepEqual(m.characters.ana.tracked, ['last-embers', 'gardon-s-gambit']);
  assert.equal(m.importedAt, '2026-02-01');
  assert.deepEqual(decoded.characters.ana.done, ['still-alive', 'seeing-clearly'], 'input untouched');
});

test('mergeProgress with nothing at all gives one empty character to mark by hand', () => {
  const m = mergeProgress(null, emptyLocal());
  assert.deepEqual(Object.keys(m.characters), [LOCAL_CHARACTER]);
});

test('listBox scales with height and stays left-anchored', () => {
  assert.deepEqual(listBox(3440, 1440), { left: 80, top: 140, width: 640, height: 1180 });
  assert.deepEqual(listBox(1920, 1080), { left: 60, top: 105, width: 480, height: 885 });
});

test('virtualKey maps letters and digits only', () => {
  assert.equal(virtualKey('j'), 0x4a);
  assert.equal(virtualKey('7'), 0x37);
  assert.equal(virtualKey('F1'), null);
});
