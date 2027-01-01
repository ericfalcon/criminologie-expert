'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3-multiple-ciphers');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
const MIN_PASSWORD = 10;

const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Vérifie le mot de passe sans toucher à la base ouverte.
function verify(file, password) {
  unlock(file, password, { readonly: true }).close();
}

function checkNewPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error(`Le mot de passe doit compter au moins ${MIN_PASSWORD} caractères.`);
  }
}

// Ouvre la base chiffrée et vérifie le mot de passe.
function unlock(file, password, options) {
  const db = new Database(file, options);
  try {
    db.pragma("cipher='sqlcipher'");
    db.pragma(`key=${quote(password)}`);
    db.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (err) {
    db.close();
    if (err.code === 'SQLITE_NOTADB') throw new Error('Mot de passe incorrect.');
    throw err;
  }
  return db;
}

function init(db) {
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  // Colonnes ajoutées après la première version.
  const added = {
    mission: [['passage_acte', 'TEXT'], ['contact_id', 'INTEGER REFERENCES contact(id) ON DELETE SET NULL'], ['taux_horaire', 'REAL'], ['numero', 'TEXT'], ['juridiction', 'TEXT'], ['magistrat', 'TEXT'], ['resume', 'TEXT'], ['date_audience', 'TEXT'], ['consulte', 'TEXT'], ['bandeau', 'TEXT'], ['personne_statut', 'TEXT'], ['anamnese', 'TEXT'], ['retentissement', 'TEXT'], ['acte_nature', 'TEXT'], ['acte_date', 'TEXT'], ['code_service', 'TEXT'], ['chorus_juridiction', 'TEXT'], ['autorite', 'TEXT'], ['texte_ref', 'TEXT'], ['date_prestation', 'TEXT'], ['parcours', 'TEXT'], ['observations', 'TEXT'], ['evaluation_risque', 'TEXT'], ['justification', 'TEXT'], ['type_procedure', 'TEXT'], ['date_mandat', 'TEXT'], ['minute', 'TEXT'], ['consignation_date', 'TEXT'], ['prerapport_date', 'TEXT'], ['dires_limite', 'TEXT'], ['developpement', 'TEXT'], ['analyse_risques', 'TEXT'], ['recommandations', 'TEXT'], ['consignation_montant', 'REAL'], ['consignation_complement', 'REAL']],
    acteur: [['vehicules', 'TEXT']],
    piece: [['etiquette', 'TEXT'], ['texte_etat', 'TEXT'], ['texte_pages', 'INTEGER'], ['lien', 'TEXT'], ['texte_force', 'INTEGER']],
    frais: [['prestation', 'TEXT']],
    cabinet: [['diplomes', 'TEXT'], ['inscription', 'TEXT'], ['siret', 'TEXT'], ['iban', 'TEXT'], ['bic', 'TEXT'], ['tva_mention', 'TEXT'], ['tva_taux', 'REAL'], ['taux_km', 'REAL'], ['lieu', 'TEXT'], ['attestation', 'TEXT'], ['signature', 'BLOB'], ['categorie_chorus', 'TEXT'], ['tva_type', 'TEXT'], ['cour_appel', 'TEXT'], ['specialite', 'TEXT'], ['agrement_cnaps', 'TEXT'], ['autorisation_cnaps', 'TEXT'], ['assureur', 'TEXT'], ['police_rcp', 'TEXT'], ['mention_cnaps', 'TEXT']],
    evenement: [['heure', 'TEXT'], ['lieu', 'TEXT']],
    temps: [['facture', 'INTEGER NOT NULL DEFAULT 0']],
    evaluation: [['prochaine', 'TEXT']],
  };
  for (const [table, list] of Object.entries(added)) {
    const columns = new Set(db.pragma(`table_info(${table})`).map((c) => c.name));
    for (const [name, type] of list) if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  db.exec("UPDATE mission SET statut = 'En attente de pièces' WHERE statut = 'En attente'; UPDATE mission SET statut = 'Rapport rendu' WHERE statut = 'Rendue'");
  db.openedAt = db.prepare('SELECT total_changes() AS n').get().n;
  return db;
}

function create(file, password) {
  checkNewPassword(password);
  if (fs.existsSync(file)) throw new Error('Une base existe déjà.');
  return init(unlock(file, password));
}

function open(file, password) {
  if (!fs.existsSync(file)) throw new Error('Aucune base à ouvrir.');
  return init(unlock(file, password));
}

function changePassword(db, file, current, next) {
  unlock(file, current, { readonly: true }).close();
  checkNewPassword(next);
  db.pragma(`rekey=${quote(next)}`);
}

// Copie chiffrée avec le même mot de passe (aucune écriture en cours : tout est synchrone).
function backup(file, destination) {
  if (path.resolve(destination) === path.resolve(file)) throw new Error('Choisissez un autre emplacement.');
  fs.copyFileSync(file, destination);
}

// Remplace la base par une sauvegarde, après avoir vérifié son mot de passe.
// L'ancienne base est conservée à côté.
function restore(file, source, password) {
  unlock(source, password, { readonly: true }).close();
  let previous = null;
  if (fs.existsSync(file)) {
    previous = `${file}.avant-restauration-${Date.now()}`;
    fs.copyFileSync(file, previous);
  }
  fs.copyFileSync(source, file);
  return previous;
}

const AUTO = /^criminologie-auto-\d{4}-\d{2}-\d{2}_\d{6}-\d{3}\.db$/;
const KEPT = 10;

const autoFolder = (db) => db.prepare('SELECT dossier_sauvegarde AS d FROM reglage WHERE id = 1').get().d;

function setAutoFolder(db, folder) {
  db.prepare('UPDATE reglage SET dossier_sauvegarde = ? WHERE id = 1').run(folder || null);
}

function autoBackups(folder) {
  return fs.readdirSync(folder).filter((n) => AUTO.test(n)).sort();
}

// Copie la base dans le dossier choisi et ne garde que les dernières copies automatiques.
// Les autres fichiers du dossier ne sont jamais touchés.
function autoBackup(db, file, now = new Date()) {
  const folder = autoFolder(db);
  if (!folder) return null;
  if (!fs.existsSync(folder)) throw new Error(`Dossier de sauvegarde introuvable : ${folder}. Le support est-il branché ?`);
  const stamp = now.toISOString().replace('T', '_').replace(/:/g, '').replace('.', '-').replace('Z', '');
  const target = path.join(folder, `criminologie-auto-${stamp}.db`);
  // Écriture puis renommage : une copie interrompue n'est pas prise pour une sauvegarde.
  fs.copyFileSync(file, `${target}.partiel`);
  fs.renameSync(`${target}.partiel`, target);
  for (const old of autoBackups(folder).slice(0, -KEPT)) fs.rmSync(path.join(folder, old));
  return target;
}

// Rien à sauvegarder si la base n'a pas été modifiée depuis son ouverture.
const hasChanges = (db) => db.prepare('SELECT total_changes() AS n').get().n > db.openedAt;

module.exports = { verify, autoFolder, setAutoFolder, autoBackups, autoBackup, hasChanges, create, open, changePassword, backup, restore, MIN_PASSWORD };
