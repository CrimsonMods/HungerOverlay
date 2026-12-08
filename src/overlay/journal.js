// My progress tab: the "Sync from the in-game Journal" button, its status line and the
// sync-on-key setting. The reading itself happens in the main process (src/journal).
const $ = (id) => document.getElementById(id);

function showStatus(st) {
  const el = $('journal-status');
  if (!st?.message) return;
  const at = st.at ? new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  el.textContent = at ? `${at} · ${st.message}` : st.message;
  el.classList.toggle('bad', st.ok === false);
}

// What the game's own files say (src/gameSaves.js): pinned quests picked up, and settings that
// would stop the overlay working well.
function showGame(st) {
  const el = $('game-status');
  if (!st) return;
  const parts = [];
  if (st.pinned) parts.push(`${st.pinned} quest${st.pinned === 1 ? '' : 's'} pinned in the game (${st.hero})`);
  else if (!st.found) parts.push("Game save files not found: pins made in the game won't show here.");
  el.textContent = [...parts, ...(st.warnings ?? [])].join(' · ');
  el.classList.toggle('bad', Boolean(st.warnings?.length));
}

export async function initJournal() {
  window.overlay.onGameState(showGame);
  showGame(await window.overlay.getGameState());
  const btn = $('journal-sync');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      showStatus(await window.overlay.syncJournal());
    } finally {
      btn.disabled = false;
    }
  });
  window.overlay.onJournalState(showStatus);

  const j = await window.overlay.getJournal();
  $('journal-onkey').checked = j.onKey;
  $('journal-key').value = j.key;
  showStatus(j.last);
  $('journal-onkey').addEventListener('change', (e) => window.overlay.setJournal({ onKey: e.target.checked }));
  $('journal-key').addEventListener('input', (e) => {
    const k = e.target.value.trim().toUpperCase();
    if (/^[A-Z0-9]$/.test(k)) {
      e.target.value = k;
      window.overlay.setJournal({ key: k });
    }
  });
}
