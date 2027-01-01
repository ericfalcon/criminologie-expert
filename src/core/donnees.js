'use strict';

// Dossier des données. Le logiciel a changé de nom : une base déjà créée reste là où elle est.
const fs = require('fs');
const path = require('path');

const ANCIENS = ['criminologie-expert', 'Criminologie Expert'];

function dataDir({ appData, portableDir }) {
  const [parent, names, fresh] = portableDir
    ? [portableDir, ['Criminologie-Data'], 'Syndesinoema-Data']
    : [appData, ANCIENS, 'Syndesinoema'];
  const old = names.map((n) => path.join(parent, n)).find((dir) => fs.existsSync(path.join(dir, 'dossiers.db')));
  return old || path.join(parent, fresh);
}

// Version « en dossier » : un fichier portable.txt à côté du programme garde les données avec lui.
const folderOf = (execPath) => (fs.existsSync(path.join(path.dirname(execPath), 'portable.txt')) ? path.dirname(execPath) : undefined);

module.exports = { dataDir, folderOf };
