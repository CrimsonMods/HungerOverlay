// Offline tools for the in-game markers (Node + sharp, no game access):
//
//   npm run icons                       rebuild data/icon-index.json now (the app and
//                                       recognise also build it when missing or stale)
//   npm run recognise [-- files…]       recognise screenshots (default: data/screens/*)
//
// recognise writes, per screenshot, into data/screens/out/:
//   <name>.png          the screenshot with every found cell boxed and labelled
//   <name>.matches.png  each non-empty cell next to the icon it matched, for checking by eye
// and prints a summary. Add --force to scan screenshots without the BACK button.
// Cells it can't name are also put in data/icons/inbox for the overlay's Teach tab
// (repeats are skipped); --no-collect turns that off.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { imageFile } from '../imagePath.js';
import { decodeIndex } from './iconIndex.js';
import { buildIndex, ensureIndex } from './buildIndex.js';
import { createRecogniser } from './recognise.js';
import { iconBox } from './match.js';
import { createLearnStore } from './learn.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = path.join(ROOT, 'data');
const INDEX = path.join(DATA, 'icon-index.json');

async function loadRgba(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const COLOR = { item: '#3ddc84', shared: '#f5c542', unknown: '#ff4d4d', empty: '#666666' };
const label = (c) => (c.status === 'empty' ? '' : c.status === 'unknown' ? `? ${c.items?.[0]?.title ?? ''}` : c.items.length > 1 ? `${c.items[0].title} +${c.items.length - 1}` : c.items[0].title);

async function annotate(file, frame, res, outDir) {
  const name = path.basename(file, path.extname(file));
  const fs_ = Math.round(frame.height / 90);
  const svg = `<svg width="${frame.width}" height="${frame.height}" xmlns="http://www.w3.org/2000/svg">${res.cells
    .map((c) => {
      const col = COLOR[c.status];
      const t = label(c);
      const sc = c.score != null ? ` ${c.score.toFixed(2)}` : '';
      return `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="none" stroke="${col}" stroke-width="3"/>` +
        (t ? `<rect x="${c.x}" y="${c.y + c.h - fs_ * 2.4}" width="${c.w}" height="${fs_ * 2.4}" fill="#000" opacity="0.75"/>` +
          `<text x="${c.x + 3}" y="${c.y + c.h - fs_ * 1.3}" font-size="${fs_}" font-family="Arial" fill="${col}">${esc(t.slice(0, 16))}</text>` +
          `<text x="${c.x + 3}" y="${c.y + c.h - fs_ * 0.2}" font-size="${fs_}" font-family="Arial" fill="#ccc">${esc(sc)}</text>` : '');
    })
    .join('')}</svg>`;
  await sharp(file).composite([{ input: Buffer.from(svg) }]).png().toFile(path.join(outDir, `${name}.png`));

  // Contact sheet: cell crop | matched icon | title, score.
  const rows = res.cells.filter((c) => c.status !== 'empty');
  if (!rows.length) return;
  const T = 96, W = 560;
  const parts = [];
  for (const [i, c] of rows.entries()) {
    const crop = await sharp(file).extract({ left: c.x, top: c.y, width: c.w, height: c.h }).resize(c.wide ? T * 2 : T, T, { fit: 'contain', background: '#000' }).png().toBuffer();
    parts.push({ input: crop, left: 4, top: i * (T + 4) + 4 });
    const src = c.image.startsWith('learned/') ? path.join(DATA, 'icons', c.image) : imageFile(path.join(DATA, 'images'), c.image);
    const icon = await fs.readFile(src).catch(() => null);
    if (icon) parts.push({ input: await sharp(icon).resize(T, T).png().toBuffer(), left: T * 2 + 12, top: i * (T + 4) + 4 });
  }
  const H = rows.length * (T + 4) + 4;
  const text = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${rows
    .map((c, i) => `<text x="${T * 3 + 20}" y="${i * (T + 4) + 40}" font-size="15" font-family="Arial" fill="${COLOR[c.status]}">${esc(label(c).slice(0, 34))}</text>` +
      `<text x="${T * 3 + 20}" y="${i * (T + 4) + 62}" font-size="13" font-family="Arial" fill="#aaa">${c.status} · score ${c.score.toFixed(3)} · margin ${c.margin.toFixed(3)}</text>`)
    .join('')}</svg>`;
  parts.push({ input: Buffer.from(text), left: 0, top: 0 });
  await sharp({ create: { width: W, height: H, channels: 3, background: '#111' } }).composite(parts).png().toFile(path.join(outDir, `${name}.matches.png`));
}

async function recogniseFiles(args) {
  const force = args.includes('--force');
  const learn = args.includes('--no-collect') ? null : createLearnStore(DATA);
  let collected = 0;
  let files = args.filter((a) => !a.startsWith('--'));
  const screens = path.join(DATA, 'screens');
  if (!files.length) files = (await fs.readdir(screens)).filter((f) => /\.(png|jpe?g)$/i.test(f)).map((f) => path.join(screens, f));
  const index = decodeIndex(await ensureIndex(DATA));
  if (!index) throw new Error('No data/db.json yet.');
  const outDir = path.join(screens, 'out');
  await fs.mkdir(outDir, { recursive: true });
  const report = [];
  for (const file of files) {
    const frame = await loadRgba(file);
    const recognise = createRecogniser(index); // fresh cache: time the cold path
    const t = performance.now();
    const res = recognise(frame, { force });
    const ms = performance.now() - t;
    const count = (s) => res.cells.filter((c) => c.status === s).length;
    const line = { file: path.basename(file), menu: res.open, cells: res.cells.length, item: count('item'), shared: count('shared'), unknown: count('unknown'), empty: count('empty'), ms: Math.round(ms) };
    report.push({ ...line, matches: res.cells.filter((c) => c.status !== 'empty').map((c) => ({ x: c.x, y: c.y, status: c.status, items: c.items.map((i) => i.title), score: +c.score.toFixed(3), margin: +c.margin.toFixed(3) })) });
    console.log(`${line.file.padEnd(28)} menu=${String(line.menu).padEnd(5)} cells=${String(line.cells).padStart(3)} item=${line.item} shared=${line.shared} unknown=${line.unknown} empty=${line.empty}  ${line.ms} ms`);
    await annotate(file, frame, res, outDir);
    for (const c of learn ? res.cells.filter((c) => c.status === 'unknown' && !c.wide) : []) {
      const b = iconBox(c);
      const png = await sharp(file).extract({ left: Math.round(b.x), top: Math.round(b.y), width: Math.round(b.s), height: Math.round(b.s) }).png().toBuffer();
      if (await learn.addUnknown(png)) collected++;
    }
  }
  await fs.writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`annotated copies and report.json -> ${path.relative(ROOT, outDir)}`);
  if (learn) console.log(`${collected} new unrecognised icons -> data/icons/inbox (name them in the overlay's Teach tab)`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'icons') {
  const r = await buildIndex(DATA);
  console.log(`icon index: ${r.icons} icons (${r.shared} shared by several items), ${r.missing} not downloaded -> ${path.relative(ROOT, INDEX)}`);
}
else if (cmd === 'recognise') await recogniseFiles(args);
else console.log('usage: node src/vision/cli.js icons | recognise [--force] [files…]');
