// Writes THIRD_PARTY_LICENSES.md: every npm package that ships inside the app, with its license.
// Reads package-lock.json only, so it works without node_modules (no "npm install" needed) and gives
// the same result on every machine. Packages excluded from the build in package.json (for example sharp)
// are left out; optional packages count only if they are not excluded.
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lockFile = path.join(root, 'package-lock.json');
if (!fs.existsSync(lockFile)) { console.error('third-party: package-lock.json is missing. Run "npm install" once to create it.'); process.exit(1); }
const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
if (!lock.packages) { console.error(`third-party: package-lock.json has lockfileVersion ${lock.lockfileVersion}; version 2 or 3 is needed (npm 7 or newer).`); process.exit(1); }
const excluded = (pkg.build && pkg.build.files || []).filter(f => /^!node_modules\//.test(f)).map(f => f.replace(/^!node_modules\//, '').replace(/\/\*\*$/, ''));
const isExcluded = name => excluded.some(e => name === e || (e.endsWith('*') && name.startsWith(e.slice(0, -1))) || name.startsWith(e + '/'));
const rows = new Map();
for (const [key, p] of Object.entries(lock.packages)) {
  if (!key.startsWith('node_modules/') || p.dev || p.devOptional || p.link) continue;   // only what ships: no dev dependencies
  const name = p.name || key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  if (isExcluded(name) || key.split('node_modules/').slice(1, -1).some(parent => isExcluded(parent.replace(/\/$/, '')))) continue;
  const lic = typeof p.license === 'string' ? p.license : 'see package';
  rows.set(name + '@' + p.version, { name, version: p.version, lic });
}
const sorted = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
let md = `# Third-party licenses\n\nnpm packages that ship inside BreachLab ${pkg.version}, generated from package-lock.json by \`node scripts/third-party.js\`. Their license texts are in the packages themselves (node_modules/<package>/LICENSE). Fonts, the BGE-M3 model and other components are listed in NOTICE.\n\n| Package | Version | License | Source |\n| --- | --- | --- | --- |\n`;
md += sorted.map(r => `| ${r.name} | ${r.version} | ${r.lic} | https://www.npmjs.com/package/${r.name}/v/${r.version} |`).join('\n') + '\n';
fs.writeFileSync(path.join(root, 'THIRD_PARTY_LICENSES.md'), md);
console.log(`third-party: ${sorted.length} packages written to THIRD_PARTY_LICENSES.md (excluded: ${excluded.join(', ')})`);
