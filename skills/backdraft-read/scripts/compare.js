// node compare.js <config.json> [--out folder]
// Compares a built page with the frames unpacked by read.js.
// Config: { "page": path or URL, "design": folder made by read.js, "frames": [{ "name", "selector", "steps", "width", "height" }] }
const fs = require('fs'), os = require('os'), path = require('path');
const { pathToFileURL } = require('url');
const shared = path.join(__dirname, '..', '..', 'backdraft', 'scripts');
const { launch, openFrame, shoot } = require(path.join(shared, 'lib.js'));
const extract = require(path.join(shared, 'extract.js')), pixelDiff = require(path.join(shared, 'pixel-diff.js'));

const LIMIT = 4; // px a text may be off before it is reported
const squeeze = (s) => s.replace(/\s/g, '');
const hundreds = (w) => Math.round(w / 100) * 100;

// Visible texts of a frame, relative to its corner. Texts that a clipping layer cuts off are skipped.
function textsOf(root) {
  const o = root.absoluteBoundingBox, out = [];
  const visit = (n, area) => {
    if (n.visible === false || n.opacity === 0) return;
    const b = n.absoluteBoundingBox;
    if (n.type === 'TEXT' && b && (n.characters || '').trim()) {
      const x = b.x + b.width / 2, y = b.y + b.height / 2, s = n.style;
      if (x < area.l || x > area.r || y < area.t || y > area.b) return;
      const cased = s.textCase === 'UPPER' ? n.characters.toUpperCase() : s.textCase === 'LOWER' ? n.characters.toLowerCase() : n.characters;
      const marks = n.characterStyleOverrides || [], first = n.characters.search(/\S/);
      const over = (marks[first] && (n.styleOverrideTable || {})[marks[first]]) || {};
      const fills = (over.fills || n.fills || []).filter((p) => p.visible !== false);
      out.push({ text: cased, key: squeeze(cased), x: b.x - o.x, y: b.y - o.y, w: b.width, h: b.height, style: { ...s, ...over }, paint: fills.length === 1 && fills[0].type === 'SOLID' ? fills[0] : null });
    }
    if (n.clipsContent && b) area = { l: Math.max(area.l, b.x), r: Math.min(area.r, b.x + b.width), t: Math.max(area.t, b.y), b: Math.min(area.b, b.y + b.height) };
    (n.children || []).forEach((c) => visit(c, area));
  };
  visit(root, { l: -Infinity, r: Infinity, t: -Infinity, b: Infinity });
  return out;
}

function compareText(texts, page) {
  const problems = [], chars = [], all = page.lines.map((l) => squeeze(l.t)).join('');
  page.lines.forEach((l) => { for (let i = 0; i < squeeze(l.t).length; i++) chars.push({ line: l, at: i, used: false }); });
  const fields = page.fields.slice();
  // Long texts first, so a short word does not claim a place inside one of them.
  for (const t of texts.slice().sort((a, b) => b.key.length - a.key.length)) {
    const s = t.style, size = s.lineHeightPx || s.fontSize * 1.2;
    let best = null;
    for (let i = all.indexOf(t.key); i >= 0; i = all.indexOf(t.key, i + 1)) {
      if (chars.slice(i, i + t.key.length).some((c) => c.used)) continue;
      const far = Math.hypot(chars[i].line.x - t.x, chars[i].line.y - (t.y + size / 2));
      if (!best || far < best.far) best = { i, far };
    }
    const label = JSON.stringify(t.text.length > 60 ? t.text.slice(0, 57) + '...' : t.text);
    // Values and placeholders of fields: the same words can also stand somewhere else as normal text.
    const near = fields.map((f, i) => ({ i, far: Math.hypot(Math.max(f.x - t.x, 0, t.x - f.x - f.w), Math.max(f.y - t.y, 0, t.y - f.y - f.h)), key: squeeze(f.t) })).filter((f) => f.key === t.key).sort((x, y) => x.far - y.far)[0];
    if (near && (!best || near.far < best.far)) { fields.splice(near.i, 1); continue; }
    if (!best) { problems.push(`missing or different: ${label}`); continue; }
    const covered = chars.slice(best.i, best.i + t.key.length);
    covered.forEach((c) => { c.used = true; });
    const line = covered[0].line, count = new Set(covered.map((c) => c.line)).size, notes = [];
    if (covered[0].at === 0) {
      const dx = s.textAlignHorizontal === 'CENTER' ? (line.x + line.r) / 2 - (t.x + t.w / 2) : s.textAlignHorizontal === 'RIGHT' ? line.r - (t.x + t.w) : line.x - t.x;
      if (Math.abs(dx) > LIMIT) notes.push(`${dx > 0 ? '+' : ''}${dx.toFixed(1)} px sideways`);
    }
    if (!s.textAlignVertical || s.textAlignVertical === 'TOP') {
      const dy = line.y - (t.y + size / 2), wanted = Math.round(t.h / size);
      if (Math.abs(dy) > LIMIT) notes.push(`${dy > 0 ? '+' : ''}${dy.toFixed(1)} px down`);
      if (wanted !== count && !s.paragraphSpacing) notes.push(`${count} lines, design ${wanted}`);
    }
    // extract.js writes fonts as "offset:weight size family r,g,b,a", joined by " + "
    const run = line.font.split(' + ').map((f) => /^(\d+):(\d+) ([\d.]+) (.*?) (\d+,\d+,\d+),([\d.]+)/.exec(f)).filter((m) => m && +m[1] <= covered[0].at).pop();
    if (run) {
      if (Math.abs(run[3] - s.fontSize) > 0.6) notes.push(`size ${run[3]}, design ${s.fontSize}`);
      if (s.fontWeight && hundreds(run[2]) !== hundreds(s.fontWeight)) notes.push(`weight ${run[2]}, design ${s.fontWeight}`);
      if (run[4].toLowerCase() !== String(s.fontFamily).toLowerCase()) notes.push(`font ${run[4]}, design ${s.fontFamily}`);
      if (t.paint) {
        const c = t.paint.color, want = [c.r, c.g, c.b].map((v) => Math.round(v * 255)), got = run[5].split(',').map(Number);
        const alpha = (c.a === undefined ? 1 : c.a) * (t.paint.opacity === undefined ? 1 : t.paint.opacity);
        if (want.some((v, i) => Math.abs(v - got[i]) > 2) || Math.abs(alpha - run[6]) > 0.02) notes.push(`colour ${run[5]},${run[6]}, design ${want.join()},${alpha.toFixed(2)}`);
      }
    }
    if (notes.length) problems.push(`${label}: ${notes.join('; ')}`);
  }
  const extra = new Map();
  chars.forEach((c) => { if (!c.used) extra.set(c.line, (extra.get(c.line) || 0) + 1); });
  extra.forEach((n, l) => problems.push(`not in the design: ${n === squeeze(l.t).length ? '' : 'part of '}${JSON.stringify(l.t)}`));
  return problems;
}

async function compareFrame(browser, config, wanted, index, known, design, out) {
  const frame = known.find((f) => f.name === wanted.name), log = [];
  const page = await openFrame(browser, config, { height: Math.min(900, Math.round(frame.height)), ...wanted, width: wanted.width || Math.round(frame.width) });
  const selector = wanted.selector || 'body';
  const built = await page.evaluate(`(${extract})(document.querySelector(${JSON.stringify(selector)}))`);
  const texts = textsOf(frame.tree), problems = compareText(texts, built);
  const sized = Math.abs(built.w - frame.width) <= LIMIT && Math.abs(built.h - frame.height) <= LIMIT;
  log.push(`\n${frame.name}: ${texts.length} texts, ${problems.length} differences`);
  log.push(`  ${sized ? 'ok  ' : 'DIFF'} size ${built.w.toFixed(0)}x${built.h.toFixed(0)}, design ${frame.width.toFixed(0)}x${frame.height.toFixed(0)}`);
  problems.slice(0, 40).forEach((p) => log.push('  DIFF ' + p));
  if (problems.length > 40) log.push(`  and ${problems.length - 40} more`);
  if (frame.picture) {
    const one = fs.readFileSync(path.join(design, frame.picture)), two = await shoot(page, selector);
    const places = built.lines.concat(texts.map((t) => ({ x: t.x, r: t.x + t.w, y: t.y + t.h / 2, h: t.h })));
    const diff = await page.evaluate(pixelDiff, [one.toString('base64'), two.toString('base64'), places]);
    const base = path.join(out, `${String(index + 1).padStart(2, '0')}-${frame.name.replace(/[^\w]+/g, '-')}`);
    fs.writeFileSync(base + '-design.png', one);
    fs.writeFileSync(base + '-page.png', two);
    fs.writeFileSync(base + '-difference.png', Buffer.from(diff.picture, 'base64'));
    log.push(`  info ${diff.share.toFixed(2)} % of pixels differ; ${diff.tiles} areas without text differ in colour`);
  }
  await page.close();
  return { log, ok: sized && !problems.length };
}

(async () => {
  const args = process.argv.slice(2), at = args.indexOf('--out');
  if (at >= 0 && !args[at + 1]) throw new Error('--out needs a folder');
  const target = at < 0 ? null : args.splice(at, 2)[1];
  if (!args[0]) throw new Error('Give the path of the config');
  const file = path.resolve(args[0]), dir = path.dirname(file), config = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of ['page', 'design', 'frames']) if (!config[key]) throw new Error(`"${key}" is missing in ${file}`);
  config.url = /^https?:/.test(config.page) ? config.page : pathToFileURL(path.resolve(dir, config.page)).href;
  const design = path.resolve(dir, config.design), known = JSON.parse(fs.readFileSync(path.join(design, 'tree.json'), 'utf8')).frames;
  for (const w of config.frames) if (!known.some((f) => f.name === w.name)) throw new Error(`No frame "${w.name}". Available: ${known.map((f) => f.name).join(', ')}`);
  const out = target ? path.resolve(target) : fs.mkdtempSync(path.join(os.tmpdir(), 'backdraft-compare-'));
  fs.mkdirSync(out, { recursive: true });

  const browser = await launch(), results = [], jobs = [...config.frames.entries()];
  try {
    const worker = async () => { while (jobs.length) { const [i, w] = jobs.shift(); results[i] = await compareFrame(browser, config, w, i, known, design, out); } };
    await Promise.all([worker(), worker(), worker()]);
  } finally { await browser.close(); }
  results.forEach((r) => console.log(r.log.join('\n')));
  const ok = results.every((r) => r.ok);
  console.log(`\n${ok ? 'Text and sizes match.' : 'There are differences.'} Pictures: ${out}`);
  process.exitCode = ok ? 0 : 1;
})().catch((e) => { console.error(e.message); process.exit(1); });
