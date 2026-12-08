import fs from 'node:fs/promises';
import path from 'node:path';
import { buildQuestMarkers } from './questMarkers.js';

// Reads data/maps/raw; null when nothing has been captured yet.
export async function loadQuestMarkers(rawDir) {
  const read = (f) => fs.readFile(path.join(rawDir, 'expedition', f), 'utf8').then(JSON.parse, () => null);
  const quests = await read('quests.en.json');
  if (!quests?.maps) return null;
  const geo = {};
  const str = {};
  for (const m of quests.maps) {
    geo[m.key] = await read(`geo.${m.key}.json`);
    str[m.key] = await read(`str.${m.key}.en.json`);
  }
  return buildQuestMarkers({ quests, geo, str });
}
