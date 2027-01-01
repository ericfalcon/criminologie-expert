'use strict';

// Pilotage : étapes, tâches, relances et listes de contrôle.
const repo = require('./repo');

const ETAPES = ['Réception', 'Acceptation', 'Instruction', 'Analyse', 'Rédaction', 'Contradictoire', 'Dépôt', 'Archivage'];

// Exemples à adapter : ils ne valent pas référentiel professionnel.
const CONTROLES = [
  ['', 'Conflit d’intérêts vérifié'],
  ['', 'Mission et questions posées confirmées par écrit'],
  ['', 'Cadre, information des personnes et consentements notés'],
  ['', 'Pièces reçues enregistrées'],
  ['', 'Chaque affirmation du rapport reliée à sa source'],
  ['', 'Rapport relu'],
  ['', 'Rapport remis et remise notée'],
  ['Expertise criminologique judiciaire', 'Ordonnance ou réquisition jointe'],
  ['Expertise criminologique judiciaire', 'Délai de dépôt noté'],
  ['Expertise victimologique judiciaire', 'Ordonnance ou réquisition jointe'],
  ['Expertise victimologique judiciaire', 'Délai de dépôt noté'],
];

function seed(db) {
  const etape = db.prepare('INSERT INTO etape (nom, ordre) VALUES (?, ?)');
  ETAPES.forEach((nom, i) => etape.run(nom, (i + 1) * 10));
  const controle = db.prepare('INSERT INTO modele_controle (type, libelle, ordre) VALUES (?, ?, ?)');
  CONTROLES.forEach(([type, libelle], i) => controle.run(type || null, libelle, (i + 1) * 10));
}

// Reprend les points de la liste type, sans doubler ceux qui existent.
function copyChecklist(db, missionId) {
  const mission = db.prepare('SELECT type FROM mission WHERE id = ?').get(missionId);
  if (!mission) throw new Error('Mission introuvable.');
  const known = new Set(repo.list(db, 'controle', missionId).map((c) => c.libelle));
  const insert = db.prepare('INSERT INTO controle (mission_id, libelle) VALUES (?, ?)');
  return db.transaction(() => {
    let added = 0;
    for (const item of repo.list(db, 'modele_controle')) {
      if ((item.type && item.type !== mission.type) || known.has(item.libelle)) continue;
      insert.run(missionId, item.libelle);
      known.add(item.libelle);
      added++;
    }
    return added;
  })();
}

function setStage(db, missionId, etapeId) {
  const etape = etapeId ? db.prepare('SELECT id, nom FROM etape WHERE id = ?').get(etapeId) : null;
  if (etapeId && !etape) throw new Error('Étape introuvable.');
  db.transaction(() => {
    const res = db.prepare('UPDATE mission SET etape_id = ? WHERE id = ?').run(etape?.id ?? null, missionId);
    if (!res.changes) throw new Error('Mission introuvable.');
    repo.log(db, missionId, etape ? `Étape : ${etape.nom}` : 'Étape retirée');
  })();
}

// Vue de tout le cabinet. Les dossiers clos n'y figurent pas.
function overview(db, today = new Date().toLocaleDateString('sv-SE')) {
  const tasks = db.prepare(`
    SELECT t.*, m.reference, m.titre AS dossier FROM tache t JOIN mission m ON m.id = t.mission_id
    WHERE t.etat <> 'Faite' AND m.cloture_le IS NULL AND m.statut <> 'Archivée'
    ORDER BY t.echeance IS NULL, t.echeance, CASE t.priorite WHEN 'Haute' THEN 0 WHEN 'Moyenne' THEN 1 ELSE 2 END, t.id`).all()
    .map((t) => ({
      ...t,
      retard: !!t.echeance && t.echeance < today,
      aRelancer: t.etat === 'En attente de réponse' && !!t.relance && t.relance <= today,
    }));
  const missions = db.prepare(`SELECT id, reference, titre, etape_id, echeance, statut FROM mission
    WHERE cloture_le IS NULL AND statut <> 'Archivée' ORDER BY echeance IS NULL, echeance, id`).all();
  const open = "m.cloture_le IS NULL AND m.statut <> 'Archivée'";
  const chase = db.prepare(`SELECT a.*, m.reference FROM attendue a JOIN mission m ON m.id = a.mission_id
    WHERE a.etat = 'Attendue' AND a.relance <= ? AND ${open} ORDER BY a.relance, a.id`).all(today);
  const meetings = db.prepare(`SELECT c.*, m.reference FROM convocation c JOIN mission m ON m.id = c.mission_id
    WHERE c.date >= ? AND ${open} ORDER BY c.date, c.heure, c.id LIMIT 20`).all(today);
  return { tasks, missions, etapes: repo.list(db, 'etape'), chase, meetings };
}

module.exports = { seed, copyChecklist, setStage, overview };
