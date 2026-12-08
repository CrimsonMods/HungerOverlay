// Where the overlay keeps data/. From source it is the repo's own data/. A packaged build ships the
// game data read-only (resources/data) and works in a writable copy under userData, so progress,
// learned icons and map captures survive between runs (and the portable exe's temp extraction).
import fs from 'node:fs/promises';
import path from 'node:path';

const STAMP = '.seed-version';

// Copies every bundled file into `target` on first run and whenever `version` changes, so a new
// release brings its new game data. Returns whether it copied. Files only the user has (progress.json, learned icons,
// captures) are never removed.
export async function seedData(bundled, target, version) {
  const stampFile = path.join(target, STAMP);
  const last = await fs.readFile(stampFile, 'utf8').catch(() => null);
  if (last?.trim() === version) return false;
  await fs.cp(bundled, target, { recursive: true, force: true });
  await fs.writeFile(stampFile, version);
  return true;
}
