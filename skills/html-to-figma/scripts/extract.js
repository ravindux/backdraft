// Runs in Chrome, on the prototype and on the mock, so both sides are read the same way.
// Returns text line by line and every visible box, relative to rootEl.
module.exports = (rootEl) => {
  const o = rootEl.getBoundingClientRect();
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const alpha = (c) => { const m = /^rgba?\(([^)]+)\)$/.exec(c); const p = m && m[1].split(/[\s,/]+/).map(Number); return p ? (p.length > 3 ? p[3] : 1) : 1; };
  const colour = (c) => {
    if (c === 'none' || c === 'transparent' || alpha(c) === 0) return 'none';
    const m = /^rgba?\(([^)]+)\)$/.exec(c);
    if (m) { const p = m[1].split(/[\s,/]+/).map(Number); return p.slice(0, 3).map(Math.round).join(',') + ',' + (p.length > 3 ? p[3] : 1).toFixed(2); }
    probe.clearRect(0, 0, 1, 1); probe.fillStyle = c; probe.fillRect(0, 0, 1, 1); // oklch(), color() and so on
    const d = probe.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]].join(',') + ',' + (d[3] / 255).toFixed(2);
  };
  const up = (e) => e.parentElement;
  const memo = new Map();
  // null when hidden, otherwise the part of the page that ancestors do not clip
  const clip = (e) => {
    if (memo.has(e)) return memo.get(e);
    const c = getComputedStyle(e), r = e.getBoundingClientRect();
    let a = e === rootEl || !up(e) ? { l: o.left, r: o.right, t: o.top, b: Math.max(o.bottom, o.top + e.scrollHeight) } : clip(up(e));
    if (a && (c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0')) a = null;
    if (a && c.overflow !== 'visible' && c.display !== 'inline') {
      a = r.width <= 1 && r.height <= 1 ? null : { l: Math.max(a.l, r.left), r: Math.min(a.r, r.right), t: Math.max(a.t, r.top), b: Math.min(a.b, r.bottom) };
    }
    memo.set(e, a);
    return a;
  };
  const block = (e) => { while (getComputedStyle(e).display === 'inline') e = up(e); return e; };
  const show = (s, cs) => cs.textTransform === 'uppercase' ? s.toUpperCase() : cs.textTransform === 'lowercase' ? s.toLowerCase() : s;

  const lines = [];
  let cur = null;
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode, e = n.parentElement;
    if (!n.data.trim() || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(e.tagName) || e.closest('svg')) continue;
    const area = clip(e);
    if (!area) continue;
    const b = block(e), cs = getComputedStyle(e);
    const font = [cs.fontWeight, parseFloat(cs.fontSize).toFixed(1), cs.fontFamily.split(',')[0].replace(/["']/g, ''), colour(cs.color), cs.fontStyle === 'normal' ? '' : cs.fontStyle].join(' ').trim();
    for (let i = 0; i < n.length; i++) {
      const range = document.createRange();
      range.setStart(n, i); range.setEnd(n, i + 1);
      const q = range.getClientRects()[0], ch = n.data[i];
      if (!q || (!q.width && !/[\u2060\u200b]/.test(ch))) continue;
      const y = q.y + q.height / 2, mid = q.x + q.width / 2;
      if (mid < area.l || mid > area.r || y < area.t || y > area.b) continue;
      if (!cur || cur.b !== b || Math.abs(cur.y0 - y) > 0.4 * parseFloat(cs.fontSize)) {
        cur = { b, y0: y, t: '', x: q.x - o.x, y: y - o.y, fonts: [], n: 0, r: 0, h: q.height };
        lines.push(cur);
      }
      if (/\S/.test(ch)) {
        const last = cur.fonts[cur.fonts.length - 1];
        if (!last || last[1] !== font) cur.fonts.push([cur.n, font]);
        cur.n++;
      }
      cur.r = Math.max(cur.r, q.right - o.x);
      cur.h = Math.max(cur.h, q.height);
      cur.t += show(ch, cs);
    }
  }

  const boxes = [], fields = [], icons = [];
  for (const e of [rootEl, ...rootEl.querySelectorAll('*')]) {
    const inSvg = e.closest('svg');
    const area = clip(inSvg || e);
    if (!area) continue;
    const c = getComputedStyle(e), r = e.getBoundingClientRect();
    if (inSvg && inSvg !== e) {
      if (/^(path|circle|ellipse|rect|line|polyline|polygon)$/.test(e.tagName) && !e.closest('defs,clipPath,mask')) icons.push([e.tagName, e.getAttribute('d') || '', 'stroke ' + colour(c.stroke), 'fill ' + colour(c.fill)].join(' | '));
      continue;
    }
    if (!r.width || !r.height || r.right <= area.l || r.left >= area.r || r.bottom <= area.t || r.top >= area.b) continue;
    let border = e.dataset.border || '';
    if (!e.dataset.type) {
      const w = ['Top', 'Right', 'Bottom', 'Left'].map((s) => [parseFloat(c['border' + s + 'Width']), colour(c['border' + s + 'Color'])]).map(([a, k]) => [k === 'none' ? 0 : a, k]);
      const side = w.find((s) => s[0]);
      if (side) border = w.map((s) => s[0]).join(' ') + ' ' + side[1];
    } else if (border) border = border.replace(/rgba?\(.*\)$/, colour);
    const first = c.borderTopLeftRadius.split(' ')[0];
    const half = Math.min(r.width, r.height) / 2;
    const tag = e.tagName.toLowerCase();
    boxes.push({
      name: e.dataset.name || tag + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : ''),
      x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height, bg: colour(c.backgroundColor), border,
      radius: Math.min(half, first.endsWith('%') ? parseFloat(first) / 100 * r.width : parseFloat(first) || 0),
      drawn: tag === 'svg' || /^(img|video|canvas|input|textarea|select|button)$/.test(tag)
    });
    const shown = tag === 'select' ? (e.selectedOptions[0] || {}).text : /^(textarea|input)$/.test(tag) && !/^(range|checkbox|radio|hidden|color|file|image)$/.test(e.type) ? e.value || e.placeholder : '';
    if (shown) fields.push({ t: shown, x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height });
  }
  return { lines: lines.map((l) => ({ t: l.t.trimEnd(), x: l.x, y: l.y, r: l.r, h: l.h, font: l.fonts.map((f) => f.join(':')).join(' + ') })).filter((l) => l.t), boxes, fields, icons, w: o.width, h: o.height };
};
