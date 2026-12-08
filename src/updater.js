// Self-update for the portable exe from GitHub Releases. electron-updater only handles the NSIS
// installer, so this does the portable case itself:
//   1. ask the GitHub API for the latest release (prereleases are skipped by /releases/latest),
//   2. download its *-portable.exe next to the running one as <exe>.new, checking size and sha256,
//   3. on quit (or "Restart now"), rename the running exe to <exe>.old and <exe>.new into its place.
//      Windows lets a running exe be renamed, just not deleted; the .old is removed on the next start.
// User data lives under userData (src/dataDir.js), so replacing the exe loses nothing, and the new
// version reseeds the shipped game data on its first run.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const CHECK_EVERY = 6 * 60 * 60 * 1000; // well under GitHub's 60 unauthenticated calls/hour
const FIRST_CHECK = 30 * 1000; // let the overlay settle first

// '1.2.3' or 'v1.2.3-beta.1' -> comparable parts; null if not semver.
function parse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v ?? '').trim());
  return m ? { nums: [+m[1], +m[2], +m[3]], pre: m[4] ?? null } : null;
}

// >0 when a is newer than b. A release beats its own prereleases (1.0.0 > 1.0.0-beta).
export function compareVersions(a, b) {
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] - pb.nums[i];
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre, 'en', { numeric: true });
}

// The update a GitHub release offers over `current`, or null.
export function pickUpdate(release, current) {
  if (!release || release.draft || release.prerelease) return null;
  const version = String(release.tag_name ?? '').replace(/^v/, '');
  if (!parse(version) || compareVersions(version, current) <= 0) return null;
  const asset = (release.assets ?? []).find((a) => /-portable\.exe$/i.test(a.name));
  if (!asset?.browser_download_url) return null;
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest ?? '')?.[1]?.toLowerCase() ?? null;
  return { version, url: asset.browser_download_url, size: asset.size ?? null, sha256, page: release.html_url ?? null };
}

export async function fetchLatest(repo, { fetch = globalThis.fetch } = {}) {
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'HungerOverlay-updater' },
  });
  if (res.status === 404) return null; // no releases yet
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
}

// Streams `update.url` to `dest`, refusing it unless size and sha256 (when GitHub gave them) match.
export async function download(update, dest, { fetch = globalThis.fetch, onProgress = () => {} } = {}) {
  const part = `${dest}.part`;
  const res = await fetch(update.url, { headers: { 'User-Agent': 'HungerOverlay-updater' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = update.size ?? (Number(res.headers.get('content-length')) || null);
  const hash = crypto.createHash('sha256');
  let got = 0;
  const meter = new Transform({
    transform(chunk, _enc, done) {
      hash.update(chunk);
      got += chunk.length;
      if (total) onProgress(got / total);
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(part));
    if (update.size != null && got !== update.size) throw new Error(`Download was ${got} bytes, expected ${update.size}`);
    if (update.sha256 && hash.digest('hex') !== update.sha256) throw new Error('Download checksum did not match');
    await fsp.rename(part, dest);
  } catch (err) {
    await fsp.rm(part, { force: true });
    throw err;
  }
}

// Puts `fresh` where `exe` is. Synchronous so it can run while the app quits. Puts the old exe
// back if the second rename fails.
export function swapExe(exe, fresh) {
  const old = `${exe}.old`;
  fs.rmSync(old, { force: true });
  fs.renameSync(exe, old);
  try {
    fs.renameSync(fresh, exe);
  } catch (err) {
    fs.renameSync(old, exe);
    throw err;
  }
}

// Leftovers from an earlier update: the replaced exe and any half-finished download.
export async function cleanup(exe) {
  await Promise.all([`${exe}.old`, `${exe}.new.part`].map((f) => fsp.rm(f, { force: true }).catch(() => {})));
}

// The running updater. `exe` is the portable exe's own path (PORTABLE_EXECUTABLE_FILE); without
// one (running from source, or an unpacked build) it only reports that updates are off.
export function createUpdater({ repo, current, exe, enabled, notify, fetch = globalThis.fetch, spawn, quit }) {
  const fresh = exe ? `${exe}.new` : null;
  let state = { status: exe ? 'idle' : 'unsupported', current };
  let pending = null; // the update downloaded to `fresh`
  let timer = null;
  let busy = null;

  const set = (patch) => {
    state = { ...state, ...patch, at: Date.now() };
    notify?.(state);
  };

  async function run() {
    set({ status: 'checking', error: null });
    const update = pickUpdate(await fetchLatest(repo, { fetch }), current);
    if (!update) return set({ status: 'current', version: null });
    if (pending?.version === update.version) return set({ status: 'ready', version: update.version });
    set({ status: 'downloading', version: update.version, progress: 0, page: update.page });
    let last = 0;
    await download(update, fresh, {
      fetch,
      onProgress: (p) => {
        if (p - last >= 0.05) set({ progress: (last = p) });
      },
    });
    pending = update;
    set({ status: 'ready', progress: 1 });
  }

  function check() {
    if (!exe) return Promise.resolve(state);
    busy ??= run()
      .catch((err) => set({ status: 'error', error: err.message }))
      .finally(() => (busy = null));
    return busy.then(() => state);
  }

  function schedule() {
    clearTimeout(timer);
    clearInterval(timer);
    if (!exe || !enabled()) return;
    timer = setTimeout(() => {
      check();
      timer = setInterval(check, CHECK_EVERY);
    }, FIRST_CHECK);
  }

  // Called while quitting: swap in a downloaded update so the next launch is the new version.
  function applyOnQuit() {
    if (!pending) return false;
    try {
      swapExe(exe, fresh);
      pending = null;
      return true;
    } catch {
      return false; // keep running the old one; the download is retried next time
    }
  }

  return {
    state: () => state,
    start: () => {
      if (exe) cleanup(exe);
      schedule();
    },
    reschedule: schedule,
    check,
    applyOnQuit,
    // Swap now and launch the new exe, then quit this one.
    restart() {
      if (!applyOnQuit()) return false;
      spawn(exe);
      quit();
      return true;
    },
    stop: () => {
      clearTimeout(timer);
      clearInterval(timer);
    },
  };
}
