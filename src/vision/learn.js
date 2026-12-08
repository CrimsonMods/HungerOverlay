// Teaching icons the site has no usable picture for (Node + sharp, main process and CLI).
//
// data/icons/inbox/    crops of cells the recogniser couldn't name, collected while you play
//                      (and by `npm run recognise`), waiting for you to name them
// data/icons/learned/  named crops: <item-slug>--<time>.png; added to the icon index
// data/icons/ignored/  crops you marked "not an item" (empty-slot silhouettes and the like)
//
// A crop is not kept when it looks like one already in any of the three folders, so the
// inbox gets each unknown thing once, not once per frame.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { fingerprint } from './iconIndex.js';
import { score } from './match.js';

export const SAME = 0.93; // fingerprints at least this alike are the same icon
const INBOX_MAX = 400;

export const iconDirs = (dataDir) => {
  const root = path.join(dataDir, 'icons');
  return { root, inbox: path.join(root, 'inbox'), learned: path.join(root, 'learned'), ignored: path.join(root, 'ignored') };
};

export const slugOf = (itemPath) => itemPath.replace(/^\/items\//, '');
export const learnedFile = (itemPath, now = Date.now()) => `${slugOf(itemPath)}--${now}.png`;
// "rye--1733612345678.png" -> "/items/rye"
export const learnedItemPath = (file) => {
  const m = file.match(/^([a-z0-9-]+)--\d+\.png$/);
  return m ? `/items/${m[1]}` : null;
};
const SAFE = /^[a-z0-9-]+\.png$/;

export async function fingerprintPng(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return fingerprint({ data, width: info.width, height: info.height });
}

const pngs = (dir) => fs.readdir(dir).then((f) => f.filter((n) => n.endsWith('.png')).sort(), () => []);

export function createLearnStore(dataDir) {
  const dirs = iconDirs(dataDir);
  let prints = null; // Map "<folder>/<file>" -> fingerprint

  async function load() {
    if (prints) return prints;
    prints = new Map();
    for (const folder of ['inbox', 'learned', 'ignored']) {
      for (const f of await pngs(dirs[folder])) {
        const fp = await fs.readFile(path.join(dirs[folder], f)).then(fingerprintPng, () => null);
        if (fp) prints.set(`${folder}/${f}`, fp);
      }
    }
    return prints;
  }

  const known = (fp, all) => [...all.values()].some((k) => score(fp.vec, k.vec, k.w) >= SAME || score(k.vec, fp.vec, fp.w) >= SAME);

  // Keeps a crop of an unrecognised cell unless it's a repeat. Returns the file name or null.
  let queue = Promise.resolve();
  function addUnknown(png) {
    const job = queue.then(async () => {
      const all = await load();
      if ([...all.keys()].filter((k) => k.startsWith('inbox/')).length >= INBOX_MAX) return null;
      const fp = await fingerprintPng(png);
      if (known(fp, all)) return null;
      await fs.mkdir(dirs.inbox, { recursive: true });
      const file = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`;
      await fs.writeFile(path.join(dirs.inbox, file), png);
      all.set(`inbox/${file}`, fp);
      return file;
    });
    queue = job.catch(() => null);
    return job;
  }

  async function move(file, folder, name) {
    if (!SAFE.test(file)) throw new Error('bad file name');
    const all = await load();
    await fs.mkdir(dirs[folder], { recursive: true });
    await fs.rename(path.join(dirs.inbox, file), path.join(dirs[folder], name));
    const fp = all.get(`inbox/${file}`);
    all.delete(`inbox/${file}`);
    if (fp) all.set(`${folder}/${name}`, fp);
    return name;
  }

  return {
    dirs,
    addUnknown,
    inbox: () => pngs(dirs.inbox),
    learned: () => pngs(dirs.learned),
    // Name an inbox crop: it moves to learned/ and is returned as the learned file name.
    label: (file, itemPath) => move(file, 'learned', learnedFile(itemPath)),
    ignore: (file) => move(file, 'ignored', file),
    // Forget a learned crop (a wrong name): it goes back to the inbox.
    async unlearn(file) {
      if (!learnedItemPath(file)) throw new Error('bad file name');
      const all = await load();
      const back = `${Date.now()}-back.png`;
      await fs.mkdir(dirs.inbox, { recursive: true });
      await fs.rename(path.join(dirs.learned, file), path.join(dirs.inbox, back));
      const fp = all.get(`learned/${file}`);
      all.delete(`learned/${file}`);
      if (fp) all.set(`inbox/${back}`, fp);
    },
  };
}
