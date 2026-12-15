#!/usr/bin/env node
// Sets the URL of the demo video (for example the YouTube link) in one step:
//   web/demo.config.json  -> videoUrl (web demo banner and dialog, Hugging Face model card)
//   README.md             -> the video block between <!-- video --> and <!-- /video -->
//
//   node scripts/set-video.js https://www.youtube.com/watch?v=XXXXXXXXXXX
//   node scripts/set-video.js --clear
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const arg = process.argv[2];
if (!arg) {
  console.error('Usage: node scripts/set-video.js <https://...> | --clear');
  process.exit(1);
}
const url = arg === '--clear' ? '' : arg.trim();
if (url && !/^https:\/\/[^\s"'<>]+$/.test(url)) {
  console.error('The video URL must start with https:// and contain no spaces or quotes.');
  process.exit(1);
}

// 1. web/demo.config.json
const cfgFile = path.join(root, 'web', 'demo.config.json');
const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
cfg.videoUrl = url;
fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n');

// 2. README.md video block
const readmeFile = path.join(root, 'README.md');
const readme = fs.readFileSync(readmeFile, 'utf8');
const re = /<!-- video -->[\s\S]*?<!-- \/video -->/;
if (!re.test(readme)) {
  console.error('README.md has no <!-- video --> ... <!-- /video --> block; only demo.config.json was updated.');
  process.exit(1);
}
const poster = '<img src="docs/images/breachlab-video-poster.png" alt="BreachLab in two minutes" width="100%">';
const block = url
  ? `<!-- video -->\n<p align="center"><a href="${url}">${poster}</a></p>\n<p align="center"><b><a href="${url}">▶ Watch BreachLab in two minutes</a></b></p>\n<!-- /video -->`
  : `<!-- video -->\n<p align="center">${poster}</p>\n<p align="center"><i>The two-minute video follows on YouTube.</i></p>\n<!-- /video -->`;
fs.writeFileSync(readmeFile, readme.replace(re, block));

console.log(url ? `Video URL set: ${url}` : 'Video URL cleared.');
console.log('Updated web/demo.config.json and README.md. The model card and the Space pick it up on the next publish.');
