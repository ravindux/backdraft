// Shared by the scripts: config, Chrome, and opening one frame of the prototype.
const fs = require('fs'), os = require('os'), path = require('path');
const { pathToFileURL } = require('url');

const DEPS = process.env.BACKDRAFT_DEPS || path.join(os.homedir(), '.cache', 'backdraft');

function dep(name) {
  const dir = path.join(DEPS, 'node_modules', name);
  if (!fs.existsSync(dir)) throw new Error('Dependencies are missing. Run setup.js first.');
  return require(dir);
}

async function launch() {
  const { chromium } = dep('playwright-core');
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch (e) {
    throw new Error('Google Chrome could not be started. Install it from google.com/chrome.\n' + e.message.split('\n')[0]);
  }
}

function loadConfig(file) {
  if (!file) throw new Error('Give the path of figma-build.json');
  const configPath = path.resolve(file);
  const dir = path.dirname(configPath);
  const c = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  for (const key of ['name', 'page', 'fonts', 'colours', 'frames']) if (!c[key]) throw new Error('figma-build.json: "' + key + '" is missing');
  for (const [name, hex] of Object.entries(c.colours)) if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`figma-build.json: colour "${name}" must look like #1a2b3c; opacity is set where it is used`);
  const names = c.frames.map((f) => f.name);
  if (new Set(names).size !== names.length) throw new Error('figma-build.json: frame names must be unique');
  for (const f of c.frames) if (!f.name || !f.width) throw new Error('figma-build.json: every frame needs a name and a width');
  c.dir = dir;
  c.url = /^https?:/.test(c.page) ? c.page : pathToFileURL(path.resolve(dir, c.page)).href;
  c.images = c.images || {};
  return c;
}

const STEPS = {
  click: (page, selector) => page.click(selector),
  scrollTo: (page, y) => page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y),
  scrollLeft: (page, [selector, screens]) => page.evaluate(([s, n]) => { const e = document.querySelector(s); e.scrollTo({ left: n * e.clientWidth, behavior: 'instant' }); }, [selector, screens]),
  type: (page, [selector, value]) => page.fill(selector, value),
  eval: (page, code) => page.evaluate(code),
  wait: (page, ms) => page.waitForTimeout(ms)
};

// Opens the prototype in the state that belongs to one frame of the config.
async function openFrame(browser, config, frame) {
  const page = await browser.newPage({ viewport: { width: frame.width, height: frame.height || 900 }, reducedMotion: 'reduce' });
  const response = await page.goto(config.url);
  if (response && !response.ok()) throw new Error(`The page answered with status ${response.status()}: ${config.page}`);
  await page.evaluate(async () => {
    document.querySelectorAll('img[loading=lazy]').forEach((i) => { i.loading = 'eager'; });
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    await document.fonts.ready;
  });
  await page.waitForTimeout(200);
  for (const step of frame.steps || []) {
    const kind = Object.keys(step)[0];
    if (!STEPS[kind]) throw new Error(`Unknown step "${kind}" in ${frame.name}. Use ${Object.keys(STEPS).join(', ')}.`);
    await STEPS[kind](page, step[kind]);
    await page.waitForTimeout(150);
  }
  if ((frame.steps || []).length) await page.waitForTimeout(300); // transitions
  const selector = frame.selector || 'body';
  if (!await page.$(selector)) throw new Error(`${frame.name}: nothing matches ${selector}`);
  return page;
}

// Picture of one element. Scrolled states must not be scrolled again by the screenshot.
async function shoot(page, selector) {
  const clip = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, fits: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth }; }, selector);
  return clip.fits ? page.screenshot({ clip, animations: 'disabled', caret: 'hide' }) : page.locator(selector).first().screenshot({ animations: 'disabled', caret: 'hide' });
}

module.exports = { DEPS, dep, launch, loadConfig, openFrame, shoot };
