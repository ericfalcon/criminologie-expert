'use strict';

const markup = require('./markup');
const fs = require('fs');
const path = require('path');
const { SECTIONS, typeDe } = require('./types');
const { sha256 } = require('./integrity');
const vault = require('./vault');
const crypto = require('crypto');

const pieceUid = () => `PC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

const MAX_FILE = 200 * 1024 * 1024;

// Seules ces tables et colonnes sont accessibles à l'interface.
const TABLES = {
  mission: { cols: ['reference', 'titre', 'type', 'commanditaire', 'statut', 'date_mission', 'echeance', 'questions', 'personne_nom', 'personne_naissance', 'personne_infos', 'contexte', 'passage_acte', 'methodologie', 'discussion', 'conclusions', 'contact_id', 'taux_horaire', 'numero', 'juridiction', 'magistrat', 'resume', 'date_audience', 'bandeau', 'personne_statut', 'anamnese', 'retentissement', 'acte_nature', 'acte_date', 'code_service', 'chorus_juridiction', 'autorite', 'texte_ref', 'date_prestation', 'parcours', 'observations', 'evaluation_risque', 'justification', 'type_procedure', 'date_mandat', 'minute', 'consignation_date', 'prerapport_date', 'dires_limite', 'developpement', 'analyse_risques', 'recommandations', 'consignation_montant', 'consignation_complement'], order: 'echeance IS NULL, echeance, id DESC' },
  contact: { cols: ['nom', 'qualite', 'email', 'telephone', 'adresse', 'note'], order: 'nom' },
  constat: { parent: 'mission_id', cols: ['categorie', 'description', 'priorite', 'recommandation', 'piece_id'], order: "CASE priorite WHEN 'Haute' THEN 0 WHEN 'Moyenne' THEN 1 ELSE 2 END, id" },
  seance: { parent: 'mission_id', cols: ['date', 'intitule', 'public', 'participants', 'duree_min', 'objectifs', 'contenu', 'bilan'], order: 'date, id' },
  cabinet: {
    cols: ['nom', 'titre', 'adresse', 'contact', 'mention', 'diplomes', 'inscription', 'siret', 'iban', 'bic', 'tva_mention', 'tva_taux', 'taux_km', 'lieu', 'attestation', 'categorie_chorus', 'tva_type', 'cour_appel', 'specialite', 'agrement_cnaps', 'autorisation_cnaps', 'assureur', 'police_rcp', 'mention_cnaps'],
    select: 'id, nom, titre, adresse, contact, mention, diplomes, inscription, siret, iban, bic, tva_mention, tva_taux, taux_km, lieu, attestation, categorie_chorus, tva_type, cour_appel, specialite, agrement_cnaps, autorisation_cnaps, assureur, police_rcp, mention_cnaps, signature IS NOT NULL AS a_signature',
    order: 'id',
    fixed: true,
  },
  vacation: { parent: 'mission_id', cols: ['date', 'debut', 'fin', 'lieu', 'meteo', 'constat', 'piece_id'], order: 'date, debut, id' },
  reunion: { parent: 'mission_id', cols: ['date', 'lieu', 'objet', 'presents'], order: 'date, id' },
  dire: { parent: 'mission_id', cols: ['avocat', 'date_reception', 'resume', 'reponse'], order: 'date_reception, id' },
  scelle: { parent: 'mission_id', cols: ['numero', 'description', 'etat', 'date_ouverture', 'date_restitution'], order: 'numero, id' },
  extrait: { parent: 'mission_id', cols: ['piece_id', 'page', 'texte', 'auteur', 'statut', 'evenement_id', 'commentaire', 'retenu', 'verification'], order: 'piece_id, page, id' },
  rapprochement: { parent: 'mission_id', cols: ['objet', 'relation', 'extrait_a', 'extrait_b', 'etat', 'note', 'retenu'], order: "etat <> 'À éclaircir', id" },
  hypothese: { parent: 'mission_id', cols: ['enonce', 'degre', 'motif', 'retenu'], select: 'id, mission_id, enonce, degre, motif, retenu, historique', order: 'id' },
  element: { parent: 'mission_id', cols: ['hypothese_id', 'sens', 'texte', 'extrait_id'], order: 'hypothese_id, sens DESC, id' },
  lacune: { parent: 'mission_id', cols: ['question', 'manque', 'demarche', 'etat'], order: "etat <> 'Ouverte', id" },
  pseudonyme: { parent: 'mission_id', cols: ['terme', 'remplacement'], order: 'remplacement, terme' },
  etape: { cols: ['nom', 'ordre'], order: 'ordre IS NULL, ordre, id' },
  tache: { parent: 'mission_id', cols: ['titre', 'personne', 'echeance', 'priorite', 'etat', 'relance', 'note'], order: "etat = 'Faite', echeance IS NULL, echeance, id" },
  modele_controle: { cols: ['type', 'libelle', 'ordre'], order: 'ordre IS NULL, ordre, id' },
  controle: { parent: 'mission_id', cols: ['libelle', 'fait', 'note'], order: 'id' },
  decision: { parent: 'mission_id', cols: ['date', 'decision', 'raison'], order: 'date DESC, id DESC' },
  echange: { parent: 'mission_id', cols: ['date', 'sens', 'moyen', 'expediteur', 'destinataires', 'objet', 'resume', 'accuse', 'relance', 'repond_a'], select: 'id, mission_id, date, sens, moyen, expediteur, destinataires, objet, resume, accuse, relance, repond_a, jointes, source_piece_id', order: "sens <> 'Brouillon', date DESC, id DESC" },
  attendue: { parent: 'mission_id', cols: ['libelle', 'demandee_a', 'date_demande', 'relance', 'etat', 'piece_id', 'note'], order: "etat <> 'Attendue', relance IS NULL, relance, id" },
  convocation: { parent: 'mission_id', cols: ['date', 'heure', 'lieu', 'objet', 'personne', 'qualite', 'envoyee_le', 'moyen', 'presence', 'note'], order: 'date DESC, heure, id' },
  reponse: { parent: 'mission_id', cols: ['question', 'reponse'], order: 'id' },
  frais: { parent: 'mission_id', cols: ['categorie', 'libelle', 'quantite', 'prix_unitaire', 'prestation'], order: 'id' },
  paragraphe: { cols: ['titre', 'contenu'], order: 'titre' },
  noeud: { parent: 'mission_id', cols: ['nom', 'categorie', 'note'], order: 'categorie, nom' },
  lien: { parent: 'mission_id', cols: ['source_id', 'cible_id', 'libelle', 'piece_id'], order: 'id' },
  acteur: { parent: 'mission_id', cols: ['role', 'nom', 'naissance', 'lieu_naissance', 'profession', 'coordonnees', 'note', 'vehicules', 'concernee', 'parcours'], order: 'role, nom' },
  temps: { parent: 'mission_id', cols: ['date', 'activite', 'minutes', 'facture'], select: 'id, mission_id, date, activite, minutes, facture, auto', order: 'date, id' },
  piece: { parent: 'mission_id', cols: ['cote', 'titre', 'etiquette', 'origine', 'date_reception', 'note', 'lien', 'rangement'], select: 'id, mission_id, coalesce(nullif(rangement, \'\'), CASE WHEN etiquette = \'Courriel\' AND (note LIKE \'Reçu le %\' OR note LIKE \'Envoyé le %\' OR note LIKE \'Joint au courriel %\') THEN \'echange\' ELSE \'dossier\' END) AS rangement, cote, titre, etiquette, origine, date_reception, note, lien, uid, transcription, fichier_nom, taille, empreinte, empreinte_le, texte_etat, texte_pages, (SELECT count(*) FROM texte_piece t WHERE t.piece_id = piece.id) AS texte_lues, (SELECT count(*) FROM piece_version v WHERE v.piece_id = piece.id) AS versions', order: 'cote, id' },
  evenement: { parent: 'mission_id', cols: ['date', 'heure', 'lieu', 'description', 'piece_id'], order: 'date, heure, id' },
  dimension: { cols: ['nom', 'aide'], order: 'id', fixed: true },
  facteur: { parent: 'mission_id', cols: ['dimension_id', 'description', 'role', 'analyse', 'piece_id', 'entretien_id'], order: 'dimension_id, id' },
  trame: { cols: ['nom', 'contenu', 'type_entretien'], order: 'type_entretien, nom' },
  entretien: { parent: 'mission_id', cols: ['date', 'personne', 'lieu', 'duree_min', 'compte_rendu', 'type_entretien'], order: 'date, id' },
  grille: { cols: ['nom', 'description'], order: 'nom' },
  item: { parent: 'grille_id', cols: ['libelle', 'nature', 'aide'], order: 'nature DESC, id' },
  evaluation: { parent: 'mission_id', cols: ['date', 'synthese', 'plan_suivi', 'prochaine'], order: 'date, id' },
  cotation: { parent: 'evaluation_id', cols: ['niveau', 'commentaire', 'piece_id', 'entretien_id'], order: 'nature DESC, id' },
};

function table(name) {
  if (!Object.hasOwn(TABLES, name)) throw new Error(`Table inconnue : ${name}`);
  return TABLES[name];
}

function values(cols, data) {
  const present = cols.filter((c) => data[c] !== undefined);
  return { present, args: present.map((c) => (data[c] === '' ? null : data[c])) };
}

function list(db, name, parentId) {
  const t = table(name);
  const where = t.parent ? `WHERE ${t.parent} = ?` : '';
  return db.prepare(`SELECT ${t.select || '*'} FROM ${name} ${where} ORDER BY ${t.order}`).all(...(t.parent ? [parentId] : []));
}

function get(db, name, id) {
  const t = table(name);
  return db.prepare(`SELECT ${t.select || '*'} FROM ${name} WHERE id = ?`).get(id);
}

// Une source citée doit appartenir à la même mission.
function checkSources(db, name, row) {
  if (!['evenement', 'facteur', 'constat', 'cotation', 'lien', 'vacation', 'extrait', 'rapprochement', 'element', 'attendue'].includes(name)) return;
  const missionId = name === 'cotation'
    ? db.prepare('SELECT mission_id FROM evaluation WHERE id = ?').get(row.evaluation_id).mission_id
    : row.mission_id;
  if (name === 'lien' && row.source_id === row.cible_id) throw new Error('Choisissez deux éléments différents.');
  if (name === 'rapprochement' && row.extrait_a === row.extrait_b) throw new Error('Choisissez deux extraits différents.');
  for (const [col, source] of [['piece_id', 'piece'], ['entretien_id', 'entretien'], ['source_id', 'noeud'], ['cible_id', 'noeud'], ['evenement_id', 'evenement'], ['extrait_a', 'extrait'], ['extrait_b', 'extrait'], ['extrait_id', 'extrait'], ['hypothese_id', 'hypothese']]) {
    if (!row[col]) continue;
    const found = db.prepare(`SELECT 1 FROM ${source} WHERE id = ? AND mission_id = ?`).get(row[col], missionId);
    if (!found) throw new Error('La source choisie appartient à une autre mission.');
  }
}

function save(db, name, data) {
  const t = table(name);
  const { present, args } = values(t.cols, data);
  return db.transaction(() => {
    let id = data.id;
    // Un dossier clos ne change de statut que par la réouverture, qui demande un motif.
    if (name === 'mission' && id && data.statut !== undefined) {
      const m = db.prepare('SELECT statut, cloture_le FROM mission WHERE id = ?').get(id);
      if (m?.cloture_le && data.statut !== m.statut) throw new Error('Ce dossier est clos : utilisez « Rouvrir le dossier » dans l’onglet « Clôture et export ».');
    }
    const degre = name === 'hypothese' && id ? db.prepare('SELECT degre FROM hypothese WHERE id = ?').get(id)?.degre : undefined;
    if (id) {
      if (present.length) {
        const res = db.prepare(`UPDATE ${name} SET ${present.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...args, id);
        if (!res.changes) throw new Error('Élément introuvable.');
      }
    } else {
      if (t.fixed || name === 'evaluation' || name === 'cotation') throw new Error('Création impossible ainsi.');
      const cols = t.parent ? [t.parent, ...present] : present;
      const all = t.parent ? [data[t.parent], ...args] : args;
      id = Number(db.prepare(`INSERT INTO ${name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...all).lastInsertRowid);
      if (name === 'piece') {
        db.prepare('UPDATE piece SET uid = ? WHERE id = ?').run(pieceUid(), id);
        log(db, data.mission_id, `Pièce « ${data.titre} » enregistrée`, new Date(), id);
      }
    }
    // Dates posées par le logiciel : jour où une tâche ou un point est fait, jour d'une décision.
    const day = new Date().toLocaleDateString('sv-SE');
    if (name === 'tache' && data.etat !== undefined) db.prepare('UPDATE tache SET faite_le = CASE WHEN etat = \'Faite\' THEN coalesce(faite_le, ?) END WHERE id = ?').run(day, id);
    if (name === 'controle' && data.fait !== undefined) db.prepare('UPDATE controle SET fait_le = CASE WHEN fait = 1 THEN coalesce(fait_le, ?) END WHERE id = ?').run(day, id);
    if (name === 'decision') db.prepare('UPDATE decision SET date = coalesce(date, ?) WHERE id = ?').run(day, id);
    const row = get(db, name, id);
    // Un fait n'est « établi » qu'en disant comment il a été vérifié.
    if (name === 'extrait' && row.statut === 'Fait établi' && !String(row.verification || '').trim()) throw new Error('Pour « Fait établi », indiquez comment le fait a été vérifié.');
    // Chaque changement de degré reste dans l'historique de l'hypothèse.
    if (name === 'hypothese' && row.degre !== degre) {
      const line = `${day.split('-').reverse().join('/')} : ${row.degre}${degre && row.motif ? ` — ${row.motif}` : ''}`;
      db.prepare("UPDATE hypothese SET historique = coalesce(historique || char(10), '') || ?, motif = NULL WHERE id = ?").run(line, id);
      return get(db, name, id);
    }
    checkSources(db, name, row);
    return row;
  })();
}

function remove(db, name, id) {
  if (table(name).fixed) throw new Error('Suppression impossible.');
  db.prepare(`DELETE FROM ${name} WHERE id = ?`).run(id);
}

function createEvaluation(db, missionId, grilleId, date) {
  const grille = get(db, 'grille', grilleId);
  if (!grille) throw new Error('Grille introuvable.');
  const items = list(db, 'item', grilleId);
  if (!items.length) throw new Error('Cette grille ne contient aucun item.');
  return db.transaction(() => {
    const id = Number(db.prepare('INSERT INTO evaluation (mission_id, date, grille_nom) VALUES (?, ?, ?)').run(missionId, date || null, grille.nom).lastInsertRowid);
    const insert = db.prepare('INSERT INTO cotation (evaluation_id, libelle, nature, aide) VALUES (?, ?, ?, ?)');
    for (const i of items) insert.run(id, i.libelle, i.nature, i.aide);
    return get(db, 'evaluation', id);
  })();
}

// Le fichier est stocké dans la base ; au-delà de 200 Mo, dans le dossier chiffré à côté d'elle
// (`stored`, préparé par `prepare`).
function attachFile(db, pieceId, filePath, stored) {
  if (stored) return attachStored(db, pieceId, path.basename(filePath), stored);
  if (fs.statSync(filePath).size > vault.LIMITS.inline) throw new Error('Ce grand fichier doit d’abord être chiffré.');
  return attachContent(db, pieceId, path.basename(filePath), fs.readFileSync(filePath));
}

// La cote qui ouvre un nom de fichier (« P4 - Le Journal.pdf ») désigne la pièce à compléter.
function matchByCote(db, missionId, paths) {
  const empty = db.prepare('SELECT id, cote FROM piece WHERE mission_id = ? AND fichier IS NULL AND coffre IS NULL').all(missionId);
  const found = [];
  const ignored = [];
  for (const file of paths) {
    const name = path.basename(file);
    const cote = name.match(/^([A-Za-z]{1,4}[ -]?\d{1,5})(?![A-Za-z0-9])/)?.[1].toLowerCase();
    const i = empty.findIndex((p) => String(p.cote || '').trim().toLowerCase() === cote);
    if (cote && i >= 0) found.push({ file, id: empty.splice(i, 1)[0].id });
    else ignored.push(name);
  }
  return { found, ignored };
}

// Avant un remplacement, le fichier actuel devient une version, avec le texte qui en avait été lu.
function keepVersion(db, pieceId, newHash) {
  const old = db.prepare('SELECT fichier_nom, empreinte FROM piece WHERE id = ? AND (fichier IS NOT NULL OR coffre IS NOT NULL)').get(pieceId);
  if (!old || old.empreinte === newHash) return;
  const { texte, complet } = require('./versions').pieceContent(db, pieceId);
  const numero = db.prepare('SELECT coalesce(max(numero), 0) + 1 AS n FROM piece_version WHERE piece_id = ?').get(pieceId).n;
  db.prepare(`INSERT INTO piece_version (piece_id, numero, fichier_nom, fichier, coffre, coffre_cle, taille, empreinte, empreinte_le, remplacee_le, texte, texte_complet)
    SELECT id, ?, fichier_nom, fichier, coffre, coffre_cle, taille, empreinte, empreinte_le, ?, ?, ? FROM piece WHERE id = ?`)
    .run(numero, new Date().toISOString(), texte, complet ? 1 : 0, pieceId);
  const piece = db.prepare('SELECT mission_id, titre FROM piece WHERE id = ?').get(pieceId);
  log(db, piece.mission_id, `Fichier de la pièce « ${piece.titre} » remplacé : l’ancien (« ${old.fichier_nom} ») est gardé en version ${numero}`, new Date(), pieceId);
}

function attachContent(db, pieceId, fileName, content) {
  const hash = sha256(content);
  db.transaction(() => {
    keepVersion(db, pieceId, hash);
    db.prepare('DELETE FROM texte_piece WHERE piece_id = ?').run(pieceId);
    db.prepare('UPDATE piece SET fichier_nom = ?, fichier = ?, coffre = NULL, coffre_cle = NULL, taille = NULL, empreinte = ?, empreinte_le = ?, texte_etat = NULL, texte_pages = NULL, texte_force = 0 WHERE id = ?').run(fileName, content, hash, new Date().toISOString(), pieceId);
    const piece = db.prepare('SELECT mission_id, titre FROM piece WHERE id = ?').get(pieceId);
    // L'ancienne empreinte reste au journal quand un fichier est remplacé.
    log(db, piece.mission_id, `Fichier joint à la pièce « ${piece.titre} », empreinte ${hash}`, new Date(), pieceId);
  })();
  return get(db, 'piece', pieceId);
}

function attachStored(db, pieceId, fileName, stored) {
  db.transaction(() => {
    keepVersion(db, pieceId, stored.hash);
    db.prepare('DELETE FROM texte_piece WHERE piece_id = ?').run(pieceId);
    db.prepare('UPDATE piece SET fichier_nom = ?, fichier = NULL, coffre = ?, coffre_cle = ?, taille = ?, empreinte = ?, empreinte_le = ?, texte_etat = NULL, texte_pages = NULL, texte_force = 0 WHERE id = ?')
      .run(fileName, stored.id, stored.key, stored.size, stored.hash, new Date().toISOString(), pieceId);
    const piece = db.prepare('SELECT mission_id, titre FROM piece WHERE id = ?').get(pieceId);
    log(db, piece.mission_id, `Fichier joint à la pièce « ${piece.titre} », empreinte ${stored.hash}`, new Date(), pieceId);
  })();
  vault.pending.delete(stored.id);
  return get(db, 'piece', pieceId);
}

// Chiffre à l'avance les grands fichiers d'un import, sans bloquer l'interface.
async function prepare(db, paths, progress = () => {}) {
  const stored = new Map();
  const errors = [];
  const dbPath = db.name;
  for (const file of paths) {
    try {
      const info = fs.statSync(file);
      if (info.isFile() && info.size > vault.LIMITS.inline) stored.set(file, await vault.put(dbPath, file, (percent) => progress(path.basename(file), percent)));
    } catch (err) {
      errors.push({ file, message: err.message });
    }
  }
  return { stored, errors };
}

// Écrit en clair un grand fichier à l'emplacement choisi ; renvoie faux si la pièce est dans la base.
function extractLarge(db, pieceId, destination) {
  const row = db.prepare('SELECT coffre, coffre_cle, taille FROM piece WHERE id = ? AND coffre IS NOT NULL').get(pieceId);
  if (!row) return false;
  vault.extract(vault.locate(db.name, row.coffre), row.coffre_cle, row.taille, destination);
  return true;
}

function readFile(db, pieceId) {
  const row = db.prepare('SELECT fichier_nom AS nom, fichier AS contenu FROM piece WHERE id = ?').get(pieceId);
  if (!row || !row.contenu) throw new Error('Aucun fichier joint.');
  return row;
}

// ── Plans de rapport ──
function getPlan(db, type) {
  const def = typeDe(type);
  const row = db.prepare('SELECT sections, methodologie FROM plan WHERE type = ?').get(def.nom);
  const saved = row ? JSON.parse(row.sections) : [];
  // Les sections apparues depuis la personnalisation prennent leur place prévue.
  const sections = saved.filter((s) => def.rapport.includes(s.cle));
  for (const cle of def.rapport) {
    if (sections.some((s) => s.cle === cle)) continue;
    const before = def.rapport.slice(0, def.rapport.indexOf(cle)).reverse();
    const at = before.map((k) => sections.findIndex((s) => s.cle === k)).find((i) => i >= 0);
    sections.splice(at === undefined ? 0 : at + 1, 0, { cle, titre: def.titres?.[cle] || SECTIONS[cle], actif: true });
  }
  return { type: def.nom, sections, methodologie: row?.methodologie || '' };
}

function savePlan(db, type, sections, methodologie) {
  const def = typeDe(type);
  const clean = sections
    .filter((s) => def.rapport.includes(s.cle))
    .map((s) => ({ cle: s.cle, titre: String(s.titre || '').trim() || SECTIONS[s.cle], actif: !!s.actif }));
  db.prepare('INSERT INTO plan (type, sections, methodologie) VALUES (?, ?, ?) ON CONFLICT(type) DO UPDATE SET sections = excluded.sections, methodologie = excluded.methodologie')
    .run(def.nom, JSON.stringify(clean), methodologie || null);
}

function resetPlan(db, type) {
  db.prepare('DELETE FROM plan WHERE type = ?').run(typeDe(type).nom);
}

// ── Recherche ──
// Sans tenir compte des majuscules ni des accents.
const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const SEARCHED = [
  ['mission', 'mission', 'Mission', ['reference', 'titre', 'commanditaire', 'numero', 'juridiction', 'magistrat', 'resume', 'questions']],
  ['acteur', 'mission', 'Acteur', ['role', 'nom', 'note', 'profession', 'lieu_naissance', 'coordonnees', 'vehicules', 'parcours']],
  ['extrait', 'extraits', 'Extrait', ['texte', 'auteur', 'commentaire']],
  ['vacation', 'enquete', 'Vacation', ['lieu', 'constat']],
  ['dire', 'contradictoire', 'Dire', ['avocat', 'resume', 'reponse']],
  ['scelle', 'contradictoire', 'Scellé', ['numero', 'description']],
  ['reunion', 'contradictoire', 'Réunion', ['objet', 'lieu', 'presents']],
  ['mission', 'personne', 'Personne', ['personne_nom', 'personne_infos', 'anamnese', 'retentissement', 'parcours', 'observations', 'evaluation_risque']],
  ['mission', 'enquete', 'Enquête', ['justification']],
  ['mission', 'contradictoire', 'Expertise', ['developpement']],
  ['mission', 'conseil', 'Conseil', ['analyse_risques', 'recommandations']],
  ['tache', 'suivi', 'Tâche', ['titre', 'personne', 'note']],
  ['decision', 'suivi', 'Décision', ['decision', 'raison']],
  ['rapprochement', 'analyse', 'Rapprochement', ['objet', 'note']],
  ['hypothese', 'analyse', 'Hypothèse', ['enonce', 'historique']],
  ['element', 'analyse', 'Élément d’hypothèse', ['texte']],
  ['lacune', 'analyse', 'Question ouverte', ['question', 'manque', 'demarche']],
  ['piece_note', 'pieces', 'Annotation', ['texte', 'commentaire']],
  ['attendue', 'transmissions', 'Pièce attendue', ['libelle', 'demandee_a', 'note']],
  ['convocation', 'transmissions', 'Convocation', ['personne', 'qualite', 'objet', 'lieu', 'note']],
  ['echange', 'echanges', 'Échange', ['objet', 'expediteur', 'destinataires', 'resume', 'accuse']],
  ['reponse', 'rapport', 'Réponse', ['question', 'reponse']],
  ['mission', 'rapport', 'Rapport', ['contexte', 'methodologie', 'discussion', 'conclusions']],
  ['mission', 'acte', 'Passage à l’acte', ['passage_acte']],
  ['piece', 'pieces', 'Pièce', ['cote', 'titre', 'etiquette', 'origine', 'note', 'fichier_nom', 'uid', 'transcription']],
  ['evenement', 'chrono', 'Chronologie', ['lieu', 'description']],
  ['entretien', 'entretiens', 'Entretien', ['personne', 'lieu', 'compte_rendu']],
  ['facteur', 'acte', 'Passage à l’acte', ['description', 'analyse']],
  ['constat', 'constats', 'Constat', ['categorie', 'description', 'recommandation']],
  ['evaluation', 'evaluations', 'Évaluation', ['grille_nom', 'synthese', 'plan_suivi']],
  ['cotation', 'evaluations', 'Cotation', ['libelle', 'commentaire']],
  ['noeud', 'relations', 'Relations', ['nom', 'note']],
  ['lien', 'relations', 'Relations', ['libelle']],
  ['seance', 'seances', 'Séance', ['intitule', 'public', 'objectifs', 'contenu', 'bilan']],
];

function search(db, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length || fold(query).trim().length < 2) return [];
  const missions = new Map(db.prepare('SELECT id, reference, titre FROM mission').all().map((m) => [m.id, m]));
  const results = [];
  for (const [name, onglet, libelle, cols] of SEARCHED) {
    const missionId = name === 'mission' ? 'id' : name === 'cotation' ? '(SELECT mission_id FROM evaluation WHERE evaluation.id = cotation.evaluation_id)' : 'mission_id';
    for (const row of db.prepare(`SELECT ${missionId} AS dossier, ${cols.join(', ')} FROM ${name}`).all()) {
      const text = cols.map((c) => row[c]).filter(Boolean).join(' · ');
      const folded = fold(text);
      if (!words.every((w) => folded.includes(w))) continue;
      const start = Math.max(0, folded.indexOf(words[0]) - 60);
      const excerpt = `${start ? '…' : ''}${text.slice(start, start + 160)}${text.length > start + 160 ? '…' : ''}`;
      const m = missions.get(row.dossier);
      results.push({ mission_id: m.id, reference: m.reference, titre: m.titre, onglet, libelle, extrait: excerpt });
    }
  }
  return [...results.slice(0, 200), ...searchPieces(db, words)];
}

// ── Texte des pièces ──
function searchPieces(db, words) {
  const terms = words.flatMap((w) => w.split(/[^\p{L}\p{N}]+/u)).filter(Boolean);
  if (!terms.length) return [];
  // Chaque mot est cherché comme début de mot, et tous doivent figurer sur la même page.
  return db.prepare(`
    SELECT m.id AS mission_id, m.reference, m.titre, p.id AS piece_id, p.cote, p.titre AS piece, t.page, t.ocr,
      snippet(texte_fts, 0, '', '', '…', 24) AS extrait
    FROM texte_fts JOIN texte_piece t ON t.id = texte_fts.rowid JOIN piece p ON p.id = t.piece_id JOIN mission m ON m.id = p.mission_id
    WHERE texte_fts MATCH ? ORDER BY m.id, p.cote, p.id, t.page LIMIT 200`).all(terms.map((w) => `"${w}"*`).join(' '))
    .map((x) => ({ mission_id: x.mission_id, reference: x.reference, titre: x.titre, onglet: 'pieces', piece_id: x.piece_id, page: x.page,
      libelle: `${[x.cote, x.piece].filter(Boolean).join(' – ')}, page ${x.page}${x.ocr ? ' (texte reconnu)' : ''}`, extrait: x.extrait }));
}

// Le contenu d'une pièce, sous la forme que comprend un processus séparé.
function fileJob(db, pieceId) {
  const row = db.prepare('SELECT fichier_nom AS name, fichier AS data, coffre, coffre_cle, taille FROM piece WHERE id = ? AND (fichier IS NOT NULL OR coffre IS NOT NULL)').get(pieceId);
  if (!row) throw new Error('Aucun fichier joint.');
  if (!row.coffre) return { name: row.name, data: row.data };
  return { name: row.name, coffre: { file: vault.locate(db.name, row.coffre), key: row.coffre_cle, size: row.taille } };
}

// Prochaine pièce à lire, et la page où reprendre.
function nextToRead(db) {
  for (;;) {
    const row = db.prepare('SELECT id, fichier_nom AS name, fichier AS data, coffre, coffre_cle, taille, texte_force AS force FROM piece WHERE (fichier IS NOT NULL OR coffre IS NOT NULL) AND texte_etat IS NULL ORDER BY id DESC LIMIT 1').get();
    if (!row) return null;
    const { coffre, coffre_cle: key, taille: size, ...job } = row;
    // Reprise à la première page manquante : des pages corrigées peuvent subsister plus loin.
    const from = db.prepare('SELECT 1 FROM texte_piece WHERE piece_id = ? AND page = 1').get(row.id)
      ? db.prepare('SELECT min(page) + 1 AS n FROM texte_piece t WHERE piece_id = ? AND NOT EXISTS (SELECT 1 FROM texte_piece s WHERE s.piece_id = t.piece_id AND s.page = t.page + 1)').get(row.id).n
      : 1;
    if (!coffre) return { ...job, from };
    // Les textes et les PDF se lisent par morceaux ; une image ou un Word doit tenir en mémoire.
    let reason = size > vault.LIMITS.read && !/\.(pdf|txt|csv|md)$/i.test(job.name)
      && 'non lu : ce format ne se lit pas au-delà de 1 Go (conservé et vérifiable, mais non cherchable)';
    let file;
    try {
      file = reason ? null : vault.locate(db.name, coffre);
    } catch (err) {
      reason = `échec : ${err.message}`;
    }
    if (!reason) return { ...job, data: null, coffre: { file, key, size }, from };
    setTextState(db, row.id, reason);
  }
}

function savePage(db, pieceId, { page, total, texte, ocr, douteux }) {
  db.transaction(() => {
    if (!db.prepare('SELECT 1 FROM texte_piece WHERE piece_id = ? AND page = ?').get(pieceId, page)) {
      db.prepare('INSERT INTO texte_piece (piece_id, page, texte, ocr, douteux) VALUES (?, ?, ?, ?, ?)').run(pieceId, page, texte, ocr ? 1 : 0, douteux?.length ? JSON.stringify(douteux) : null);
    }
    db.prepare('UPDATE piece SET texte_pages = ? WHERE id = ?').run(total, pieceId);
  })();
}

const unread = (db) => db.prepare('SELECT count(*) AS n FROM piece WHERE (fichier IS NOT NULL OR coffre IS NOT NULL) AND texte_etat IS NULL').get().n;

const setTextState = (db, pieceId, state) => db.prepare('UPDATE piece SET texte_etat = ? WHERE id = ?').run(state, pieceId);

// Une pièce n'est « lue » que si toutes ses pages l'ont été.
function finishReading(db, pieceId) {
  const row = db.prepare('SELECT texte_pages AS total, (SELECT count(*) FROM texte_piece t WHERE t.piece_id = piece.id) AS done FROM piece WHERE id = ?').get(pieceId);
  setTextState(db, pieceId, row && row.total > row.done ? `lecture partielle : ${row.done} page(s) lues sur ${row.total}, les suivantes ne sont ni cherchées ni affichées` : 'lu');
}

// Une page corrigée à la main remplace le texte lu, et une relecture la conserve.
function correctPage(db, pieceId, page, texte) {
  db.transaction(() => {
    const old = db.prepare('SELECT id, ocr FROM texte_piece WHERE piece_id = ? AND page = ?').get(pieceId, page);
    if (!old) throw new Error('Page introuvable.');
    // Retirer puis réinscrire : l'index de recherche suit les ajouts et les retraits.
    db.prepare('DELETE FROM texte_piece WHERE id = ?').run(old.id);
    db.prepare('INSERT INTO texte_piece (piece_id, page, texte, ocr, corrige) VALUES (?, ?, ?, ?, 1)').run(pieceId, page, String(texte ?? '').slice(0, 2000000), old.ocr);
    const piece = db.prepare('SELECT mission_id, titre FROM piece WHERE id = ?').get(pieceId);
    log(db, piece.mission_id, `Texte de la page ${page} de la pièce « ${piece.titre} » corrigé à la main`, new Date(), pieceId);
  })();
}

// `force` : reconnaître les pages d'un PDF même s'il porte déjà un texte.
function retryText(db, pieceId, force = false) {
  db.transaction(() => {
    db.prepare('DELETE FROM texte_piece WHERE piece_id = ? AND corrige IS NOT 1').run(pieceId);
    db.prepare('UPDATE piece SET texte_etat = NULL, texte_pages = NULL, texte_force = ? WHERE id = ?').run(force ? 1 : 0, pieceId);
  })();
}

// Une tranche de pages : un très long document ne tient pas en une fois à l'écran.
const TRANCHE = { pages: 500, caracteres: 1000000 };

function pieceText(db, pieceId, target = null, start = null) {
  const piece = get(db, 'piece', pieceId);
  if (!piece) throw new Error('Pièce introuvable.');
  const total = db.prepare('SELECT count(*) AS n FROM texte_piece WHERE piece_id = ?').get(pieceId).n;
  const before = target ? db.prepare('SELECT count(*) AS n FROM texte_piece WHERE piece_id = ? AND page < ?').get(pieceId, target).n : 0;
  const from = Math.max(0, start ?? before - (before % TRANCHE.pages));
  const pages = [];
  let size = 0;
  for (const p of db.prepare('SELECT page, texte, ocr, corrige, douteux FROM texte_piece WHERE piece_id = ? ORDER BY page LIMIT ? OFFSET ?').iterate(pieceId, TRANCHE.pages, from)) {
    pages.push(p);
    size += p.texte.length;
    // On va toujours jusqu'à la page demandée.
    if (size > TRANCHE.caracteres && (!target || p.page >= target)) break;
  }
  return { piece, pages, from, total };
}

// ── Réévaluations ──
// Seule la dernière évaluation de chaque grille compte.
function dueReviews(db) {
  return db.prepare(`
    SELECT e.id, e.mission_id, e.grille_nom, e.prochaine, m.reference, m.titre
    FROM evaluation e JOIN mission m ON m.id = e.mission_id
    WHERE e.prochaine IS NOT NULL AND m.statut <> 'Archivée'
      AND NOT EXISTS (SELECT 1 FROM evaluation later WHERE later.mission_id = e.mission_id AND later.grille_nom = e.grille_nom AND later.id > e.id)
    ORDER BY e.prochaine`).all();
}

function compareEvaluations(db, firstId, secondId) {
  const a = get(db, 'evaluation', firstId);
  const b = get(db, 'evaluation', secondId);
  if (!a || !b || a.mission_id !== b.mission_id) throw new Error('Choisissez deux évaluations de la même mission.');
  const rows = new Map();
  for (const [side, id] of [['avant', firstId], ['apres', secondId]]) {
    for (const c of list(db, 'cotation', id)) {
      const key = `${c.nature}|${c.libelle}`;
      const row = rows.get(key) || { nature: c.nature, libelle: c.libelle, avant: null, apres: null };
      row[side] = c.niveau;
      rows.set(key, row);
    }
  }
  return [...rows.values()].map((r) => ({
    ...r,
    evolution: r.avant === null ? 'Item ajouté' : r.apres === null ? 'Item retiré' : r.avant === r.apres ? 'Inchangé' : 'Modifié',
  }));
}

// ── Importation de fichiers : une pièce par fichier ──
function importFiles(db, missionId, paths, prepared = { stored: new Map(), errors: [] }) {
  const errors = prepared.errors.map((e) => `${path.basename(e.file)} : ${e.message}`);
  const doublons = [];
  let added = 0;
  for (const file of paths) {
    if (prepared.errors.some((e) => e.file === file)) continue;
    try {
      db.transaction(() => {
        const piece = save(db, 'piece', { mission_id: missionId, titre: path.basename(file, path.extname(file)) });
        const { empreinte } = attachFile(db, piece.id, file, prepared.stored.get(file));
        const same = db.prepare('SELECT titre FROM piece WHERE mission_id = ? AND empreinte = ? AND id <> ?').get(missionId, empreinte, piece.id);
        if (same) doublons.push(`« ${piece.titre} » est identique à « ${same.titre} »`);
      })();
      added++;
    } catch (err) {
      errors.push(`${path.basename(file)} : ${err.code === 'EISDIR' ? 'les dossiers ne sont pas importés' : err.message}`);
    }
  }
  return { added, errors, ...(doublons.length ? { doublons } : {}) };
}

// ── Journal des exports ──
function log(db, missionId, action, now = new Date(), pieceId = null) {
  db.prepare('INSERT INTO journal (mission_id, date, action, piece_id) VALUES (?, ?, ?, ?)').run(missionId, now.toISOString(), action, pieceId);
}

const journal = (db, missionId) => db.prepare('SELECT date, action FROM journal WHERE mission_id = ? ORDER BY id DESC LIMIT 100').all(missionId);

// ── Chronomètre ──
const chrono = (db) => db.prepare('SELECT c.mission_id, c.activite, c.debut, m.reference FROM chrono c JOIN mission m ON m.id = c.mission_id').get() || null;

function startChrono(db, missionId, activite, now = new Date()) {
  if (chrono(db)) throw new Error('Un chronomètre est déjà en cours.');
  if (!String(activite || '').trim()) throw new Error('Indiquez l’activité.');
  db.prepare('INSERT INTO chrono (id, mission_id, activite, debut) VALUES (1, ?, ?, ?)').run(missionId, String(activite).trim(), now.toISOString());
}

// Le temps mesuré est arrondi à la minute supérieure.
function stopChrono(db, now = new Date()) {
  const running = chrono(db);
  if (!running) throw new Error('Aucun chronomètre en cours.');
  const start = new Date(running.debut);
  const minutes = Math.max(1, Math.ceil((now - start) / 60000));
  return db.transaction(() => {
    db.prepare('DELETE FROM chrono').run();
    return save(db, 'temps', { mission_id: running.mission_id, date: start.toLocaleDateString('sv-SE'), activite: running.activite, minutes });
  })();
}

// ── Tableau de bord ──
// Noter la consultation ne doit pas déclencher à lui seul une sauvegarde automatique.
function touch(db, missionId, now = new Date()) {
  const { changes } = db.prepare('UPDATE mission SET consulte = ? WHERE id = ?').run(now.toISOString(), missionId);
  db.openedAt += changes;
}

function dashboard(db) {
  return {
    recent: db.prepare('SELECT id, reference, titre FROM mission WHERE consulte IS NOT NULL ORDER BY consulte DESC LIMIT 5').all(),
    unbilled: db.prepare('SELECT COALESCE(SUM(t.minutes), 0) AS minutes, COALESCE(SUM(t.minutes / 60.0 * m.taux_horaire), 0) AS amount FROM temps t JOIN mission m ON m.id = t.mission_id WHERE t.facture = 0').get(),
    chrono: chrono(db),
  };
}

// Une entrée par ligne de la mission, sans recréer celles qui existent.
function questionsFromMission(db, missionId) {
  const m = get(db, 'mission', missionId);
  const known = new Set(list(db, 'reponse', missionId).map((x) => x.question));
  // Le champ vient de l'éditeur : puces, numéros et mise en valeur ne font pas partie de la question.
  const lines = String(m?.questions || '').split(/\r?\n/).map((l) => markup.strip(l.replace(/^\s*(?:[->]|#{2,5}|\d{1,2}\.) /, '')).trim()).filter((l) => l && !known.has(l));
  return db.transaction(() => lines.map((question) => save(db, 'reponse', { mission_id: missionId, question })))().length;
}

// ── Signature numérisée (image PNG, chiffrée avec la base) ──
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function setSignature(db, filePath) {
  if (!filePath) return db.prepare('UPDATE cabinet SET signature = NULL WHERE id = 1').run();
  if (fs.statSync(filePath).size > 2 * 1024 * 1024) throw new Error('Image trop volumineuse (2 Mo au maximum).');
  const image = fs.readFileSync(filePath);
  if (image.length < 24 || !image.subarray(0, 8).equals(PNG)) throw new Error('Choisissez une image au format PNG.');
  return db.prepare('UPDATE cabinet SET signature = ? WHERE id = 1').run(image);
}

const getSignature = (db) => db.prepare('SELECT signature FROM cabinet WHERE id = 1').get().signature;

module.exports = { matchByCote, correctPage, fileJob, pieceUid, prepare, extractLarge, finishReading, MAX_FILE, attachContent, unread, nextToRead, savePage, setTextState, retryText, pieceText, questionsFromMission, setSignature, getSignature, importFiles, log, journal, chrono, startChrono, stopChrono, touch, dashboard, getPlan, savePlan, resetPlan, search, dueReviews, compareEvaluations, list, get, save, remove, createEvaluation, attachFile, readFile };
