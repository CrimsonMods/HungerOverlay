// The one full-display drawing window over the game, shared by the item badges
// (controller.js) and the quest markers on the map (questOverlay.js). Both used to keep a
// transparent window of their own the size of the display; every such window holds GPU
// memory even while hidden, and the game wants that memory. The two never show at the same
// time (badges in inventory screens, quest markers on the map), so one window draws both.
//
// - Transparent, click-through, never focusable, above full-screen games, shown without
//   taking focus. Nothing in it can be clicked.
// - Each kind ('badges', 'quests') hands over what to draw; the window shows while either
//   has something, and is destroyed after IDLE_MS with nothing to draw, then made again
//   when needed.
// - suppress(true) hides it without forgetting what it shows (the game went behind another
//   window); suppress(false) shows it again straight away.
//
// BrowserWindow is passed in so the logic can be tested without Electron.
import path from 'node:path';

export const IDLE_MS = 30000;

// The display the game covers: the one whose pixel size equals the frame, else the one with
// its aspect ratio (map frames arrive scaled to 720p). With several alike (two 16:9
// monitors), the one under the mouse, since the player is using the game.
export function gameDisplay(displays, w, h, cursor) {
  const px = (d) => [Math.round(d.size.width * d.scaleFactor), Math.round(d.size.height * d.scaleFactor)];
  const exact = displays.filter((d) => px(d)[0] === w && px(d)[1] === h);
  const alike = exact.length ? exact : displays.filter((d) => Math.abs(px(d)[0] / px(d)[1] - w / h) < 0.01);
  return alike.find((d) => d.id === cursor?.id) ?? alike[0] ?? null;
}

// The IPC channel each kind is drawn on (handled in markers.js and questLayer.js).
const CHANNELS = { badges: 'markers:draw', quests: 'markers:quests' };

export function createLayer({ BrowserWindow, dir, idleMs = IDLE_MS, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let win = null;
  let idle = null;
  let suppressed = false;
  const content = { badges: null, quests: null }; // what each kind draws now; null = nothing
  let bounds = null; // display bounds of the kind that drew last

  const alive = () => win && !win.isDestroyed();
  const anything = () => Object.values(content).some(Boolean);

  function make() {
    win = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: { preload: path.join(dir, 'preload.cjs'), contextIsolation: true, sandbox: true },
    });
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.loadFile(path.join(dir, 'layer.html'));
    // Whatever arrived while it loaded.
    win.webContents.once('did-finish-load', () => {
      for (const kind of Object.keys(CHANNELS)) send(kind);
      update();
    });
    const me = win;
    win.on('closed', () => {
      if (win === me) win = null;
    });
  }

  function send(kind) {
    if (alive() && !win.webContents.isLoading()) win.webContents.send(CHANNELS[kind], content[kind]);
  }

  // Show or hide the window to match what there is to draw.
  function update() {
    clearTimer(idle);
    idle = null;
    if (anything() && !suppressed) {
      if (!alive()) make();
      else {
        const b = win.getBounds();
        if (bounds && (b.x !== bounds.x || b.y !== bounds.y || b.width !== bounds.width || b.height !== bounds.height)) win.setBounds(bounds);
      }
      if (!win.webContents.isLoading() && !win.isVisible()) win.showInactive();
      return;
    }
    if (!alive()) return;
    if (win.isVisible()) win.hide();
    // Hidden only because the game is in the background: keep it, it comes back soon.
    if (!anything()) idle = setTimer(destroy, idleMs);
  }

  function destroy() {
    clearTimer(idle);
    idle = null;
    if (alive()) win.destroy();
    win = null;
  }

  return {
    // kind: 'badges' | 'quests'; b: display bounds; payload: what that kind's script draws.
    show(kind, b, payload) {
      bounds = b;
      content[kind] = payload;
      send(kind);
      update();
    },
    hide(kind) {
      if (!content[kind]) return;
      content[kind] = null;
      send(kind);
      update();
    },
    suppress(on) {
      if (suppressed === Boolean(on)) return;
      suppressed = Boolean(on);
      update();
    },
    // Markers turned off: close it now.
    close() {
      content.badges = content.quests = null;
      destroy();
    },
    // The mouse, in the window's own coordinates, for hover labels (the window never gets mouse events).
    cursor(p) {
      if (alive() && !win.webContents.isLoading()) win.webContents.send('markers:cursor', p);
    },
    exists: () => Boolean(alive()),
  };
}
