'use strict';
// Vérifie, dans le logiciel compilé, que le Node livré sait lire un PDF avec les modules livrés.
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');

const resources = path.resolve(process.argv[2]);
const child = fork(path.join(resources, 'app.asar.unpacked', 'src', 'core', 'reader.js'), [], {
  execPath: path.join(resources, process.platform === 'win32' ? 'node.exe' : 'node'), execArgv: [],
});
let pages = 0;
const timer = setTimeout(() => { console.error('Pas de réponse du lecteur.'); process.exit(1); }, 60000);
child.on('message', (m) => {
  if (m.page) { pages++; child.send({ ack: true }); return; }
  clearTimeout(timer);
  console.log(m.error || `Lecteur vérifié : ${pages} page(s).`);
  child.kill();
  process.exit(m.error || !pages ? 1 : 0);
});
child.send({ id: 1, name: 'essai.pdf', from: 1, data: fs.readFileSync(path.join(__dirname, '..', 'src', 'assets', 'demo', 'le-petit-parisien-1933-09-30.pdf')) });
