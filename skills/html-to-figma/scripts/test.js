// node test.js <figma-build.json> [--code other/code.js] [--out folder] [--all]
// Runs code.js against the mock and compares every frame with the prototype in Chrome.
const fs = require('fs'), os = require('os'), path = require('path');
const { DEPS, launch, loadConfig, openFrame } = require('./lib.js');
const extract = require('./extract.js'), mock = require('./figma-mock.js');

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const codeOption = option('--code'), outOption = option('--out');
const showAll = args.includes('--all');
const results = [];
const check = (ok, label, details) => results.push({ ok, label, details: ok ? [] : (details || []).slice(0, 12) });

// Opens the prototype for its fonts, then replaces its content with the mock.
async function openMock(browser, config, props, options) {
  const page = await openFrame(browser, config, { name: 'mock', width: 1600, height: 1000 });
  await page.evaluate(async (fonts) => {
    const text = document.body.textContent.slice(0, 20000) + '0123456789';
    await Promise.all(fonts.flatMap((f) => ['400', '500', '600', '700', '300', '800', '900', 'italic 400'].map((w) => document.fonts.load(`${w} 16px "${f.family}"`, text).catch(() => {}))));
  }, config.fonts);
  await page.evaluate(`window.M = (${mock})(${JSON.stringify(props)}, ${JSON.stringify(options || {})}); window.figma = M.figma; undefined`);
  page.requests = [];
  page.on('request', (r) => { if (!/^(data|blob):/.test(r.url())) page.requests.push(r.url()); });
  return page;
}
const runPlugin = (page, code) => page.evaluate(async (source) => {
  const before = M.log.closed, start = Date.now();
  (0, eval)('(function(){' + source + '\n})()');
  while (M.log.closed === before) { if (Date.now() - start > 60000) throw new Error('the plugin did not finish within 60 s'); await new Promise((r) => setTimeout(r, 20)); }
  await document.fonts.ready;
  return M.log.notify[M.log.notify.length - 1];
}, code);

const byPosition = (a, b) => Math.abs(a.y - b.y) > 3 ? a.y - b.y : a.x - b.x;
const near = (a, b) => Math.abs(a - b) <= 1.01;

function compare(frame, a, b) {
  const allowed = (t) => (frame.allow || []).find((x) => t.includes(x.text)), used = [];
  const expected = a.lines.slice().sort(byPosition), actual = b.lines.slice().sort(byPosition), problems = [];
  // Values and placeholders of fields are not text in the page.
  a.fields.forEach((f) => {
    const i = actual.findIndex((l) => l.t === f.t && l.x >= f.x - 1 && l.x <= f.x + f.w && l.y >= f.y && l.y <= f.y + f.h);
    if (i < 0) problems.push(`field text missing: "${f.t}"`); else actual.splice(i, 1);
  });
  for (let i = 0; i < Math.max(expected.length, actual.length) && problems.length < 12; i++) {
    const x = expected[i], y = actual[i];
    if (!x || !y || x.t !== y.t) { problems.push(`line ${i + 1}: prototype ${JSON.stringify(x && x.t)}, plugin ${JSON.stringify(y && y.t)}`); if (!x || !y || problems.length > 3) break; continue; }
    if (x.font !== y.font) problems.push(`"${x.t}": prototype ${x.font}, plugin ${y.font}`);
    const dx = y.x - x.x, dy = y.y - x.y, ok = allowed(x.t);
    if (!near(dx, 0) || !near(dy, 0)) {
      if (ok && Math.abs(dx) <= (ok.dx || 0) + 1 && Math.abs(dy) <= (ok.dy || 0) + 1) used.push(`"${x.t}" ${dx.toFixed(1)}, ${dy.toFixed(1)} px: ${ok.why || 'allowed in the config'}`);
      else problems.push(`"${x.t}": off by ${dx.toFixed(2)}, ${dy.toFixed(2)} px`);
    }
  }
  check(!problems.length, `${frame.name}: ${expected.length} lines of text (words, breaks, font, colour, position)`, problems);
  used.forEach((u) => results.push({ ok: true, label: `${frame.name}: allowed offset ${u}`, details: [] }));

  // A box without background only shows its border, so only the bordered sides have to match.
  const visible = a.boxes.filter((x) => x.drawn || x.bg !== 'none' || x.border);
  const missing = visible.filter((x) => {
    const w = x.border.split(' ').slice(0, 4).map(Number), open = !x.drawn && x.bg === 'none';
    const top = open && !w[1] && !w[3], left = open && !w[0] && !w[2];
    return !b.boxes.some((y) => near(x.x, y.x) && (near(x.y, y.y) || (top && !w[0])) && (left || near(x.w, y.w)) && (top ? !w[2] || near(x.y + x.h, y.y + y.h) : near(x.h, y.h)) &&
      (x.bg === 'none' || x.bg === y.bg) && (!x.border || x.border === y.border) && ((x.bg === 'none' && !x.border) || near(x.radius, y.radius)));
  });
  check(!missing.length, `${frame.name}: ${visible.length} boxes (size, position, background, border, radius)`, missing.map((x) => `${x.name} at ${x.x.toFixed(1)},${x.y.toFixed(1)} ${x.w.toFixed(1)}x${x.h.toFixed(1)} bg ${x.bg} border ${x.border || 'none'} radius ${x.radius}`));
  const i1 = a.icons.slice().sort(), i2 = b.icons.slice().sort();
  check(i1.join('\n') === i2.join('\n'), `${frame.name}: ${i1.length} icon shapes (path, colour)`, [...i1.filter((x) => !i2.includes(x)).map((x) => 'missing ' + x), ...i2.filter((x) => !i1.includes(x)).map((x) => 'extra ' + x)].concat('number of shapes: ' + i1.length + ' and ' + i2.length));
  check(near(a.w, b.w) && near(a.h, b.h), `${frame.name}: ${a.w.toFixed(1)}x${a.h.toFixed(1)} px`, [`plugin ${b.w.toFixed(1)}x${b.h.toFixed(1)}`]);
}

// Share of pixels that clearly differ. Writes a picture that marks them.
const pixelDiff = async ([one, two, text]) => {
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

async function compareFrames(browser, config, props, code, out) {
  const page = await openMock(browser, config, props);
  const said = await runPlugin(page, code);
  check(!said.error && /^Added/.test(said.message), 'the plugin runs: ' + said.message, [said.message]);
  if (said.error) return page.close();
  check(!/Heights differ|is missing/.test(said.message), 'section heights match measured.json', [said.message]);

  const made = await page.evaluate(() => {
    const nodes = M.all(M.page), boards = M.page.children, r = boards.map((n) => n.el.getBoundingClientRect());
    return {
      total: M.log.made,
      names: boards.map((n) => n.name),
      overlap: r.some((a, i) => r.some((b, k) => i < k && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)),
      loose: nodes.filter((n) => [...n.fills, ...n.strokes].some((p) => p.type === 'SOLID' && !p.boundVariables)).map((n) => n.name),
      unnamed: nodes.filter((n) => /^(FRAME|TEXT|RECTANGLE|ELLIPSE|VECTOR|INSTANCE|COMPONENT|COMPONENT_SET)$/.test(n.name)).length
    };
  });
  check(!made.overlap, 'no frames overlap');
  check(!made.loose.length, 'every solid colour is bound to a variable', made.loose);
  check(!made.unnamed, 'every layer has a name', [made.unnamed + ' without']);
  const extra = made.names.filter((n) => !config.frames.some((f) => f.name === n));
  if (extra.length) console.log('Not in the config, so not compared: ' + extra.join(', '));

  let queue = Promise.resolve();
  const alone = (work) => { const next = queue.then(work); queue = next.catch(() => {}); return next; }; // one screenshot of the mock at a time
  const jobs = config.frames.map((frame, index) => async () => {
    if (!made.names.includes(frame.name)) return check(false, `${frame.name}: the plugin does not build this frame`);
    const proto = await openFrame(browser, config, frame);
    const selector = frame.selector || 'body';
    const a = await proto.evaluate(`(${extract})(document.querySelector(${JSON.stringify(selector)}))`);
    const node = await page.evaluateHandle((name) => M.page.children.find((n) => n.name === name).el, frame.name);
    const b = await alone(() => page.evaluate(`(${extract})(M.page.children.find((n) => n.name === ${JSON.stringify(frame.name)}).el)`));
    compare(frame, a, b);
    // Scrolled states must not be scrolled again by the screenshot.
    const clip = await proto.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, fits: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth }; }, selector);
    const one = clip.fits ? await proto.screenshot({ clip, animations: 'disabled', caret: 'hide' }) : await proto.locator(selector).first().screenshot({ animations: 'disabled', caret: 'hide' });
    const two = await alone(() => node.asElement().screenshot());
    const diff = await proto.evaluate(pixelDiff, [one.toString('base64'), two.toString('base64'), a.lines.concat(b.lines)]);
    const file = `${String(index + 1).padStart(2, '0')}-${frame.name.replace(/[^\w]+/g, '-')}`;
    fs.writeFileSync(path.join(out, file + '-prototype.png'), one);
    fs.writeFileSync(path.join(out, file + '-plugin.png'), two);
    fs.writeFileSync(path.join(out, file + '-difference.png'), Buffer.from(diff.picture, 'base64'));
    const limit = frame.pixels === undefined ? 1 : frame.pixels;
    check(diff.share <= limit, `${frame.name}: ${diff.share.toFixed(2)} % of pixels differ (limit ${limit} %)`, ['see ' + file + '-difference.png']);
    const tiles = frame.tiles || 0;
    check(diff.tiles <= tiles, `${frame.name}: ${diff.tiles} areas differ in average colour (limit ${tiles}, largest difference ${diff.worst.by.toFixed(1)} of 255)`, [`largest at ${diff.worst.x},${diff.worst.y}; areas are outlined in blue in ${file}-difference.png`]);
    await proto.close();
  });
  const workers = Array.from({ length: 4 }, async () => { while (jobs.length) await jobs.shift()(); });
  await Promise.all(workers);

  // Second run: everything from the first run is frozen, so any change throws.
  const before = await page.evaluate(() => {
    M.opt.frozen = new Set(M.all(M.page));
    M.opt.frozenVariables = new Set(M.variables.keys());
    return { boards: M.page.children.length, variables: M.variables.size, html: M.page.children.map((n) => n.el.outerHTML).join('') };
  });
  const again = await runPlugin(page, code);
  const after = await page.evaluate((n) => {
    const old = M.page.children.slice(0, n), added = M.page.children.slice(n);
    return { boards: M.page.children.length, variables: M.variables.size, html: old.map((c) => c.el.outerHTML).join(''), right: Math.max(...old.map((c) => c.el.getBoundingClientRect().right)), left: Math.min(...added.map((c) => c.el.getBoundingClientRect().left)), same: added.some((c) => old.some((o) => o.name === c.name)) };
  }, before.boards);
  check(!again.error && after.boards === 2 * before.boards && after.html === before.html && after.left > after.right && !after.same, 'a second run adds a new set beside the first and changes nothing', [again.message]);
  check(after.variables === before.variables, 'a second run reuses the variables', [`${before.variables} before, ${after.variables} after`]);
  check(!page.requests.length, 'no network requests', page.requests);
  await page.close();
  return made.total;
}

async function existingFile(browser, config, props, code) {
  const page = await openMock(browser, config, props);
  const tokens = Object.keys(config.colours);
  await page.evaluate(([colours, names]) => {
    const f = figma.createFrame(); f.name = 'Existing'; f.resize(390, 900); f.x = 3000; f.y = -400;
    const hex = (h) => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255, a: 1 });
    const c = M.createVariableCollection('Brand'), mode = c.defaultModeId;
    const base = M.createVariable('Source', c, 'COLOR'); base.setValueForMode(mode, hex(colours[names[0]]));
    M.createVariable('Colours/' + names[0].toUpperCase(), c, 'COLOR').setValueForMode(mode, { type: 'VARIABLE_ALIAS', id: base.id }); // same colour, through an alias
    if (names[1]) { const v = hex(colours[names[1]]); v.r = v.r > 0.5 ? v.r - 0.4 : v.r + 0.4; M.createVariable(names[1], c, 'COLOR').setValueForMode(mode, v); } // same name, other colour
    M.opt.frozen = new Set(M.page.children);
    M.opt.frozenVariables = new Set(M.variables.keys());
  }, [config.colours, tokens]);
  const said = await runPlugin(page, code);
  const seen = await page.evaluate(() => {
    const used = new Set(M.all(M.page).flatMap((n) => [...n.fills, ...n.strokes]).map((p) => p.boundVariables && p.boundVariables.color.id).filter(Boolean));
    return { left: Math.min(...M.page.children.slice(1).map((n) => n.x)), top: Math.min(...M.page.children.slice(1).map((n) => n.y)), used: [...used].map((i) => M.variables.get(i).name), names: [...M.variables.values()].map((v) => v.name) };
  });
  check(!said.error && seen.left > 3390 && seen.top === -400, 'starts to the right of existing content', [said.message, JSON.stringify(seen)]);
  check(!seen.names.includes(tokens[0]) && (!tokens[1] || (!seen.used.includes(tokens[1]) && said.message.includes(tokens[1]))), 'reuses a variable only when name and colour match, and reports the others', [said.message, seen.used.join(', ')]);
  await page.close();
}

async function missingFont(browser, config, props, code) {
  const font = config.fonts[0].family + ' ' + config.fonts[0].style;
  const page = await openMock(browser, config, props, { missing: font });
  const said = await runPlugin(page, code);
  const left = await page.evaluate(() => M.page.children.length + M.variables.size);
  check(said.error && said.message.includes(font) && !left, 'a missing font is named and nothing is added', [said.message]);
  await page.close();
}

async function failedRun(browser, config, props, code, at) {
  const page = await openMock(browser, config, props, { failAt: at });
  const said = await runPlugin(page, code);
  const left = await page.evaluate(() => [M.page.children.length, M.variables.size, M.collections.size].join());
  check(said.error && /forced failure/.test(said.message) && !/could not be removed/.test(said.message) && left === '0,0,0', `a run that fails at layer ${at} is removed again`, [said.message, left]);
  await page.close();
}

(async () => {
  const config = loadConfig(args.find((a) => !a.startsWith('--')));
  const code = fs.readFileSync(codeOption ? path.resolve(codeOption) : path.join(config.dir, 'code.js'), 'utf8');
  const file = path.join(DEPS, 'props.json');
  if (!fs.existsSync(file)) throw new Error('Dependencies are missing. Run setup.js first.');
  const props = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = outOption ? path.resolve(outOption) : fs.mkdtempSync(path.join(os.tmpdir(), 'html-to-figma-'));
  fs.mkdirSync(out, { recursive: true });
  const browser = await launch();
  try {
    const [total] = await Promise.all([compareFrames(browser, config, props, code, out), existingFile(browser, config, props, code), missingFont(browser, config, props, code)]);
    if (total) await Promise.all([1, Math.round(total / 3), total - 1].map((at) => failedRun(browser, config, props, code, at)));
  } finally { await browser.close(); }
  results.forEach((r) => { if (r.ok && !showAll && !/allowed offset|pixels differ/.test(r.label)) return; console.log((r.ok ? 'ok    ' : 'FAIL  ') + r.label); r.details.forEach((d) => console.log('        ' + d)); });
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${failed ? failed + ' of ' + results.length + ' checks FAILED' : 'All ' + results.length + ' checks passed'}. Pictures: ${out}`);
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
