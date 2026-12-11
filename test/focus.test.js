import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanDue, BACKGROUND_MS } from '../src/markers/focus.js';
import { parseWatchLine } from '../src/journal/keys.js';
import { createLayer, gameDisplay } from '../src/markers/layer.js';

test('scanDue: every frame in front, about one a second behind', () => {
  assert.equal(scanDue(100, 90, true), true);
  assert.equal(scanDue(1000, 700, false), false);
  assert.equal(scanDue(1000, 1000 - BACKGROUND_MS, false), true);
  // A frame arriving a little early still counts (3 fps frames don't land on the second).
  assert.equal(scanDue(1000, 1000 - BACKGROUND_MS + 30, false), true);
  // 3 fps behind the game: 1 of 3 frames scanned (9 frames, 0 to 2.7 s).
  let last = -Infinity, scanned = 0;
  for (let t = 0; t < 2997; t += 333) if (scanDue(t, last, false)) (last = t), scanned++;
  assert.equal(scanned, 3);
});

test('parseWatchLine', () => {
  assert.deepEqual(parseWatchLine('key'), { key: true });
  assert.deepEqual(parseWatchLine('focus game\r'), { focus: true });
  assert.deepEqual(parseWatchLine(' focus other'), { focus: false });
  assert.equal(parseWatchLine('Exception: boom'), null);
  assert.equal(parseWatchLine(''), null);
});

// A stand-in for Electron's BrowserWindow that records what the layer does to it.
function fakeElectron() {
  const made = [];
  class FakeWindow {
    constructor(opts) {
      this.opts = opts;
      this.visible = false;
      this.destroyed = false;
      this.loading = true;
      this.sent = [];
      this.handlers = {};
      this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
      const self = this;
      this.webContents = {
        isLoading: () => self.loading,
        send: (ch, d) => self.sent.push([ch, d]),
        once: (ev, cb) => (self.handlers[ev] = cb),
      };
      made.push(this);
    }
    setIgnoreMouseEvents(on) { this.ignoreMouse = on; }
    setAlwaysOnTop(on, level) { this.level = level; }
    loadFile(f) { this.file = f; }
    on(ev, cb) { this.handlers[ev] = cb; }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    showInactive() { this.visible = true; }
    hide() { this.visible = false; }
    getBounds() { return this.bounds; }
    setBounds(b) { this.bounds = b; }
    destroy() { this.destroyed = true; this.handlers.closed?.(); }
    finishLoad() { this.loading = false; this.handlers['did-finish-load']?.(); }
  }
  return { FakeWindow, made };
}

function fakeTimers() {
  let next = 1;
  const timers = new Map();
  return {
    setTimer: (fn, ms) => (timers.set(next, { fn, ms }), next++),
    clearTimer: (id) => timers.delete(id),
    pending: () => [...timers.values()],
    fire() {
      const all = [...timers.entries()];
      timers.clear();
      for (const [, t] of all) t.fn();
    },
  };
}

const B = { x: 0, y: 0, width: 2560, height: 1440 };

test('layer: one click-through window for both kinds, shown without focus', () => {
  const { FakeWindow, made } = fakeElectron();
  const t = fakeTimers();
  const layer = createLayer({ BrowserWindow: FakeWindow, dir: '/x', setTimer: t.setTimer, clearTimer: t.clearTimer });
  layer.show('badges', B, { frame: 1 });
  assert.equal(made.length, 1);
  const w = made[0];
  assert.equal(w.opts.focusable, false);
  assert.equal(w.opts.transparent, true);
  assert.equal(w.ignoreMouse, true);
  assert.equal(w.level, 'screen-saver');
  assert.match(w.file.replace(/\\/g, '/'), /\/layer\.html$/);
  assert.equal(w.visible, false); // still loading
  w.finishLoad();
  assert.equal(w.visible, true);
  assert.deepEqual(w.sent, [['markers:draw', { frame: 1 }], ['markers:quests', null]]);
  // Quest markers on the map use the same window.
  layer.hide('badges');
  layer.show('quests', B, { marks: [1] });
  assert.equal(made.length, 1);
  assert.equal(w.visible, true);
  assert.deepEqual(w.sent.slice(-2), [['markers:draw', null], ['markers:quests', { marks: [1] }]]);
});

test('layer: destroyed after the idle time with nothing to draw, made again on demand', () => {
  const { FakeWindow, made } = fakeElectron();
  const t = fakeTimers();
  const layer = createLayer({ BrowserWindow: FakeWindow, dir: '/x', idleMs: 30000, setTimer: t.setTimer, clearTimer: t.clearTimer });
  layer.show('badges', B, { frame: 1 });
  made[0].finishLoad();
  layer.hide('badges');
  assert.equal(made[0].visible, false);
  assert.deepEqual(t.pending().map((p) => p.ms), [30000]);
  // Something to draw before the timer fires: same window, timer cancelled.
  layer.show('quests', B, { marks: [1] });
  assert.equal(t.pending().length, 0);
  assert.equal(made[0].visible, true);
  layer.hide('quests');
  t.fire();
  assert.equal(made[0].destroyed, true);
  assert.equal(layer.exists(), false);
  layer.show('badges', B, { frame: 2 });
  assert.equal(made.length, 2);
  made[1].finishLoad();
  assert.equal(made[1].visible, true);
  assert.deepEqual(made[1].sent[0], ['markers:draw', { frame: 2 }]);
});

test('layer: suppressed while the game is behind, back at once, nothing forgotten', () => {
  const { FakeWindow, made } = fakeElectron();
  const t = fakeTimers();
  const layer = createLayer({ BrowserWindow: FakeWindow, dir: '/x', setTimer: t.setTimer, clearTimer: t.clearTimer });
  layer.show('badges', B, { frame: 1 });
  made[0].finishLoad();
  layer.suppress(true);
  assert.equal(made[0].visible, false);
  assert.equal(t.pending().length, 0); // still has content: not closed
  layer.show('badges', B, { frame: 2 }); // results keep coming (about once a second)
  assert.equal(made[0].visible, false);
  layer.suppress(false);
  assert.equal(made[0].visible, true);
  assert.deepEqual(made[0].sent.at(-1), ['markers:draw', { frame: 2 }]);
  // Nothing made while suppressed; made when the game is back.
  layer.close();
  assert.equal(made[0].destroyed, true);
  layer.suppress(true);
  layer.show('quests', B, { marks: [1] });
  assert.equal(made.length, 1);
  layer.suppress(false);
  assert.equal(made.length, 2);
});

test('layer: follows the display of the kind that draws', () => {
  const { FakeWindow, made } = fakeElectron();
  const t = fakeTimers();
  const layer = createLayer({ BrowserWindow: FakeWindow, dir: '/x', setTimer: t.setTimer, clearTimer: t.clearTimer });
  layer.show('badges', B, { frame: 1 });
  made[0].finishLoad();
  const other = { x: 2560, y: 0, width: 1920, height: 1080 };
  layer.show('quests', other, { marks: [1] });
  assert.deepEqual(made[0].getBounds(), other);
});

test('gameDisplay: two alike monitors pick the one under the mouse', () => {
  const left = { id: 1, size: { width: 1920, height: 1080 }, scaleFactor: 1 };
  const right = { id: 2, size: { width: 1536, height: 864 }, scaleFactor: 1.25 }; // also 1920x1080 px
  const wide = { id: 3, size: { width: 3440, height: 1440 }, scaleFactor: 1 };
  const all = [left, right, wide];
  assert.equal(gameDisplay(all, 1920, 1080, right), right); // badges: exact pixel size
  assert.equal(gameDisplay(all, 1920, 1080, wide), left); // mouse elsewhere: first alike
  assert.equal(gameDisplay(all, 1280, 720, right), right); // map: 720p frame, by aspect ratio
  assert.equal(gameDisplay(all, 1720, 720, null), wide);
  assert.equal(gameDisplay([wide], 1280, 720, null), null); // no match: caller falls back
});
