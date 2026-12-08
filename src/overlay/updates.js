// Settings > Updates and the bar under the header when a new version is downloaded.
// The checking and downloading happen in the main process (src/updater.js).
const $ = (id) => document.getElementById(id);

function describe(st) {
  switch (st?.status) {
    case 'unsupported': return { text: 'Updates only work in the portable exe from GitHub Releases.' };
    case 'checking': return { text: 'Checking for updates…' };
    case 'current': return { text: `Up to date (v${st.current}).` };
    case 'downloading': return { text: `Downloading v${st.version}… ${Math.round((st.progress ?? 0) * 100)}%` };
    case 'ready': return { text: `v${st.version} is ready. It installs when you quit, or restart now.` };
    case 'error': return { text: `Update check failed: ${st.error}`, bad: true };
    default: return { text: `v${st.current}` };
  }
}

function show(st) {
  const { text, bad } = describe(st);
  $('update-status').textContent = text;
  $('update-status').classList.toggle('bad', Boolean(bad));
  $('update-check').disabled = st?.status === 'unsupported' || st?.status === 'checking' || st?.status === 'downloading';
  $('update-bar').hidden = st?.status !== 'ready';
  if (st?.status === 'ready') $('update-bar-text').textContent = `Update v${st.version} downloaded`;
}

export async function initUpdates() {
  window.overlay.onUpdateState(show);
  const st = await window.overlay.getUpdate();
  $('update-auto').checked = st.auto;
  $('update-auto').disabled = st.status === 'unsupported';
  show(st);
  $('update-auto').addEventListener('change', (e) => window.overlay.setAutoUpdate(e.target.checked));
  $('update-check').addEventListener('click', async () => show(await window.overlay.checkUpdate()));
  $('update-bar-restart').addEventListener('click', () => window.overlay.restartToUpdate());
}
