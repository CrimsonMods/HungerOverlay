// Quest marker positions are only served by the site's API, which robots.txt closes to crawlers,
// so nothing here requests them. Instead, while you browse the Quest Tracker yourself in the
// import window, the overlay keeps a copy of the responses your own page already loaded. It sends
// no requests of its own.
//
// What the Quest Tracker loads (seen in data/maps/_capture-log.json):
//   /api/expedition/v1/<build>/quests.en.json      every quest (all maps)
//   /api/expedition/v1/<build>/items.en.json       item names
//   /api/expedition/v1/<build>/geo.<Map>.json      per-map geometry (Map01, Map02, Map03, Chateau …)
//   /api/expedition/v1/<build>/str.<Map>.en.json   per-map strings
//   /api/maps/<id>/points                          points for the map on screen (1, 2, 3, 7 …)
// Each tracker page prefetches every geo/str file, but asks for points only for its own map,
// so points are what tie a numeric map id to a page slug (/quest-tracker/<slug>).

const SITE_HOST = 'hunger-companion.com';

// -> { file: 'expedition/geo.Map02.json', build } or { file: 'points/2.json', mapId: '2', slug } or null.
// currentURL is the window's address when the request was made; documentURL the request's
// document (can lag behind when the site switches pages without reloading).
export function classifyMapResponse(url, documentURL, currentURL) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.hostname !== SITE_HOST && !u.hostname.endsWith(`.${SITE_HOST}`)) return null;
  let m = u.pathname.match(/^\/api\/expedition\/v1\/([\w.-]+)\/((?:quests|items)\.[a-z]{2}|geo\.\w+|str\.\w+\.[a-z]{2})\.json$/);
  if (m) return { file: `expedition/${m[2]}.json`, build: m[1] };
  m = u.pathname.match(/^\/api\/maps\/(\d+)\/points\/?$/);
  if (m) return { file: `points/${m[1]}.json`, mapId: m[1], slug: slugFromPage(currentURL) ?? slugFromPage(documentURL) ?? (isTrackerHome(currentURL) ? 'default' : null) };
  return null;
}

export function slugFromPage(pageURL) {
  try {
    const u = new URL(pageURL);
    const m = u.pathname.match(/^\/(?:quest-tracker|maps)\/([a-z0-9-]+)\/?$/);
    return m && m[1] !== 'group' ? m[1] : null;
  } catch {
    return null;
  }
}

// /quest-tracker with no map opens the site's default map.
const isTrackerHome = (pageURL) => {
  try {
    return /^\/quest-tracker\/?$/.test(new URL(pageURL).pathname);
  } catch {
    return false;
  }
};

// Updates data/maps/index.json: build id and which map id each page slug showed.
export function mergeIndex(existing, hit, now = new Date().toISOString()) {
  const out = { build: null, maps: {}, ...existing, capturedAt: now };
  out.maps = { ...out.maps };
  if (hit.build) out.build = hit.build;
  if (hit.mapId && hit.slug && !(hit.slug === 'default' && out.maps[hit.mapId])) out.maps[hit.mapId] = hit.slug;
  return out;
}
