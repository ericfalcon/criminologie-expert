'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../src/core/db');
const repo = require('../src/core/repo');
const report = require('../src/core/report');
const demo = require('../src/core/demo');
const { TYPES } = require('../src/core/types');

const PASSWORD = "mot de passe d'essai";
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crim-')), 'dossiers.db');

test('la base est chiffrée et refuse un mauvais mot de passe', () => {
  const file = tmp();
  assert.throws(() => store.create(file, 'court'), /au moins/);
  const db = store.create(file, PASSWORD);
  repo.save(db, 'mission', { reference: 'R', titre: 'SECRET-EN-CLAIR' });
  db.close();
  const raw = fs.readFileSync(file);
  assert.ok(!raw.includes('SQLite format'));
  assert.ok(!raw.includes('SECRET-EN-CLAIR'));
  assert.throws(() => store.open(file, 'mauvais mot de passe'), /incorrect/);
  store.open(file, PASSWORD).close();
});

test('changement de mot de passe, sauvegarde et restauration', () => {
  const file = tmp();
  let db = store.create(file, PASSWORD);
  repo.save(db, 'mission', { reference: 'AVANT', titre: 't' });
  const copy = `${file}.copie`;
  store.backup(file, copy);
  assert.throws(() => store.changePassword(db, file, 'faux mot de passe', 'nouveau mot de passe'), /incorrect/);
  store.changePassword(db, file, PASSWORD, 'nouveau mot de passe');
  repo.save(db, 'mission', { reference: 'APRES', titre: 't' });
  db.close();
  assert.throws(() => store.open(file, PASSWORD), /incorrect/);
  assert.throws(() => store.restore(file, copy, 'nouveau mot de passe'), /incorrect/);
  const previous = store.restore(file, copy, PASSWORD);
  assert.ok(fs.existsSync(previous));
  db = store.open(file, PASSWORD);
  assert.deepStrictEqual(repo.list(db, 'mission').map((m) => m.reference), ['AVANT']);
  db.close();
});

test('évaluation figée, sources limitées à la mission, suppression en cascade', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const [evaluation] = repo.list(db, 'evaluation', m.id);
  const [cotation] = repo.list(db, 'cotation', evaluation.id);
  const [grille] = repo.list(db, 'grille');
  repo.remove(db, 'grille', grille.id);
  assert.strictEqual(repo.list(db, 'cotation', evaluation.id).length, 5);

  const other = repo.save(db, 'mission', { reference: 'B', titre: 't' });
  const foreign = repo.save(db, 'piece', { mission_id: other.id, titre: 'autre' });
  assert.throws(() => repo.save(db, 'cotation', { id: cotation.id, piece_id: foreign.id }), /autre mission/);
  assert.throws(() => repo.save(db, 'evenement', { mission_id: m.id, date: '2027-01-01', description: 'x', piece_id: foreign.id }), /autre mission/);
  assert.strictEqual(repo.get(db, 'cotation', cotation.id).piece_id, null);
  assert.throws(() => repo.list(db, 'sqlite_master'), /Table inconnue/);

  assert.strictEqual(repo.list(db, 'dimension').length, 4);
  assert.throws(() => repo.remove(db, 'dimension', 1), /impossible/);
  assert.throws(() => repo.save(db, 'dimension', { nom: 'Cinquième' }), /impossible/);
  assert.throws(() => repo.save(db, 'facteur', { mission_id: m.id, dimension_id: 1, description: 'x', piece_id: foreign.id }), /autre mission/);
  repo.remove(db, 'mission', m.id);
  assert.strictEqual(repo.list(db, 'cotation', evaluation.id).length, 0);
  db.close();
});

test('chaque type de mission produit un rapport', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  repo.save(db, 'constat', { mission_id: m.id, categorie: 'Incohérence', description: 'x' });
  repo.save(db, 'seance', { mission_id: m.id, intitule: 'x', participants: 8 });
  for (const type of TYPES) {
    repo.save(db, 'mission', { id: m.id, type: type.nom });
    assert.ok((await report.toBuffer(db, m.id)).length > 3000, type.nom);
  }
  db.close();
});

test('pièce jointe et rapport Word', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const [piece] = repo.list(db, 'piece', m.id);
  const source = path.join(os.tmpdir(), `piece-${process.pid}.txt`);
  fs.writeFileSync(source, 'contenu');
  assert.strictEqual(repo.attachFile(db, piece.id, source).fichier_nom, path.basename(source));
  assert.strictEqual(repo.readFile(db, piece.id).contenu.toString(), 'contenu');
  assert.strictEqual(repo.list(db, 'piece', m.id)[0].fichier, undefined);
  const buffer = await report.toBuffer(db, m.id);
  assert.strictEqual(buffer.subarray(0, 2).toString(), 'PK');
  fs.writeFileSync(process.env.REPORT_OUT || path.join(os.tmpdir(), `rapport-${process.pid}.docx`), buffer);
  db.close();
});
