// Copies the Figma plugin to a visible folder whose path stays the same when Backdraft is updated.
const fs = require('fs'), os = require('os'), path = require('path');
const from = path.join(__dirname, '..', 'assets', 'reader'), to = path.join(os.homedir(), 'backdraft-reader');
try {
  const manifest = path.join(to, 'manifest.json');
  if (fs.existsSync(to) && fs.readdirSync(to).length && !(fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).id === 'backdraft-reader')) throw new Error(to + ' exists and is not the Backdraft Reader. Nothing was changed.');
  const known = fs.existsSync(manifest);
  fs.mkdirSync(to, { recursive: true });
  for (const f of ['manifest.json', 'code.js', 'ui.html']) fs.copyFileSync(path.join(from, f), path.join(to, f));
  console.log((known ? 'Updated. Already imported in Figma? Then nothing else is needed.' : 'Installed. Import it once in Figma.') + '\nManifest: ' + manifest);
} catch (e) { console.error(e.message); process.exit(1); }
