// Builds data/icon-index.json from db.json + data/images (Node + sharp), plus the icons you
// taught it (data/icons/learned, see learn.js). The app calls ensureIndex() when markers
// start, so the index is made on first use and rebuilt after the files in
// data/images/ change. `npm run icons` forces a rebuild.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { imageFile } from '../imagePath.js';
import { iconRecords, fingerprint, encodeIcon, decodeIndex, INDEX_VERSION } from './iconIndex.js';
import { N } from './match.js';
import { iconDirs, learnedItemPath, fingerprintPng } from './learn.js';

const indexFile = (dataDir) => path.join(dataDir, 'icon-index.json');
const readDb = async (dataDir) => JSON.parse(await fs.readFile(path.join(dataDir, 'db.json'), 'utf8'));
const titleOf = (db, itemPath) => db.sections.items?.find((r) => new URL(r.url).pathname.replace(/\/$/, '') === itemPath)?.title;

// Learned icons are stored with image "learned/<file>".
async function learnedIcon(dataDir, db, file) {
  const itemPath = learnedItemPath(file);
  const title = itemPath && titleOf(db, itemPath);
  if (!title) return null;
  const png = await fs.readFile(path.join(iconDirs(dataDir).learned, file)).catch(() => null);
  if (!png) return null;
  return encodeIcon({ image: `learned/${file}`, items: [{ path: itemPath, title }], ...(await fingerprintPng(png)) });
}

export async function buildIndex(dataDir) {
  const db = await readDb(dataDir);
  const icons = [];
  let missing = 0;
  for (const [image, items] of iconRecords(db)) {
    const file = imageFile(path.join(dataDir, 'images'), image);
    const rgba = await sharp(file)
      .flatten({ background: '#000000' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
      .then(({ data, info }) => ({ data, width: info.width, height: info.height }))
      .catch(() => null);
    if (!rgba) {
      missing++;
      continue;
    }
    icons.push(encodeIcon({ image, items, ...fingerprint(rgba) }));
  }
  let learned = 0;
  for (const f of await fs.readdir(iconDirs(dataDir).learned).catch(() => [])) {
    const ic = await learnedIcon(dataDir, db, f);
    if (ic) {
      icons.push(ic);
      learned++;
    }
  }
  const json = { version: INDEX_VERSION, n: N, builtAt: new Date().toISOString(), icons };
  await fs.writeFile(indexFile(dataDir), JSON.stringify(json));
  return { json, icons: icons.length, learned, shared: icons.filter((i) => i.items.length > 1).length, missing };
}

// Adds one newly learned icon to the saved index without rebuilding it. Returns the index JSON.
export async function addLearned(dataDir, file) {
  // The saved index as it is (the learned folder just changed, so ensureIndex would rebuild).
  const saved = await fs.readFile(indexFile(dataDir), 'utf8').then(JSON.parse, () => null);
  const json = saved && decodeIndex(saved) ? saved : await ensureIndex(dataDir);
  if (!json) return null;
  const ic = await learnedIcon(dataDir, await readDb(dataDir), file);
  if (ic && !json.icons.some((i) => i.image === ic.image)) json.icons.push(ic);
  json.builtAt = new Date().toISOString();
  await fs.writeFile(indexFile(dataDir), JSON.stringify(json));
  return json;
}

// Drops a forgotten learned icon from the saved index without rebuilding it.
export async function removeLearned(dataDir, file) {
  const saved = await fs.readFile(indexFile(dataDir), 'utf8').then(JSON.parse, () => null);
  if (!saved || !decodeIndex(saved)) return ensureIndex(dataDir);
  saved.icons = saved.icons.filter((i) => i.image !== `learned/${file}`);
  saved.builtAt = new Date().toISOString();
  await fs.writeFile(indexFile(dataDir), JSON.stringify(saved));
  return saved;
}

const mtime = (p) => fs.stat(p).then((s) => s.mtimeMs, () => 0);

// The index as JSON, (re)built first when it is missing, from an older format, or older
// than db.json, the images folder or the learned-icons folder (adding or removing files
// changes a folder's time). Returns null when there is no db.json yet.
export async function ensureIndex(dataDir) {
  const dbTime = await mtime(path.join(dataDir, 'db.json'));
  if (!dbTime) return null;
  const json = await fs.readFile(indexFile(dataDir), 'utf8').then(JSON.parse, () => null);
  const built = json ? Date.parse(json.builtAt) || 0 : 0;
  const newest = Math.max(dbTime, await mtime(path.join(dataDir, 'images')), await mtime(iconDirs(dataDir).learned));
  const fresh = json && decodeIndex(json) && built >= newest;
  return fresh ? json : (await buildIndex(dataDir)).json;
}
