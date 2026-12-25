// Installs the script dependencies once, in ~/.cache/html-to-figma, never in the user's project.
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const { DEPS, launch } = require('./lib.js');

(async () => {
  const wanted = fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8');
  const target = path.join(DEPS, 'package.json');
  const ready = fs.existsSync(path.join(DEPS, 'props.json')) && fs.existsSync(target) && fs.readFileSync(target, 'utf8') === wanted;
  if (!ready) {
    fs.mkdirSync(DEPS, { recursive: true });
    fs.rmSync(path.join(DEPS, 'props.json'), { force: true });
    fs.writeFileSync(target, wanted);
    execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: DEPS, stdio: 'inherit', shell: process.platform === 'win32' });
    require('./api-props.js').build(DEPS);
  }
  const browser = await launch();
  console.log('Ready. Dependencies in ' + DEPS + ', Chrome ' + browser.version());
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
