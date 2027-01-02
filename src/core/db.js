'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3-multiple-ciphers');
const integrity = require('./integrity');
const recovery = require('./recovery');
const vault = require('./vault');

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
  // Les valeurs de départ ne sont posées qu'à la création des tables : ce qui est supprimé ne revient pas.
  const fresh = !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'etape'").get();
  db.exec(SCHEMA);
  if (fresh) require('./pilot').seed(db);
  // Colonnes ajoutées après la première version.
  const added = {
    mission: [['passage_acte', 'TEXT'], ['contact_id', 'INTEGER REFERENCES contact(id) ON DELETE SET NULL'], ['taux_horaire', 'REAL'], ['numero', 'TEXT'], ['juridiction', 'TEXT'], ['magistrat', 'TEXT'], ['resume', 'TEXT'], ['date_audience', 'TEXT'], ['consulte', 'TEXT'], ['bandeau', 'TEXT'], ['personne_statut', 'TEXT'], ['anamnese', 'TEXT'], ['retentissement', 'TEXT'], ['acte_nature', 'TEXT'], ['acte_date', 'TEXT'], ['code_service', 'TEXT'], ['chorus_juridiction', 'TEXT'], ['autorite', 'TEXT'], ['texte_ref', 'TEXT'], ['date_prestation', 'TEXT'], ['parcours', 'TEXT'], ['observations', 'TEXT'], ['evaluation_risque', 'TEXT'], ['justification', 'TEXT'], ['type_procedure', 'TEXT'], ['date_mandat', 'TEXT'], ['minute', 'TEXT'], ['consignation_date', 'TEXT'], ['prerapport_date', 'TEXT'], ['dires_limite', 'TEXT'], ['developpement', 'TEXT'], ['analyse_risques', 'TEXT'], ['recommandations', 'TEXT'], ['consignation_montant', 'REAL'], ['consignation_complement', 'REAL'], ['cloture_le', 'TEXT'], ['conservation_jusqu', 'TEXT'], ['cloture_note', 'TEXT'], ['etape_id', 'INTEGER REFERENCES etape(id) ON DELETE SET NULL']],
    texte_piece: [['corrige', 'INTEGER'], ['douteux', 'TEXT']],
    acteur: [['vehicules', 'TEXT'], ['concernee', 'TEXT'], ['parcours', 'TEXT'], ['naissance', 'TEXT'], ['lieu_naissance', 'TEXT'], ['profession', 'TEXT']],
    extrait: [['verification', 'TEXT']],
    rapprochement: [['retenu', 'TEXT']],
    hypothese: [['retenu', 'TEXT']],
    piece: [['etiquette', 'TEXT'], ['texte_etat', 'TEXT'], ['texte_pages', 'INTEGER'], ['lien', 'TEXT'], ['texte_force', 'INTEGER'], ['empreinte', 'TEXT'], ['empreinte_le', 'TEXT'], ['coffre', 'TEXT'], ['coffre_cle', 'TEXT'], ['taille', 'INTEGER'], ['uid', 'TEXT'], ['transcription', 'TEXT'], ['rangement', 'TEXT']],
    journal: [['piece_id', 'INTEGER']],
    echange: [['piece_ids', 'TEXT'], ['repond_a', 'INTEGER']],
    reglage: [['secours_pub', 'TEXT'], ['verification_le', 'TEXT'], ['verification_ok', 'INTEGER'], ['restauration_le', 'TEXT'], ['suivi_auto', 'INTEGER'], ['suivi_delai', 'INTEGER'], ['surligneurs', 'TEXT'], ['trames_proposees', 'INTEGER']],
    trame: [['type_entretien', 'TEXT']],
    entretien: [['type_entretien', 'TEXT']],
    piece_note: [['couleur', 'TEXT'], ['position', 'INTEGER']],
    frais: [['prestation', 'TEXT']],
    cabinet: [['diplomes', 'TEXT'], ['inscription', 'TEXT'], ['siret', 'TEXT'], ['iban', 'TEXT'], ['bic', 'TEXT'], ['tva_mention', 'TEXT'], ['tva_taux', 'REAL'], ['taux_km', 'REAL'], ['lieu', 'TEXT'], ['attestation', 'TEXT'], ['signature', 'BLOB'], ['categorie_chorus', 'TEXT'], ['tva_type', 'TEXT'], ['cour_appel', 'TEXT'], ['specialite', 'TEXT'], ['agrement_cnaps', 'TEXT'], ['autorisation_cnaps', 'TEXT'], ['assureur', 'TEXT'], ['police_rcp', 'TEXT'], ['mention_cnaps', 'TEXT']],
    evenement: [['heure', 'TEXT'], ['lieu', 'TEXT']],
    temps: [['facture', 'INTEGER NOT NULL DEFAULT 0'], ['auto', 'INTEGER']],
    evaluation: [['prochaine', 'TEXT']],
  };
  for (const [table, list] of Object.entries(added)) {
    const columns = new Set(db.pragma(`table_info(${table})`).map((c) => c.name));
    for (const [name, type] of list) if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  db.exec("UPDATE mission SET statut = 'En attente de pièces' WHERE statut = 'En attente'; UPDATE mission SET statut = 'Rapport rendu' WHERE statut = 'Rendue'");
  require('./trames').seed(db);
  db.openedAt = db.prepare('SELECT total_changes() AS n').get().n;
  // Lecture des PDF numérisés qui échouait dans le logiciel : ces pièces sont relues.
  db.prepare("UPDATE piece SET texte_etat = NULL WHERE texte_etat = 'échec : document is not defined'").run();
  // Identifiant stable des pièces qui n'en ont pas encore.
  const name = db.prepare('UPDATE piece SET uid = ? WHERE id = ?');
  for (const { id } of db.prepare('SELECT id FROM piece WHERE uid IS NULL').all()) name.run(require('./repo').pieceUid(), id);
  // Pièces jointes avant l'ajout des empreintes : calculées maintenant, et datées comme telles.
  const missing = db.prepare('SELECT id FROM piece WHERE fichier IS NOT NULL AND empreinte IS NULL').all();
  const content = db.prepare('SELECT fichier FROM piece WHERE id = ?');
  const note = db.prepare('UPDATE piece SET empreinte = ?, empreinte_le = ? WHERE id = ?');
  for (const { id } of missing) note.run(integrity.sha256(content.get(id).fichier), new Date().toISOString(), id);
  return db;
}

function create(file, password) {
  checkNewPassword(password);
  if (fs.existsSync(file)) throw new Error('Une base existe déjà.');
  return init(unlock(file, password));
}

function open(file, password) {
  if (!fs.existsSync(file)) throw new Error('Aucune base à ouvrir.');
  const db = init(unlock(file, password));
  // Changement de mot de passe interrompu : le fichier de secours est refait avec le mot de passe qui ouvre.
  const pending = `${recovery.sidecar(file)}.nouveau`;
  if (fs.existsSync(pending)) {
    const publicKey = db.prepare('SELECT secours_pub AS k FROM reglage WHERE id = 1').get().k;
    if (publicKey) recovery.write(recovery.sidecar(file), recovery.seal(publicKey, password));
    fs.rmSync(pending, { force: true });
  }
  return db;
}

function changePassword(db, file, current, next) {
  unlock(file, current, { readonly: true }).close();
  checkNewPassword(next);
  // La clé de secours reste valable : son fichier est refait avec la clé publique.
  const publicKey = db.prepare('SELECT secours_pub AS k FROM reglage WHERE id = 1').get().k;
  const sealed = publicKey && recovery.seal(publicKey, next);
  // Le nouveau fichier de secours est écrit avant le changement : une coupure à tout moment
  // laisse l'un des deux fichiers en accord avec la base.
  const pending = `${recovery.sidecar(file)}.nouveau`;
  if (sealed) recovery.write(pending, sealed);
  try {
    db.pragma(`rekey=${quote(next)}`);
  } catch (err) {
    fs.rmSync(pending, { force: true });
    throw err;
  }
  if (sealed) fs.renameSync(pending, recovery.sidecar(file));
}

// Crée une clé de secours et la renvoie : c'est la seule fois qu'elle existe en clair.
function createRecoveryKey(db, file, password) {
  verify(file, password);
  const { key, publicKey } = recovery.generate();
  recovery.write(recovery.sidecar(file), recovery.seal(publicKey, password));
  db.prepare('UPDATE reglage SET secours_pub = ? WHERE id = 1').run(publicKey);
  return key;
}

// Mot de passe perdu : la clé de secours ouvre la base, qui reçoit un nouveau mot de passe.
function recover(file, key, next) {
  checkNewPassword(next);
  const pending = `${recovery.sidecar(file)}.nouveau`;
  let current = recovery.unseal(recovery.sidecar(file), key);
  if (fs.existsSync(pending)) {
    try {
      unlock(file, current, { readonly: true }).close();
    } catch {
      current = recovery.unseal(pending, key);
    }
  }
  const db = open(file, current);
  try {
    changePassword(db, file, current, next);
  } finally {
    db.close();
  }
}

// La copie emporte le fichier de secours, qui va avec le même mot de passe.
function copyWithKey(source, destination) {
  fs.copyFileSync(source, destination);
  const key = recovery.sidecar(source);
  if (fs.existsSync(key)) fs.copyFileSync(key, recovery.sidecar(destination));
  else fs.rmSync(recovery.sidecar(destination), { force: true });
}

// Copie chiffrée avec le même mot de passe (aucune écriture en cours : tout est synchrone).
function backup(file, destination, db) {
  if (path.resolve(destination) === path.resolve(file)) throw new Error('Choisissez un autre emplacement.');
  if (db) vault.copy(file, vault.referenced(db), vault.dirOf(destination));
  copyWithKey(file, destination);
}

// Remplace la base par une sauvegarde, après avoir vérifié son mot de passe.
// L'ancienne base est conservée à côté.
function restore(file, source, password) {
  const copy = unlock(source, password, { readonly: true });
  const large = vault.referenced(copy);
  copy.close();
  // Rien n'est remplacé si un grand fichier de la sauvegarde manque.
  for (const id of large) vault.locate(source, id);
  vault.copy(source, large, vault.dirOf(file));
  let previous = null;
  if (fs.existsSync(file)) {
    previous = `${file}.avant-restauration-${Date.now()}`;
    copyWithKey(file, previous);
  }
  copyWithKey(source, file);
  return previous;
}

// Essai de restauration sans rien remplacer : la copie est ouverte et relue en entier.
function testBackup(source, password) {
  const copy = unlock(source, password, { readonly: true });
  try {
    return integrity.check(copy);
  } finally {
    copy.close();
  }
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
  // Les grands fichiers ne changent jamais : chacun n'est copié qu'une fois, pour toutes les copies.
  vault.copy(file, vault.referenced(db), path.join(folder, 'fichiers'));
  fs.copyFileSync(file, `${target}.partiel`);
  // Relue sur le support et comparée à l'original : une copie abîmée n'est pas gardée.
  if (integrity.fileHash(`${target}.partiel`) !== integrity.fileHash(file)) {
    fs.rmSync(`${target}.partiel`);
    throw new Error('La copie diffère de l’original. Vérifiez le support de sauvegarde.');
  }
  fs.renameSync(`${target}.partiel`, target);
  if (fs.existsSync(recovery.sidecar(file))) fs.copyFileSync(recovery.sidecar(file), recovery.sidecar(target));
  for (const old of autoBackups(folder).slice(0, -KEPT)) {
    fs.rmSync(path.join(folder, old));
    fs.rmSync(recovery.sidecar(path.join(folder, old)), { force: true });
  }
  return target;
}

// Rien à sauvegarder si la base n'a pas été modifiée depuis son ouverture.
const hasChanges = (db) => db.prepare('SELECT total_changes() AS n').get().n > db.openedAt;

module.exports = { createRecoveryKey, recover, testBackup, verify, autoFolder, setAutoFolder, autoBackups, autoBackup, hasChanges, create, open, changePassword, backup, restore, MIN_PASSWORD };
