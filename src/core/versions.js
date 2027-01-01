'use strict';

// Versions des pièces (fichiers remplacés) et des rapports (contenu figé), et leur comparaison.
const fs = require('fs');
const repo = require('./repo');
const report = require('./report');
const vault = require('./vault');
const { sha256 } = require('./integrity');

const MAX_TEXT = 2000000;
const MAX_CELLS = 4000000;

// Texte lu d'une pièce, borné : la comparaison se fait à l'écran.
function pieceContent(db, pieceId) {
  const row = db.prepare('SELECT texte_etat, texte_pages FROM piece WHERE id = ?').get(pieceId);
  const pages = [];
  let size = 0;
  let count = 0;
  for (const p of db.prepare('SELECT texte FROM texte_piece WHERE piece_id = ? ORDER BY page').iterate(pieceId)) {
    if (size >= MAX_TEXT) break;
    pages.push(p.texte);
    size += p.texte.length;
    count++;
  }
  return { texte: pages.join('\n').slice(0, MAX_TEXT), complet: row.texte_etat === 'lu' && count === row.texte_pages && size <= MAX_TEXT };
}

function list(db, pieceId) {
  return db.prepare('SELECT id, numero, fichier_nom, coalesce(taille, length(fichier)) AS taille, empreinte, empreinte_le, remplacee_le, texte <> \'\' AS a_texte, texte_complet FROM piece_version WHERE piece_id = ? ORDER BY numero DESC').all(pieceId);
}

const one = (db, versionId) => {
  const v = db.prepare('SELECT v.*, p.mission_id, p.titre FROM piece_version v JOIN piece p ON p.id = v.piece_id WHERE v.id = ?').get(versionId);
  if (!v) throw new Error('Version introuvable.');
  return v;
};

function extract(db, versionId, destination) {
  const v = one(db, versionId);
  if (v.coffre) {
    if (vault.extract(vault.locate(db.name, v.coffre), v.coffre_cle, v.taille, destination) !== v.empreinte) throw new Error('Le fichier de cette version ne correspond plus à son empreinte.');
  } else fs.writeFileSync(destination, v.fichier);
  repo.log(db, v.mission_id, `Version ${v.numero} de la pièce « ${v.titre} » exportée en clair`, new Date(), v.piece_id);
}

function forget(db, versionId) {
  const v = one(db, versionId);
  db.prepare('DELETE FROM piece_version WHERE id = ?').run(versionId);
  repo.log(db, v.mission_id, `Version ${v.numero} de la pièce « ${v.titre} » supprimée (empreinte ${v.empreinte})`, new Date(), v.piece_id);
  vault.sweep(db);
}

// Différences ligne à ligne (plus longue suite commune).
function diff(before, after) {
  const a = before.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  const b = after.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const out = a.slice(0, start).map((texte) => ({ type: '=', texte }));
  let approximate = false;
  if (x.length * y.length > MAX_CELLS) {
    // Trop long pour un alignement exact : on liste ce qui a disparu et ce qui est apparu.
    approximate = true;
    const inX = new Set(x);
    const inY = new Set(y);
    for (const texte of x) if (!inY.has(texte)) out.push({ type: '-', texte });
    for (const texte of y) if (!inX.has(texte)) out.push({ type: '+', texte });
  } else {
    const common = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) common[i][j] = x[i] === y[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { out.push({ type: '=', texte: x[i] }); i++; j++; }
      else if (i < x.length && (j >= y.length || common[i + 1][j] >= common[i][j + 1])) out.push({ type: '-', texte: x[i++] });
      else out.push({ type: '+', texte: y[j++] });
    }
  }
  out.push(...a.slice(a.length - end).map((texte) => ({ type: '=', texte })));
  return { lignes: out, approximate, retirees: out.filter((l) => l.type === '-').length, ajoutees: out.filter((l) => l.type === '+').length };
}

// Seules les lignes voisines d'un changement sont renvoyées à l'écran.
function excerpt(result, context = 2, max = 1500) {
  const keep = new Set();
  result.lignes.forEach((l, i) => {
    if (l.type === '=') return;
    for (let k = i - context; k <= i + context; k++) keep.add(k);
  });
  const lines = [];
  let skipped = 0;
  for (const [i, l] of result.lignes.entries()) {
    if (!keep.has(i)) { skipped++; continue; }
    if (skipped) lines.push({ type: '…', texte: `${skipped} ligne(s) identique(s)` });
    skipped = 0;
    lines.push(l);
    if (lines.length >= max) break;
  }
  return { ...result, lignes: lines, tronque: lines.length >= max };
}

// Compare une ancienne version d'une pièce à la suivante (`otherId`) ou au fichier actuel.
function comparePiece(db, versionId, otherId = null) {
  const v = one(db, versionId);
  let other;
  if (otherId) {
    other = one(db, otherId);
    if (other.piece_id !== v.piece_id) throw new Error('Ces versions ne sont pas de la même pièce.');
    other = { ...other, complet: other.texte_complet };
  } else {
    other = { ...db.prepare('SELECT fichier_nom, empreinte FROM piece WHERE id = ?').get(v.piece_id), ...pieceContent(db, v.piece_id) };
  }
  return {
    titre: v.titre,
    memeFichier: v.empreinte === other.empreinte,
    // Sans texte des deux côtés, il n'y a rien à comparer à l'écran.
    lisible: !!v.texte && !!other.texte,
    complet: !!v.texte_complet && !!other.complet,
    ...excerpt(diff(v.texte || '', other.texte || '')),
  };
}

// ── Rapports ──
const encode = (doc) => JSON.stringify(doc);
const decode = (json) => JSON.parse(json, (k, value) => (value && value.type === 'Buffer' && Array.isArray(value.data) ? Buffer.from(value.data) : value));

const plain = (doc) => doc.blocks.map((b) => {
  if (b.kind === 'field') return `${b.label} : ${b.text}`;
  if (b.kind === 'bullet') return `• ${b.text}`;
  if (b.kind === 'table') return [b.head, ...b.rows].map((r) => r.join(' | ')).join('\n');
  if (b.kind === 'image') return `[Photographie : ${b.alt}]`;
  if (b.kind === 'signature') return `Fait à ${b.place || '____'}, le ${b.date || '____'}`;
  return String(b.text ?? '');
}).join('\n');

const reports = (db, missionId) => db.prepare('SELECT id, nom, date, empreinte FROM rapport_version WHERE mission_id = ? ORDER BY id DESC').all(missionId);

function freeze(db, missionId, nom, now = new Date()) {
  const name = String(nom || '').trim();
  if (!name) throw new Error('Donnez un nom à cette version.');
  const json = encode(report.content(db, missionId));
  const hash = sha256(json);
  const id = Number(db.prepare('INSERT INTO rapport_version (mission_id, nom, date, contenu, empreinte) VALUES (?, ?, ?, ?, ?)').run(missionId, name, now.toISOString(), json, hash).lastInsertRowid);
  repo.log(db, missionId, `Rapport figé : « ${name} », empreinte ${hash}`);
  return id;
}

const frozen = (db, id) => {
  const v = db.prepare('SELECT * FROM rapport_version WHERE id = ?').get(id);
  if (!v) throw new Error('Version introuvable.');
  return v;
};

const document = (db, id) => {
  const v = frozen(db, id);
  if (sha256(v.contenu) !== v.empreinte) throw new Error('Cette version ne correspond plus à son empreinte.');
  return decode(v.contenu);
};

function compareReports(db, id, otherId = null) {
  const v = frozen(db, id);
  let other;
  if (otherId) {
    const o = frozen(db, otherId);
    if (o.mission_id !== v.mission_id) throw new Error('Ces versions ne sont pas du même dossier.');
    other = decode(o.contenu);
  } else other = report.content(db, v.mission_id);
  return excerpt(diff(plain(decode(v.contenu)), plain(other)));
}

function forgetReport(db, id) {
  const v = frozen(db, id);
  db.prepare('DELETE FROM rapport_version WHERE id = ?').run(id);
  repo.log(db, v.mission_id, `Version figée « ${v.nom} » du rapport supprimée (empreinte ${v.empreinte})`);
}

module.exports = { pieceContent, list, one, extract, forget, comparePiece, diff, reports, freeze, frozen, document, compareReports, forgetReport, plain, decode };
