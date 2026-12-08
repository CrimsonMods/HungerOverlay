import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrackedQuests, parseVisitedQuests, parseUserSettings, settingsWarnings, tagsToSlugs, gameProgress } from '../src/gameSaves.js';
import { matchJournal } from '../src/journal/match.js';
import { mergeProgress, emptyLocal } from '../src/journal/progress.js';

// Enough of an Unreal GVAS file for the parser: magic, then FName strings with binary in between.
const gvas = (...parts) => Buffer.concat([Buffer.from('GVAS\x03\x00\x00\x00++RLH+EA-1.0\x00', 'latin1'),
  ...parts.map((p) => Buffer.concat([Buffer.from([p.length + 1, 0, 0, 0]), Buffer.from(`${p}\x00`, 'latin1'), Buffer.from([0x13, 0x37])]))]);

const TRACKED = gvas('/Script/Hunger.UserTrackedQuests', 'UserPinnedQuests', 'MapProperty', 'HeroCharacterTag', 'TagName',
  'Character.Hero.Eva', 'Tags', 'GameplayTag', 'Quest.Eloise.Q02', 'Quest.Louis.Q02', 'Quest.Piro.Q03', 'None',
  'Character.Hero.Gabriel', 'Quest.Eloise.DQ01', 'None');
const VISITED = gvas('/Script/Hunger.VisitedMenuItemsSaveGame', 'VisitedMaps', 'Character.Hero.Eva', 'ID_Map_Epic_M02_01a',
  'VisitedQuests', 'MapProperty', 'Character.Hero.Eva', 'VisitedQuestsArray', 'Quest.Eloise.Q01', 'Quest.Eloise.Q02', 'Quest.Eloise.Q01');

const QUESTS_JSON = { quests: {
  'Quest.Eloise.Q01': { slug: 'the-gavroche-family' }, 'Quest.Eloise.Q02': { slug: 'last-embers' },
  'Quest.Louis.Q02': { slug: 'gardon-s-gambit' }, 'Quest.Piro.Q03': { slug: 'seeing-clearly' },
} };

test('parseTrackedQuests groups pinned quest tags by hero', () => {
  assert.deepEqual(parseTrackedQuests(TRACKED), {
    eva: ['Quest.Eloise.Q02', 'Quest.Louis.Q02', 'Quest.Piro.Q03'],
    gabriel: ['Quest.Eloise.DQ01'],
  });
});

test('parseVisitedQuests reads only the VisitedQuests property, without repeats', () => {
  assert.deepEqual(parseVisitedQuests(VISITED), { eva: ['Quest.Eloise.Q01', 'Quest.Eloise.Q02'] });
});

test('a file that is not a save (or caught mid-write) reads as null', () => {
  assert.equal(parseTrackedQuests(Buffer.from('')), null);
  assert.equal(parseTrackedQuests(Buffer.from('\0\0\0\0Quest.Eloise.Q02')), null);
});

test('tags become quest slugs; unknown tags are dropped', () => {
  assert.deepEqual(tagsToSlugs(['Quest.Eloise.Q02', 'Quest.Nobody.Q99'], QUESTS_JSON), ['last-embers']);
  assert.deepEqual(gameProgress({ tracked: parseTrackedQuests(TRACKED), visited: parseVisitedQuests(VISITED) }, QUESTS_JSON), {
    eva: { pinned: ['last-embers', 'gardon-s-gambit', 'seeing-clearly'], seen: ['the-gavroche-family', 'last-embers'] },
    gabriel: { pinned: [], seen: [] },
  });
});

test('parseUserSettings and its warnings', () => {
  const ini = '[/Script/Hunger.RLHGameUserSettings]\nCulture=en\nResolutionSizeX=3440\nResolutionSizeY=1440\nFullscreenMode=1\nbUltrawideMode=False\n';
  const s = parseUserSettings(ini);
  assert.deepEqual({ w: s.width, h: s.height, m: s.fullscreenMode, c: s.culture }, { w: 3440, h: 1440, m: 1, c: 'en' });
  assert.deepEqual(settingsWarnings(s), []);
  assert.equal(settingsWarnings({ ...s, fullscreenMode: 0, culture: 'fr' }).length, 2);
  assert.equal(parseUserSettings(null), null);
});

test('mergeProgress adds quests pinned in the game to tracked, unless done', () => {
  const p = mergeProgress({ characters: { eva: { done: ['seeing-clearly'], tracked: ['bearing-arms'], objDone: [] } } }, emptyLocal(),
    { eva: { pinned: ['last-embers', 'seeing-clearly'], seen: [] } });
  assert.deepEqual(p.characters.eva.tracked, ['bearing-arms', 'last-embers']);
  assert.deepEqual(p.characters.eva.gamePinned, ['last-embers']);
});

test('matchJournal accepts a rougher read for a quest the game says was seen, and prefers it', () => {
  const quests = [{ id: 'last-embers', title: 'Last Embers', giver: 'eloise', giverName: 'Eloise' },
    { id: 'lost-ember', title: 'Lost Ember', giver: 'piro', giverName: 'Piro' }];
  const rough = [{ text: 'Lxst Exbxrs' }]; // 0.7 similar to "Last Embers": under the plain bar
  assert.deepEqual(matchJournal(rough, quests).quests.map((q) => q.id), []);
  assert.deepEqual(matchJournal(rough, quests, { known: new Set(['last-embers']) }).quests.map((q) => q.id), ['last-embers']);
  // "Last Ember" is 0.9 like "Last Embers" and 0.89 like "Lost Ember": a seen quest tips it.
  const close = [{ text: 'Last Ember' }];
  assert.equal(matchJournal(close, quests).quests[0].id, 'last-embers');
  assert.equal(matchJournal(close, quests, { known: new Set(['lost-ember']) }).quests[0].id, 'lost-ember');
});
