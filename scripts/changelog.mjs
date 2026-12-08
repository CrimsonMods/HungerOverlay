// Release notes from the commits since the last v* tag, grouped by Conventional Commit type
// (feat:, fix:, perf: …). Commits without a type land under "Changes", so plain messages work too.
//
//   node scripts/changelog.mjs <version> [--notes <file>] [--changelog CHANGELOG.md] [--to <ref>]
//
// --notes writes this release's section on its own (for the GitHub release body);
// --changelog prepends it to that file.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const version = args[0]?.replace(/^v/, '');
if (!version || version.startsWith('--')) throw new Error('usage: changelog.mjs <version> [--notes f] [--changelog f] [--to ref]');
const to = opt('--to') ?? 'HEAD';

const GROUPS = [
  ['feat', 'Features'], ['fix', 'Fixes'], ['perf', 'Performance'], ['refactor', 'Refactoring'],
  ['docs', 'Documentation'], ['test', 'Tests'], ['build', 'Build'], ['ci', 'Build'], ['other', 'Changes'],
];

// The newest v* tag reachable from `to`, not counting a tag on `to` itself.
let since = null;
try { since = git('describe', '--tags', '--abbrev=0', '--match', 'v*', `${to}^`); } catch { /* first release */ }

const SEP = '\x1f';
const log = git('log', '--no-merges', `--format=%h${SEP}%s`, since ? `${since}..${to}` : to);
const sections = new Map();
for (const line of log ? log.split('\n') : []) {
  const [hash, subject] = line.split(SEP);
  if (/^chore\(release\)/.test(subject)) continue;
  const m = subject.match(/^(\w+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/);
  const type = m && GROUPS.some(([t]) => t === m[1]) ? m[1] : m?.[1] === 'chore' ? null : 'other';
  if (!type) continue;
  const title = GROUPS.find(([t]) => t === type)[1];
  const text = m && type !== 'other' ? `${m[2] ? `**${m[2]}:** ` : ''}${m[4]}` : subject;
  const breaking = m?.[3] ? '**BREAKING** ' : '';
  if (!sections.has(title)) sections.set(title, []);
  sections.get(title).push(`- ${breaking}${text} (${hash})`);
}

const date = new Date().toISOString().slice(0, 10);
const order = [...new Set(GROUPS.map(([, t]) => t))].filter((t) => sections.has(t));
const body = order.length ? order.map((t) => `### ${t}\n\n${sections.get(t).join('\n')}`).join('\n\n') : '_No notable changes._';
const notes = `${body}\n`;
const section = `## v${version} (${date})\n\n${notes}`;

const notesFile = opt('--notes');
if (notesFile) fs.writeFileSync(notesFile, notes);
const changelog = opt('--changelog');
if (changelog) {
  const head = '# Changelog\n\n';
  const old = fs.existsSync(changelog) ? fs.readFileSync(changelog, 'utf8').replace(/^# Changelog\s*/, '') : '';
  fs.writeFileSync(changelog, `${head}${section}${old ? `\n${old}` : ''}`);
}
if (!notesFile && !changelog) process.stdout.write(section);
