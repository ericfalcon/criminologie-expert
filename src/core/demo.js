'use strict';

const repo = require('./repo');

// Données entièrement fictives, pour les démonstrations.
function load(db) {
  return db.transaction(() => {
    const grille = repo.save(db, 'grille', { nom: 'Grille de démonstration', description: "Exemple libre, sans valeur scientifique. À remplacer par votre propre grille." });
    for (const [nature, libelle] of [['Risque', 'Antécédents de faits similaires'], ['Risque', 'Entourage favorisant le passage à l’acte'], ['Risque', 'Instabilité professionnelle'], ['Protection', 'Soutien familial'], ['Protection', 'Adhésion à un suivi']]) {
      repo.save(db, 'item', { grille_id: grille.id, nature, libelle });
    }
    repo.save(db, 'trame', { nom: 'Premier entretien', contenu: 'Présentation du cadre et des limites de la confidentialité\n\nParcours de vie\n\nSituation actuelle\n\nRécit des faits\n\nProjet et perspectives' });
    const m = repo.save(db, 'mission', { reference: 'DEMO-001', titre: 'Évaluation criminologique (dossier fictif)', type: 'Évaluation criminologique', contact_id: repo.save(db, 'contact', { nom: 'Me Exemple (fictif)', qualite: 'Avocat' }).id, taux_horaire: 90, date_mission: '2027-01-11', echeance: '2027-03-15', questions: '1. Quels facteurs ont pu contribuer aux faits ?\n2. Quels sont les facteurs de protection mobilisables ?', personne_nom: 'Personne FICTIVE', personne_naissance: '1990-05-04' });
    const piece = repo.save(db, 'piece', { mission_id: m.id, cote: 'P1', titre: 'Ordonnance de renvoi (fictive)', origine: 'Commanditaire', date_reception: '2027-01-12' });
    repo.save(db, 'evenement', { mission_id: m.id, date: '2026-09-02', description: 'Faits reprochés (exemple).', piece_id: piece.id });
    repo.save(db, 'entretien', { mission_id: m.id, date: '2027-01-20', personne: 'Personne FICTIVE', lieu: 'Cabinet', duree_min: 90, compte_rendu: 'Compte rendu d’exemple.' });
    for (const [dimension_id, role, description] of [[2, 'Prédisposant', 'Difficulté à gérer la frustration (exemple).'], [3, 'Précipitant', 'Perte d’emploi récente (exemple).'], [4, 'Déclenchant', 'Altercation immédiate (exemple).']]) {
      repo.save(db, 'facteur', { mission_id: m.id, dimension_id, role, description, piece_id: piece.id });
    }
    const personne = repo.save(db, 'noeud', { mission_id: m.id, nom: 'Personne FICTIVE', categorie: 'Personne' });
    for (const [nom, categorie, libelle] of [['Victime FICTIVE', 'Personne', 'ancienne relation de travail'], ['Entrepôt (fictif)', 'Lieu', 'y travaillait'], ['Altercation', 'Fait', 'mise en cause']]) {
      const autre = repo.save(db, 'noeud', { mission_id: m.id, nom, categorie });
      repo.save(db, 'lien', { mission_id: m.id, source_id: personne.id, cible_id: autre.id, libelle, piece_id: piece.id });
    }
    repo.save(db, 'evenement', { mission_id: m.id, date: '2026-11-15', heure: '18:30', description: 'Dépôt de plainte (exemple).' });
    repo.save(db, 'temps', { mission_id: m.id, date: '2027-01-20', activite: 'Entretien', minutes: 90 });
    repo.createEvaluation(db, m.id, grille.id, '2027-01-25');
    return m;
  })();
}

module.exports = { load };
