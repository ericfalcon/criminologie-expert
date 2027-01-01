'use strict';
// Le Node qui compile est livré avec le logiciel, pour lire les très gros PDF (licence MIT).
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'build', 'node');
fs.mkdirSync(dir, { recursive: true });
fs.copyFileSync(process.execPath, path.join(dir, process.platform === 'win32' ? 'node.exe' : 'node'));
