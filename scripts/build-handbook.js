#!/usr/bin/env node
// Turns src/manual/handbook.md into src/manual/handbook.js (loaded by the app; file:// cannot be fetched).
'use strict';
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'src', 'manual', 'handbook.md');
const out = path.join(__dirname, '..', 'src', 'manual', 'handbook.js');
const md = fs.readFileSync(src, 'utf8');
const js = `// Generated from handbook.md by scripts/build-handbook.js - edit the .md file, not this one.\nwindow.HANDBOOK = ${JSON.stringify(md)};\n`;
if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== js) { fs.writeFileSync(out, js); console.log('handbook: src/manual/handbook.js updated'); }
