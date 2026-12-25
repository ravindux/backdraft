// Runs in Chrome. Compares two pictures given as base64 PNG; text lists the places of text.
// Share of pixels that clearly differ. Writes a picture that marks them.
module.exports = async ([one, two, text]) => {
  const load = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
  const a = await load(one), b = await load(two), w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), out = g.createImageData(w, h);
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * a.width + x) * 4, q = (y * b.width + x) * 4, r = (y * w + x) * 4;
    const hit = [0, 1, 2].some((k) => Math.abs(a.data[p + k] - b.data[q + k]) > 40);
    if (hit) n++;
    for (let k = 0; k < 3; k++) out.data[r + k] = hit ? [230, 0, 80][k] : 200 + a.data[p + k] * 0.2;
    out.data[r + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  // Average colour of small tiles: finds soft differences, such as a weaker overlay or shadow.
  // Tiles with text are left out: a shift of less than a pixel changes them, and text is compared separately.
  const tile = 16;
  let worst = { by: 0, x: 0, y: 0 }, tiles = 0;
  g.strokeStyle = '#06f';
  for (let ty = 0; ty < h; ty += tile) for (let tx = 0; tx < w; tx += tile) {
    const x2 = Math.min(w, tx + tile), y2 = Math.min(h, ty + tile);
    if (text.some((t) => t.x < x2 + 2 && t.r > tx - 2 && t.y - t.h / 2 < y2 && t.y + t.h / 2 > ty)) continue;
    const difference = (dx, dy) => {
      const sum = [0, 0, 0];
      for (let y = ty; y < y2; y++) for (let x = tx; x < x2; x++) {
        const p = (y * a.width + x) * 4, q = (Math.min(h - 1, Math.max(0, y + dy)) * b.width + Math.min(w - 1, Math.max(0, x + dx))) * 4;
        for (let k = 0; k < 3; k++) sum[k] += a.data[p + k] - b.data[q + k];
      }
      return Math.max(...sum.map(Math.abs)) / ((x2 - tx) * (y2 - ty));
    };
    let by = difference(0, 0);
    // An edge may land on the next pixel when a position is not a whole number.
    if (by > 5) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) by = Math.min(by, difference(dx, dy));
    if (by > 5) { tiles++; g.strokeRect(tx + 0.5, ty + 0.5, tile - 1, tile - 1); }
    if (by > worst.by) worst = { by, x: tx, y: ty };
  }
  return { share: 100 * n / (w * h), tiles, worst, picture: c.toDataURL().split(',')[1] };
};
