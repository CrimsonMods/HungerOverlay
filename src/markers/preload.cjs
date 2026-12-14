// Bridge for the two marker windows (capture.html, layer.html). Nothing here can reach
// the game: the capture window only receives the id of a window to capture.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hoMarkers', {
  // capture window
  getIndex: () => ipcRenderer.invoke('markers:index'),
  onSource: (cb) => ipcRenderer.on('markers:source', (_e, id) => cb(id)),
  sendResult: (res) => ipcRenderer.send('markers:result', res),
  sendError: (msg) => ipcRenderer.send('markers:capture-error', String(msg)),
  sendEnded: (info) => ipcRenderer.send('markers:ended', { frames: Boolean(info?.frames) }),
  sendLive: () => ipcRenderer.send('markers:live'),
  // Frames stopped on a stream that had them (game minimised): the stream stays open.
  sendStalled: () => ipcRenderer.send('markers:stalled'),
  // Whether the game is the window in front (scan less while it isn't).
  onFocus: (cb) => ipcRenderer.on('markers:focus', (_e, on) => cb(Boolean(on))),
  // Journal sync asks for one whole frame of the same stream (no second capture).
  onGrab: (cb) => ipcRenderer.on('markers:grab', (_e, id) => cb(id)),
  sendFrame: (id, frame) => ipcRenderer.send('markers:frame', id, frame),
  sendStats: (s) => ipcRenderer.send('markers:stats', s),
  sendUnknown: (png) => ipcRenderer.send('markers:unknown', png),
  onCollect: (cb) => ipcRenderer.on('markers:collect', (_e, on) => cb(Boolean(on))),
  onReloadIndex: (cb) => ipcRenderer.on('markers:reload-index', () => cb()),
  getMaps: () => ipcRenderer.invoke('markers:maps'),
  sendMap: (res) => ipcRenderer.send('markers:map', res),
  // shared layer window (layer.html): item badges, and quest markers on the map
  onDraw: (cb) => ipcRenderer.on('markers:draw', (_e, d) => cb(d)),
  onQuests: (cb) => ipcRenderer.on('markers:quests', (_e, d) => cb(d)),
  onCursor: (cb) => ipcRenderer.on('markers:cursor', (_e, p) => cb(p)),
});
