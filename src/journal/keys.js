// One watcher process (src/journal/keywatch.ps1) for both things that need to know about the
// game window without touching it: the Journal key (J by default, without taking it from the
// game) and whether the game is the window in front (the in-game markers). Windows only.
// It runs only while one of them is wanted, is restarted with the new settings when either
// changes, and is restarted if it dies.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'keywatch.ps1');

// 'J' -> 0x4A. Letters and digits only: those map straight to virtual-key codes.
export function virtualKey(key) {
  const k = String(key ?? '').trim().toUpperCase();
  return /^[A-Z0-9]$/.test(k) ? k.charCodeAt(0) : null;
}

// A line from the watcher: { key: true }, { focus: true|false } or null.
export function parseWatchLine(line) {
  const l = String(line ?? '').trim();
  if (l === 'key') return { key: true };
  if (l === 'focus game') return { focus: true };
  if (l === 'focus other') return { focus: false };
  return null;
}

// title(): the game window's title (read each time the watcher starts).
export function createInputWatch({ title }) {
  let key = null; // { vk, onPress, onError }
  let onFocus = null;
  let child = null, restarts = 0, timer = null, pending = false;

  const wanted = () => process.platform === 'win32' && Boolean(key || onFocus);
  const error = (m) => (key?.onError ?? ((x) => console.warn('[watcher]', x)))(m);

  function kill() {
    clearTimeout(timer);
    timer = null;
    const c = child;
    child = null;
    if (c) {
      c.removeAllListeners('exit');
      c.kill();
    }
  }

  function start() {
    if (!wanted()) return;
    const c = (child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT,
      '-Vk', String(key?.vk ?? 0), '-Title', title(), '-ParentPid', String(process.pid), '-Focus', onFocus ? '1' : '0'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }));
    readline.createInterface({ input: c.stdout }).on('line', (l) => {
      if (child !== c) return;
      restarts = 0;
      const m = parseWatchLine(l);
      if (m?.key) key?.onPress();
      if (m && 'focus' in m) onFocus?.(m.focus);
    });
    let err = '';
    c.stderr.on('data', (d) => (err += d).length > 4000 && (err = err.slice(-4000)));
    c.on('error', (e) => error(e.message));
    c.on('exit', () => {
      if (child !== c) return;
      child = null;
      if (err.trim()) error(err.trim().split('\n')[0]);
      // Back off if it keeps dying; give up after a few tries. Without a watcher nobody says
      // when the game is in front, so assume it is (full scanning, layer shown).
      if (++restarts <= 5) timer = setTimeout(start, 2000 * restarts);
      else onFocus?.(true);
    });
  }

  // Both settings usually change together (markers on at startup, Journal applied next):
  // restart once for both.
  function restart() {
    if (pending) return;
    pending = true;
    setImmediate(() => {
      pending = false;
      kill();
      restarts = 0;
      start();
    });
  }

  return {
    // Journal key: { key: 'J', onPress, onError } or null to stop watching it.
    setKey(k) {
      const vk = virtualKey(k?.key);
      const same = (key?.vk ?? null) === vk;
      key = vk ? { vk, onPress: k.onPress, onError: k.onError } : null;
      if (!same) restart();
    },
    // cb(inFront) on each change, or null to stop watching focus.
    setFocus(cb) {
      if (Boolean(cb) === Boolean(onFocus)) {
        onFocus = cb; // same process serves; no restart needed
        return;
      }
      onFocus = cb;
      restart();
    },
    stop() {
      key = null;
      onFocus = null;
      kill();
    },
  };
}
