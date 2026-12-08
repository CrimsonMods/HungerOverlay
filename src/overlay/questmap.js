// Map tab: the site's map picture with markers for your pinned/tracked quests, numbered and
// coloured like the site's Quest Tracker. Data comes from src/questMarkers.js (main process).
// Wheel zooms around the cursor, drag pans.
import { markersFor, activeQuests } from '../questMarkers.js';

// Same palette the site uses for tracked quests.
export const PALETTE = ['#e9745e', '#5ec5e9', '#7ed957', '#c77dff', '#ff9f43', '#4ecca3', '#f4c542', '#f06292', '#a1887f', '#26c6da'];
const CHANCES = [0, 0.05, 0.1, 0.25];

let view = { map: null, minChance: 0.1, zoom: 1, x: 0, y: 0 };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') for (const [sk, sv] of Object.entries(v)) el.style.setProperty(sk.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), sv);
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== '').map((k) => (k instanceof Node ? k : String(k))));
  return el;
}

const pct = (c) => `${(c * 100).toFixed(c < 0.1 ? 1 : 0)} %`;

// box: container element. data: buildQuestMarkers() output or null.
// pinned: quest slugs in display order; done: Set of finished quest slugs.
export function renderQuestMap(box, { data, pinned, done }) {
  if (!data) {
    box.replaceChildren(h('p', { class: 'muted' }, 'No quest markers yet. In My progress, open the import window and visit each map in the site\'s Quest Tracker.'));
    return;
  }
  const numbered = activeQuests(data, { pinned, done: [...done] });
  const withMarkers = data.maps.filter((m) => numbered.some((q) => data.markers[m.slug]?.[q.slug]?.length));
  if (!view.map || !data.maps.some((m) => m.slug === view.map)) {
    view.map = [...withMarkers].sort((a, b) => count(b) - count(a))[0]?.slug ?? data.maps[0]?.slug;
  }
  function count(m) {
    return numbered.filter((q) => data.markers[m.slug]?.[q.slug]?.length).length;
  }
  const map = data.maps.find((m) => m.slug === view.map);

  const select = h('select', { onchange: (e) => { view = { ...view, map: e.target.value, zoom: 1, x: 0, y: 0 }; renderQuestMap(box, { data, pinned, done }); } },
    ...data.maps.map((m) => h('option', { value: m.slug, selected: m.slug === view.map ? '' : null }, `${m.name}${count(m) ? ` · ${count(m)}` : ''}`)));
  const chance = h('select', { title: 'Hide drops below this chance', onchange: (e) => { view.minChance = Number(e.target.value); renderQuestMap(box, { data, pinned, done }); } },
    ...CHANCES.map((c) => h('option', { value: c, selected: c === view.minChance ? '' : null }, c ? `Chance ≥ ${pct(c)}` : 'Any chance')));

  const legend = h('ol', { class: 'qm-legend' }, ...numbered.map(({ slug, n }) => {
    const here = data.markers[view.map]?.[slug]?.length;
    return h('li', { class: here ? null : 'qm-away' },
      h('span', { class: 'qm-dot', style: { background: PALETTE[(n - 1) % PALETTE.length] } }, n),
      data.quests[slug].title,
      here ? null : h('span', { class: 'muted' }, data.quests[slug].maps.length ? ` · ${data.quests[slug].maps.join(', ').replace(/-/g, ' ')}` : ' · no map spots'));
  }));

  const stage = h('div', { class: 'qm-stage' });
  const layer = h('div', { class: 'qm-layer' });
  if (map?.image) layer.append(h('img', { class: 'qm-img', src: `hoimg://local/?p=${encodeURIComponent(map.image)}`, alt: '', draggable: 'false', onerror: (e) => { e.target.replaceWith(h('div', { class: 'qm-noimg muted' }, 'Map picture missing from data/images/')); } }));
  for (const g of markersFor(data, view.map, numbered, { minChance: view.minChance })) {
    const q = data.quests[g.quest];
    const label = (o) => q.objectives.find((x) => x.okey === o)?.label;
    const lines = [...new Set(g.spots.map((s) => `${s.source ?? s.how}${s.chance != null ? ` (${pct(s.chance)})` : ''}`))];
    const title = `${g.n}. ${q.title}\n${label(g.spots[0].okey) ?? ''}\n${g.spots.length > 1 ? `${g.spots.length} spots: ` : ''}${lines.join(', ')}`.replace(/\n\n/, '\n');
    layer.append(h('div', {
      class: `qm-mk ${g.how === 'placed' ? 'qm-dia' : ''}`,
      title,
      style: { left: `${(g.x / map.w) * 100}%`, top: `${(g.y / map.h) * 100}%`, '--c': PALETTE[(g.n - 1) % PALETTE.length] },
    }, h('b', {}, g.n), g.spots.length > 1 ? h('i', {}, g.spots.length) : null));
  }
  stage.append(layer);

  const apply = () => {
    layer.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    layer.style.setProperty('--z', view.zoom);
  };
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const z = Math.min(8, Math.max(1, view.zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
    view.x = px - ((px - view.x) * z) / view.zoom;
    view.y = py - ((py - view.y) * z) / view.zoom;
    view.zoom = z;
    if (z === 1) view.x = view.y = 0;
    apply();
  }, { passive: false });
  stage.addEventListener('pointerdown', (e) => {
    const sx = e.clientX - view.x, sy = e.clientY - view.y;
    stage.setPointerCapture(e.pointerId);
    const move = (ev) => { view.x = ev.clientX - sx; view.y = ev.clientY - sy; apply(); };
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', () => stage.removeEventListener('pointermove', move), { once: true });
  });
  apply();

  box.replaceChildren(
    h('div', { class: 'qm-tools' }, select, chance),
    stage,
    numbered.length ? legend : h('p', { class: 'muted' }, 'Pin or track quests (My progress) to see them here.'),
  );
}
