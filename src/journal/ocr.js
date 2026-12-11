// Runs src/journal/ocr.ps1 (Windows' own OCR) on a PNG buffer. Windows only.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ocr.ps1');

// Returns [{ text, x, y, w, h }] in the PNG's pixels, top to bottom.
export async function ocr(png) {
  const file = path.join(os.tmpdir(), `hunger-overlay-ocr-${process.pid}-${Date.now()}.png`);
  await fs.writeFile(file, png);
  try {
    const out = await new Promise((resolve, reject) =>
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Path', file],
        { windowsHide: true, timeout: 20000, maxBuffer: 4 << 20 },
        (err, stdout, stderr) => (err
          ? reject(new Error(`Windows OCR didn't run: ${err.killed ? 'timed out' : stderr.trim().split(/\r?\n/)[0] || err.message}`))
          : resolve(stdout))));
    const res = JSON.parse(out.trim() || '{}');
    if (res.error) throw new Error(res.error);
    return (res.lines ?? []).sort((a, b) => a.y - b.y);
  } finally {
    fs.rm(file, { force: true }).catch(() => {});
  }
}
