'use strict';

const fs = require('fs');
const path = require('path');

const MAX_FILE = 50 * 1024 * 1024;

// Seules ces tables et colonnes sont accessibles à l'interface.
const TABLES = {
  mission: { cols: ['reference', 'titre', 'type', 'commanditaire', 'statut', 'date_mission', 'echeance', 'questions', 'personne_nom', 'personne_naissance', 'personne_infos', 'contexte', 'passage_acte', 'methodologie', 'discussion', 'conclusions', 'contact_id', 'taux_horaire'], order: 'echeance IS NULL, echeance, id DESC' },
  contact: { cols: ['nom', 'qualite', 'email', 'telephone', 'adresse', 'note'], order: 'nom' },
  constat: { parent: 'mission_id', cols: ['categorie', 'description', 'priorite', 'recommandation', 'piece_id'], order: "CASE priorite WHEN 'Haute' THEN 0 WHEN 'Moyenne' THEN 1 ELSE 2 END, id" },
  seance: { parent: 'mission_id', cols: ['date', 'intitule', 'public', 'participants', 'duree_min', 'objectifs', 'contenu', 'bilan'], order: 'date, id' },
  temps: { parent: 'mission_id', cols: ['date', 'activite', 'minutes'], order: 'date, id' },
  piece: { parent: 'mission_id', cols: ['cote', 'titre', 'origine', 'date_reception', 'note'], select: 'id, mission_id, cote, titre, origine, date_reception, note, fichier_nom', order: 'cote, id' },
  evenement: { parent: 'mission_id', cols: ['date', 'description', 'piece_id'], order: 'date, id' },
  dimension: { cols: ['nom', 'aide'], order: 'id', fixed: true },
  facteur: { parent: 'mission_id', cols: ['dimension_id', 'description', 'role', 'analyse', 'piece_id', 'entretien_id'], order: 'dimension_id, id' },
  trame: { cols: ['nom', 'contenu'], order: 'nom' },
  entretien: { parent: 'mission_id', cols: ['date', 'personne', 'lieu', 'duree_min', 'compte_rendu'], order: 'date, id' },
  grille: { cols: ['nom', 'description'], order: 'nom' },
  item: { parent: 'grille_id', cols: ['libelle', 'nature', 'aide'], order: 'nature DESC, id' },
  evaluation: { parent: 'mission_id', cols: ['date', 'synthese', 'plan_suivi'], order: 'date, id' },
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
  if (!['evenement', 'facteur', 'constat', 'cotation'].includes(name)) return;
  const missionId = name === 'cotation'
    ? db.prepare('SELECT mission_id FROM evaluation WHERE id = ?').get(row.evaluation_id).mission_id
    : row.mission_id;
  for (const [col, source] of [['piece_id', 'piece'], ['entretien_id', 'entretien']]) {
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
    }
    const row = get(db, name, id);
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

// Le fichier est stocké dans la base, donc chiffré avec elle.
function attachFile(db, pieceId, filePath) {
  if (fs.statSync(filePath).size > MAX_FILE) throw new Error('Fichier trop volumineux (50 Mo au maximum).');
  db.prepare('UPDATE piece SET fichier_nom = ?, fichier = ? WHERE id = ?').run(path.basename(filePath), fs.readFileSync(filePath), pieceId);
  return get(db, 'piece', pieceId);
}

function readFile(db, pieceId) {
  const row = db.prepare('SELECT fichier_nom AS nom, fichier AS contenu FROM piece WHERE id = ?').get(pieceId);
  if (!row || !row.contenu) throw new Error('Aucun fichier joint.');
  return row;
}

module.exports = { list, get, save, remove, createEvaluation, attachFile, readFile };
