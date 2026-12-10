import fs from 'node:fs/promises';
import path from 'node:path';
import { buildQuestMarkers } from './questMarkers.js';

// Reads data/maps/raw (and data/db.json for item Map Pins); null when nothing has been captured yet.
export async function loadQuestMarkers(rawDir, dbFile = path.join(rawDir, '..', '..', 'db.json')) {
  const readFrom = (dir, f) => fs.readFile(path.join(rawDir, dir, f), 'utf8').then(JSON.parse, () => null);
  const read = (f) => readFrom('expedition', f);
  const quests = await read('quests.en.json');
  if (!quests?.maps) return null;
  const geo = {};
  const str = {};
  const points = {}; // container spots (pinned containers)
  for (const m of quests.maps) {
    geo[m.key] = await read(`geo.${m.key}.json`);
    str[m.key] = await read(`str.${m.key}.en.json`);
    points[m.id] = await readFrom('points', `${m.id}.json`);
  }
  const db = await fs.readFile(dbFile, 'utf8').then(JSON.parse, () => null);
  return buildQuestMarkers({ quests, geo, str, points, db });
}
