// node measure.js <figma-build.json>
// Prints what Chrome shows for every frame and stores the section heights in measured.json, next to the config.
const fs = require('fs'), path = require('path');
const { launch, loadConfig, openFrame } = require('./lib.js');

// Runs in the page.
const measure = (selector) => {
  const root = document.querySelector(selector), o = root.getBoundingClientRect(), out = [];
  const n = (v) => +v.toFixed(2);
  const walk = (e, depth) => {
    const c = getComputedStyle(e), r = e.getBoundingClientRect();
    if (c.display === 'none' || /^(SCRIPT|STYLE)$/.test(e.tagName)) return;
    const p = [' '.repeat(depth) + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : ''), `${n(r.x - o.x)},${n(r.y - o.y)} ${n(r.width)}x${n(r.height)}`];
    const own = [...e.childNodes].filter((k) => k.nodeType === 3 && k.data.trim());
    if (own.length || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) p.push(`font ${c.fontStyle === 'normal' ? '' : c.fontStyle + ' '}${c.fontWeight} ${c.fontSize}/${c.lineHeight} ${c.fontFamily.split(',')[0]}`, c.color, c.letterSpacing === 'normal' ? '' : 'spacing ' + c.letterSpacing, c.textAlign === 'start' ? '' : c.textAlign, c.textTransform === 'none' ? '' : c.textTransform);
    if (/flex|grid/.test(c.display)) p.push(c.display + (c.display.includes('flex') ? ' ' + c.flexDirection : ' ' + c.gridTemplateColumns) + (c.gap === 'normal' ? '' : ' gap ' + c.gap), c.justifyContent === 'normal' ? '' : c.justifyContent, c.alignItems === 'normal' ? '' : c.alignItems);
    if (c.padding !== '0px') p.push('pad ' + c.padding);
    if (c.margin !== '0px') p.push('margin ' + c.margin);
    if (c.backgroundColor !== 'rgba(0, 0, 0, 0)') p.push('bg ' + c.backgroundColor);
    if (c.backgroundImage !== 'none') p.push('bg-image ' + c.backgroundImage.slice(0, 160));
    if (parseFloat(c.borderTopWidth) + parseFloat(c.borderRightWidth) + parseFloat(c.borderBottomWidth) + parseFloat(c.borderLeftWidth)) p.push(`border ${c.borderWidth} ${c.borderColor}`);
    if (c.borderRadius !== '0px') p.push('radius ' + c.borderRadius);
    if (c.boxShadow !== 'none') p.push('shadow ' + c.boxShadow);
    if (c.opacity !== '1') p.push('opacity ' + c.opacity);
    if (c.position !== 'static') p.push(c.position);
    if (e.tagName === 'IMG') p.push(`image ${e.naturalWidth}x${e.naturalHeight} ${c.objectFit} ${c.objectPosition}`);
    for (const s of ['::before', '::after']) {
      const q = getComputedStyle(e, s);
      if (q.content !== 'none' && q.content !== 'normal') p.push(`${s} ${q.content} ${q.position} ${q.width}x${q.height} ${q.backgroundImage === 'none' ? q.backgroundColor : q.backgroundImage.slice(0, 160)}`);
    }
    if (own.length) p.push(JSON.stringify(own.map((k) => k.data).join('|').replace(/[ \t\n]+/g, ' ').trim()).replace(/[\u00a0\u2060\u200b\u00ad]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')));
    out.push(p.filter(Boolean).join(' · '));
    if (e.tagName.toLowerCase() !== 'svg') [...e.children].forEach((k) => walk(k, depth + 1));
  };
  walk(root, 0);
  return out;
};

(async () => {
  const config = loadConfig(process.argv[2]);
  const browser = await launch();
  const measured = {};
  const results = await Promise.all(config.frames.map(async (frame) => {
    const page = await openFrame(browser, config, frame);
    const lines = await page.evaluate(measure, frame.selector || 'body');
    const sections = {};
    for (const [name, selector] of Object.entries(frame.sections || {})) {
      const box = await page.locator(selector).first().evaluate((e) => e.getBoundingClientRect().height).catch(() => { throw new Error(`${frame.name}: nothing matches ${selector}`); });
      sections[name] = +box.toFixed(2);
    }
    await page.close();
    return { frame, lines, sections };
  })).finally(() => browser.close());
  for (const { frame, lines, sections } of results) {
    measured[frame.name] = sections;
    console.log(`\n===== ${frame.name} (viewport ${frame.width}x${frame.height || 900}, ${frame.selector || 'body'})`);
    console.log(lines.join('\n'));
  }
  fs.writeFileSync(path.join(config.dir, 'measured.json'), JSON.stringify(measured, null, 2) + '\n');
  console.error('Section heights stored in ' + path.join(config.dir, 'measured.json'));
})().catch((e) => { console.error(e.message); process.exit(1); });
