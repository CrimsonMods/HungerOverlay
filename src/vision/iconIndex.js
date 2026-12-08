// Icon index: one fingerprint per distinct item icon in data/images, built by
// `npm run icons` (Node + sharp) and loaded by the offline recogniser and the live scanner.
//
// Stored as data/icon-index.json:
//   { version, n, builtAt, icons: [{ image, items: [{ path, title }], vec: b64, w: b64 }] }
// vec is N×N RGB bytes, w is N×N weight bytes (0..255).
import { N, iconWeights } from './match.js';
import { sampleBox } from './image.js';

export const INDEX_VERSION = 1;

const pathOf = (url) => new URL(url, 'https://hunger-companion.com').pathname.replace(/\/$/, '');

// Which records get matched: items with a 128 px inventory icon. 3D renders
// (/media/renders/, used for most weapons and armour) don't look like the inventory
// icon, so they are left out.
export function iconRecords(db) {
  const byImage = new Map();
  for (const r of db.sections.items ?? []) {
    if (!r.image?.startsWith('/media/items/')) continue;
    const img = r.image.replace(/[?#].*$/, '');
    if (!byImage.has(img)) byImage.set(img, []);
    byImage.get(img).push({ path: pathOf(r.url), title: r.title });
  }
  return byImage;
}

// rgba: { data, width, height } of the downloaded icon (already flattened onto its background).
export function fingerprint(rgba) {
  const vec = sampleBox(rgba, 0, 0, rgba.width, rgba.height, N);
  return { vec, w: iconWeights(vec) };
}

const b64 = (u8) => (typeof Buffer !== 'undefined' ? Buffer.from(u8).toString('base64') : btoa(String.fromCharCode(...u8)));
const unb64 = (s) => (typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export function encodeIcon({ image, items, vec, w }) {
  return {
    image,
    items,
    vec: b64(Uint8Array.from(vec, (v) => Math.round(v))),
    w: b64(Uint8Array.from(w, (v) => Math.round(v * 255))),
  };
}

export function decodeIndex(json) {
  if (json?.version !== INDEX_VERSION || json.n !== N) return null;
  return {
    ...json,
    icons: json.icons.map((ic) => ({
      ...ic,
      vec: Float32Array.from(unb64(ic.vec)),
      w: Float32Array.from(unb64(ic.w), (v) => v / 255),
    })),
  };
}
