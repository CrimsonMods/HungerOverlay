// Small helpers over raw frames: { data: Uint8(Clamped)Array RGBA, width, height }.
// Pure JS so the same code runs in Node (offline tools, tests) and in the capture renderer.

// Luma (0..255) as Uint8Array, one byte per pixel.
export function toGray({ data, width, height }) {
  const g = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  return g;
}

// Area-average resample of a box (x, y, w, h; may be fractional) of an RGBA frame
// to n×n, returned as Float32Array RGB (n*n*3).
export function sampleBox(frame, x, y, w, h, n) {
  const { data, width } = frame;
  const out = new Float32Array(n * n * 3);
  const sx = w / n;
  const sy = h / n;
  for (let j = 0; j < n; j++) {
    const y0 = Math.floor(y + j * sy);
    const y1 = Math.max(y0 + 1, Math.floor(y + (j + 1) * sy));
    for (let i = 0; i < n; i++) {
      const x0 = Math.floor(x + i * sx);
      const x1 = Math.max(x0 + 1, Math.floor(x + (i + 1) * sx));
      let r = 0, g = 0, b = 0, c = 0;
      for (let yy = y0; yy < y1; yy++) {
        let p = (yy * width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, p += 4) {
          r += data[p];
          g += data[p + 1];
          b += data[p + 2];
          c++;
        }
      }
      const o = (j * n + i) * 3;
      out[o] = r / c;
      out[o + 1] = g / c;
      out[o + 2] = b / c;
    }
  }
  return out;
}
