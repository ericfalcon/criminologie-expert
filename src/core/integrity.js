'use strict';

const crypto = require('crypto');
const fs = require('fs');
const vault = require('./vault');

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

// Empreinte d'un fichier de toute taille, lu par morceaux.
function fileHash(file) {
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.alloc(4 * 1024 * 1024);
  const descriptor = fs.openSync(file, 'r');
  try {
    for (let n = fs.readSync(descriptor, buffer); n; n = fs.readSync(descriptor, buffer)) hash.update(buffer.subarray(0, n));
  } finally {
    fs.closeSync(descriptor);
  }
  return hash.digest('hex');
}

// Contrôle la base puis relit chaque fichier joint et le compare à l'empreinte notée à l'import.
function check(db) {
  const problems = db.pragma('integrity_check').map((r) => r.integrity_check).filter((m) => m !== 'ok')
    .map((m) => `Base de données : ${m}`);
  const stored = db.pragma('table_info(piece)').some((c) => c.name === 'empreinte');
  let pieces = 0;
  const large = db.pragma('table_info(piece)').some((c) => c.name === 'coffre')
    ? db.prepare('SELECT p.cote, p.titre, p.coffre, p.coffre_cle, p.taille, p.empreinte, m.reference FROM piece p JOIN mission m ON m.id = p.mission_id WHERE p.coffre IS NOT NULL').all()
    : [];
  for (const p of large) {
    pieces++;
    const name = [p.cote, p.titre].filter(Boolean).join(' – ');
    try {
      if (vault.hashOf(vault.locate(db.name, p.coffre), p.coffre_cle, p.taille) !== p.empreinte) throw new Error();
    } catch {
      problems.push(`${p.reference} : le grand fichier de la pièce « ${name} » est absent ou altéré.`);
    }
  }
  // Une pièce à la fois : les fichiers peuvent être volumineux.
  const read = db.prepare(`SELECT p.cote, p.titre, p.fichier, ${stored ? 'p.empreinte' : 'NULL AS empreinte'}, m.reference FROM piece p JOIN mission m ON m.id = p.mission_id WHERE p.id = ?`);
  for (const { id } of db.prepare('SELECT id FROM piece WHERE fichier IS NOT NULL').all()) {
    const p = read.get(id);
    pieces++;
    if (p.empreinte && sha256(p.fichier) !== p.empreinte) {
      problems.push(`${p.reference} : le fichier de la pièce « ${[p.cote, p.titre].filter(Boolean).join(' – ')} » ne correspond plus à son empreinte.`);
    }
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'piece_version'").get()) {
    const version = db.prepare('SELECT v.*, p.titre, m.reference FROM piece_version v JOIN piece p ON p.id = v.piece_id JOIN mission m ON m.id = p.mission_id WHERE v.id = ?');
    for (const { id } of db.prepare('SELECT id FROM piece_version').all()) {
      const v = version.get(id);
      try {
        const hash = v.coffre ? vault.hashOf(vault.locate(db.name, v.coffre), v.coffre_cle, v.taille) : sha256(v.fichier);
        if (hash !== v.empreinte) throw new Error();
      } catch {
        problems.push(`${v.reference} : la version ${v.numero} de la pièce « ${v.titre} » est absente ou altérée.`);
      }
    }
    for (const r of db.prepare('SELECT r.nom, r.contenu, r.empreinte, m.reference FROM rapport_version r JOIN mission m ON m.id = r.mission_id').iterate()) {
      if (sha256(r.contenu) !== r.empreinte) problems.push(`${r.reference} : le rapport figé « ${r.nom} » ne correspond plus à son empreinte.`);
    }
  }
  return { missions: db.prepare('SELECT count(*) AS n FROM mission').get().n, pieces, problems };
}

module.exports = { sha256, fileHash, check };
