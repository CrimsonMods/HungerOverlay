// Quest markers from the Quest Tracker files captured in data/maps/raw (see src/mapCapture.js).
//
// quests.en.json: maps (key, id, slug, size, image) and every quest with its objectives.
// geo.<Map>.json:
//   obj["<quest-slug>|<target>"] = [[x, y, how, chance‰, label, pointId, hash, z, extra], …]
//     every spot where that objective can be done: a container that can drop the item,
//     a placed item, a gathering node or an objective location. x/y are map-image pixels.
//     how: 0 objective, 1 container, 2 gathering, 3 placed item. chance is in tenths of a
//     percent (99 = 9.9 %), null when it always counts.
//   pl["Quest.Giver.Id"] = [[x, y, label, _, hash], …]   places a quest sends you to.
// str.<Map>.en.json: s[label] is the display name for those label indexes.
// Pure (no Node APIs): the overlay page imports markersFor too. Loading is in questMarkersLoad.js.

const HOW = ['objective', 'container', 'gather', 'placed'];

// files: { quests, geo: { [mapKey]: geo }, str: { [mapKey]: str } } (parsed JSON).
export function buildQuestMarkers(files) {
  const q = files.quests;
  const maps = q.maps.map((m) => ({ key: m.key, id: m.id, slug: m.slug, name: m.name, w: m.w, h: m.h, image: m.image?.replace(/\?.*$/, '') ?? null }));
  const quests = {};
  const slugById = {};
  for (const [id, x] of Object.entries(q.quests)) {
    slugById[id] = x.slug;
    quests[x.slug] = {
      id,
      title: x.title,
      giver: x.giver,
      kind: x.kind,
      maps: (x.maps ?? []).map((k) => maps.find((m) => m.key === k)?.slug).filter(Boolean),
      objectives: (x.objectives ?? []).map((o) => ({ okey: o.okey, label: o.label, type: o.type, count: o.count, optional: Boolean(o.optional) })),
    };
  }

  const markers = {};
  for (const m of maps) {
    const geo = files.geo?.[m.key];
    if (!geo) continue;
    const names = files.str?.[m.key]?.s ?? geo.s ?? [];
    const byQuest = (markers[m.slug] = {});
    const seen = new Set();
    const add = (questSlug, mk) => {
      const k = `${questSlug}|${mk.okey}|${mk.x}|${mk.y}`;
      if (seen.has(k)) return;
      seen.add(k);
      (byQuest[questSlug] ??= []).push(mk);
    };
    for (const [okey, spots] of Object.entries(geo.obj ?? {})) {
      const questSlug = okey.split('|')[0];
      for (const t of spots) {
        add(questSlug, {
          okey,
          x: t[0],
          y: t[1],
          how: HOW[t[2]] ?? 'objective',
          chance: typeof t[3] === 'number' && t[2] !== 0 ? t[3] / 1000 : null,
          source: names[t[4]] ?? null,
        });
      }
    }
    for (const [questId, spots] of Object.entries(geo.pl ?? {})) {
      const questSlug = slugById[questId];
      if (!questSlug) continue;
      for (const t of spots) add(questSlug, { okey: null, x: t[0], y: t[1], how: 'place', chance: null, source: names[t[2]] ?? null });
    }
  }
  return { build: q.pack_version ?? null, maps, quests, markers };
}

// Markers worth drawing for some quests on one map: drops below minChance are left out
// (like the site's "Chance ≥ 10 %"), and spots closer than `radius` map pixels are merged
// into one marker with a count. quests: [{ slug, n }] where n is the number shown on it.
export function markersFor(data, mapSlug, quests, { minChance = 0.1, radius = 120 } = {}) {
  const out = [];
  for (const { slug, n } of quests) {
    const spots = (data?.markers?.[mapSlug]?.[slug] ?? []).filter((m) => m.chance === null || m.chance >= minChance);
    const groups = [];
    for (const s of spots) {
      const g = groups.find((c) => c.how === s.how && Math.hypot(c.x - s.x, c.y - s.y) <= radius);
      if (g) {
        g.spots.push(s);
        g.x = g.spots.reduce((a, p) => a + p.x, 0) / g.spots.length;
        g.y = g.spots.reduce((a, p) => a + p.y, 0) / g.spots.length;
      } else groups.push({ quest: slug, n, how: s.how, x: s.x, y: s.y, spots: [s] });
    }
    out.push(...groups);
  }
  return out;
}

// The quests that get markers, numbered like the site's tracker: your pins first, then the
// quests you track on the site, without duplicates, finished or unknown ones.
// Used by the Map tab and by the markers over the in-game map, so both number alike.
export function activeQuests(data, { pinned = [], tracked = [], done = [] } = {}) {
  const d = new Set(done);
  return [...new Set([...pinned, ...tracked])].filter((s) => data?.quests?.[s] && !d.has(s)).map((slug, i) => ({ slug, n: i + 1 }));
}
