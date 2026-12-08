import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { compareVersions, pickUpdate, download, swapExe, cleanup, createUpdater } from '../src/updater.js';

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const tmpdir = () => fs.mkdtemp(path.join(os.tmpdir(), 'upd-'));

function release(tag, body, extra = {}) {
  return {
    tag_name: tag,
    html_url: `https://github.com/o/r/releases/tag/${tag}`,
    assets: [
      { name: 'notes.txt', browser_download_url: 'https://x/notes.txt', size: 1 },
      { name: `HungerOverlay-${tag.slice(1)}-portable.exe`, browser_download_url: 'https://x/new.exe', size: body.length, digest: `sha256:${sha(body)}` },
    ],
    ...extra,
  };
}

// A fetch that answers the releases API with `rel` and the download with `body`.
function fakeFetch(rel, body) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    if (url.includes('api.github.com')) return rel ? new Response(JSON.stringify(rel)) : new Response('', { status: 404 });
    return new Response(body);
  };
  fn.calls = calls;
  return fn;
}

test('compareVersions orders semver, releases above their prereleases', () => {
  assert.ok(compareVersions('1.2.0', '1.1.9') > 0);
  assert.ok(compareVersions('v1.10.0', '1.9.0') > 0);
  assert.equal(compareVersions('1.0.0', 'v1.0.0'), 0);
  assert.ok(compareVersions('1.0.0', '1.0.0-beta.2') > 0);
  assert.ok(compareVersions('1.0.0-beta.10', '1.0.0-beta.2') > 0);
  assert.equal(compareVersions('junk', '1.0.0'), 0);
});

test('pickUpdate takes a newer release with a portable exe and its digest', () => {
  const body = Buffer.from('exe');
  const u = pickUpdate(release('v0.2.0', body), '0.1.0');
  assert.deepEqual(u, { version: '0.2.0', url: 'https://x/new.exe', size: 3, sha256: sha(body), page: 'https://github.com/o/r/releases/tag/v0.2.0' });
  assert.equal(pickUpdate(release('v0.1.0', body), '0.1.0'), null);
  assert.equal(pickUpdate(release('v0.2.0', body, { prerelease: true }), '0.1.0'), null);
  assert.equal(pickUpdate({ tag_name: 'v0.2.0', assets: [] }, '0.1.0'), null);
  assert.equal(pickUpdate(null, '0.1.0'), null);
});

test('download keeps a file whose size and checksum match, refuses one that does not', async () => {
  const dir = await tmpdir();
  const dest = path.join(dir, 'a.exe.new');
  const body = Buffer.from('the new exe');
  const update = { url: 'https://x/new.exe', size: body.length, sha256: sha(body) };
  const seen = [];
  await download(update, dest, { fetch: fakeFetch(null, body), onProgress: (p) => seen.push(p) });
  assert.equal(await fs.readFile(dest, 'utf8'), 'the new exe');
  assert.equal(seen.at(-1), 1);

  const bad = path.join(dir, 'b.exe.new');
  await assert.rejects(download({ ...update, sha256: sha(Buffer.from('other')) }, bad, { fetch: fakeFetch(null, body) }), /checksum/);
  await assert.rejects(download({ ...update, size: 99 }, bad, { fetch: fakeFetch(null, body) }), /expected 99/);
  assert.deepEqual((await fs.readdir(dir)).sort(), ['a.exe.new']); // no .part or bad file left
  await fs.rm(dir, { recursive: true, force: true });
});

test('swapExe puts the new exe in place and keeps the old one aside; cleanup removes it', async () => {
  const dir = await tmpdir();
  const exe = path.join(dir, 'app.exe');
  await fs.writeFile(exe, 'old');
  await fs.writeFile(`${exe}.new`, 'new');
  swapExe(exe, `${exe}.new`);
  assert.equal(await fs.readFile(exe, 'utf8'), 'new');
  assert.equal(await fs.readFile(`${exe}.old`, 'utf8'), 'old');
  await cleanup(exe);
  assert.deepEqual(await fs.readdir(dir), ['app.exe']);

  // A missing download leaves the running exe where it was.
  assert.throws(() => swapExe(exe, `${exe}.new`));
  assert.equal(await fs.readFile(exe, 'utf8'), 'new');
  await fs.rm(dir, { recursive: true, force: true });
});

test('updater downloads a newer release, applies it on quit, and restart launches the new exe', async () => {
  const dir = await tmpdir();
  const exe = path.join(dir, 'HungerOverlay.exe');
  await fs.writeFile(exe, 'v0.1.0');
  const body = Buffer.from('v0.2.0');
  const states = [];
  const launched = [];
  let quit = 0;
  const up = createUpdater({
    repo: 'o/r', current: '0.1.0', exe, enabled: () => true,
    notify: (st) => states.push(st.status), fetch: fakeFetch(release('v0.2.0', body), body),
    spawn: (p) => launched.push(p), quit: () => quit++,
  });
  const st = await up.check();
  assert.equal(st.status, 'ready');
  assert.equal(st.version, '0.2.0');
  assert.deepEqual([...new Set(states)], ['checking', 'downloading', 'ready']);
  assert.equal(await fs.readFile(`${exe}.new`, 'utf8'), 'v0.2.0');

  assert.equal(up.restart(), true);
  assert.equal(await fs.readFile(exe, 'utf8'), 'v0.2.0');
  assert.deepEqual(launched, [exe]);
  assert.equal(quit, 1);
  assert.equal(up.applyOnQuit(), false); // already applied
  await fs.rm(dir, { recursive: true, force: true });
});

test('updater reports up to date, errors, and stays off without a portable exe', async () => {
  const body = Buffer.from('x');
  const current = createUpdater({ repo: 'o/r', current: '0.2.0', exe: path.join(os.tmpdir(), 'none.exe'), enabled: () => true, fetch: fakeFetch(release('v0.2.0', body), body) });
  assert.equal((await current.check()).status, 'current');

  const failing = createUpdater({ repo: 'o/r', current: '0.1.0', exe: path.join(os.tmpdir(), 'none.exe'), enabled: () => true, fetch: async () => new Response('', { status: 403 }) });
  const st = await failing.check();
  assert.equal(st.status, 'error');
  assert.match(st.error, /403/);

  const off = createUpdater({ repo: 'o/r', current: '0.1.0', exe: null, enabled: () => true, fetch: () => assert.fail('no network') });
  assert.equal((await off.check()).status, 'unsupported');
  assert.equal(off.applyOnQuit(), false);
});
