#!/usr/bin/env node
// Applies build/release.json to package.json (name, version, licence, artifact name).
// Runs automatically before `npm start` and `npm run dist`; run it alone with `npm run release`.
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const releaseFile = path.join(root, 'build', 'release.json');
const pkgFile = path.join(root, 'package.json');

function fail(msg) {
  console.error(`release: ${msg}`);
  process.exit(1);
}

let rel;
try { rel = JSON.parse(fs.readFileSync(releaseFile, 'utf8')); } catch (e) { fail(`cannot read build/release.json: ${e.message}`); }

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;
const URL = /^https:\/\/[^\s]+$/;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

if (!NAME.test(rel.productName || '')) fail('productName: 1-60 characters, letters, digits, space, dot, underscore or hyphen');
if (!SEMVER.test(rel.version || '')) fail(`version "${rel.version}" is not MAJOR.MINOR.PATCH (e.g. 2.1.0 or 2.1.0-beta.1)`);
if (rel.website && !URL.test(rel.website)) fail('website must start with https://');
if (rel.repository && !URL.test(rel.repository)) fail('repository must start with https://');
if (rel.email && !EMAIL.test(rel.email)) fail('email is not a valid address');
if (rel.releaseDate && !/^\d{4}-\d{2}-\d{2}$/.test(rel.releaseDate)) fail('releaseDate must be YYYY-MM-DD');

const fileSlug = rel.productName.trim().replace(/\s+/g, '-');               // e.g. speedbrain-Cloud-Simulator
const npmName = fileSlug.toLowerCase().replace(/[^a-z0-9._-]/g, '-');       // e.g. speedbrain-cloud-simulator

const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const before = JSON.stringify(pkg);

pkg.name = npmName;
pkg.productName = rel.productName;
pkg.version = rel.version;
if (rel.website) pkg.homepage = rel.website;
pkg.author = [rel.author || '', rel.email ? `<${rel.email}>` : '', rel.website ? `(${rel.website})` : ''].filter(Boolean).join(' ');
pkg.license = rel.license && rel.license.trim() ? rel.license.trim() : 'SEE LICENSE IN LICENSE';
// A full GitHub repository URL (owner/repo) is recorded for npm and electron-builder.
if (rel.repository && /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(rel.repository)) pkg.repository = { type: 'git', url: rel.repository.replace(/\/$/, '') + (rel.repository.endsWith('.git') ? '' : '.git') };
else delete pkg.repository;
pkg.build = pkg.build || {};
pkg.build.productName = rel.productName;
pkg.build.portable = Object.assign({}, pkg.build.portable, { artifactName: `${fileSlug}-\${version}-portable.exe` });

if (JSON.stringify(pkg) !== before) {
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  console.log(`release: package.json updated -> ${rel.productName} ${rel.version} (${pkg.license})`);
} else {
  console.log(`release: ${rel.productName} ${rel.version} (package.json already up to date)`);
}

// Citation (CITATION.cff and the "How to cite" section of README.md) follows the release version and date.
const year = (rel.releaseDate || new Date().toISOString().slice(0, 10)).slice(0, 4);
const cffFile = path.join(root, 'CITATION.cff');
if (fs.existsSync(cffFile)) {
  const cff = fs.readFileSync(cffFile, 'utf8');
  let next = cff.replace(/^version: ".*"$/m, `version: "${rel.version}"`);
  if (rel.releaseDate) next = next.replace(/^date-released: ".*"$/m, `date-released: "${rel.releaseDate}"`);
  if (rel.license) next = next.replace(/^license: .*$/m, `license: ${rel.license.trim()}`);
  if (next !== cff) { fs.writeFileSync(cffFile, next); console.log(`release: CITATION.cff -> ${rel.version}`); }
}
const readmeFile = path.join(root, 'README.md');
if (fs.existsSync(readmeFile)) {
  const md = fs.readFileSync(readmeFile, 'utf8');
  const next = md
    .replace(/(\*BreachLab\* \(Version )[^)]+(\) \[Computer software\])/, `$1${rel.version}$2`)
    .replace(/(Loschnig, J\. \()\d{4}(\)\. \*BreachLab\*)/, `$1${year}$2`)
    .replace(/(  version   = \{)[^}]+(\})/, `$1${rel.version}$2`)
    .replace(/(  year      = \{)\d{4}(\})/, `$1${year}$2`);
  if (next !== md) { fs.writeFileSync(readmeFile, next); console.log(`release: README citation -> ${rel.version}`); }
}
