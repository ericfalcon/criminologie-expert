'use strict';

const repo = require('./repo');

// Exemple pédagogique tiré d'une affaire ancienne et très étudiée : les sœurs Papin (Le Mans, 1933).
// Les faits sont résumés de sources publiques ; l'analyse est une illustration, pas une expertise.
// Le commanditaire, la mission, l'entretien et la grille sont inventés.
function load(db) {
  return db.transaction(() => {
    const grille = repo.save(db, 'grille', { nom: 'Grille de démonstration', description: 'Exemple libre, sans valeur scientifique. À remplacer par votre propre grille.' });
    for (const [nature, libelle] of [['Risque', 'Antécédents de faits similaires'], ['Risque', 'Isolement social'], ['Risque', 'Relation exclusive avec un co-auteur'], ['Protection', 'Soutien familial'], ['Protection', 'Accès à une aide extérieure']]) {
      repo.save(db, 'item', { grille_id: grille.id, nature, libelle });
    }
    repo.save(db, 'trame', { nom: 'Premier entretien', contenu: 'Présentation du cadre et des limites de la confidentialité\n\nParcours de vie\n\nSituation actuelle\n\nRécit des faits\n\nProjet et perspectives' });

    const m = repo.save(db, 'mission', {
      reference: 'DEMO-PAPIN',
      titre: 'Affaire des sœurs Papin, 1933 (exemple pédagogique)',
      type: 'Évaluation criminologique',
      contact_id: repo.save(db, 'contact', { nom: 'Me Exemple (fictif)', qualite: 'Avocat' }).id,
      taux_horaire: 90,
      juridiction: 'Tribunal du Mans (1933)',
      resume: 'Le 2 février 1933, au Mans, Léonie Lancelin et sa fille Geneviève sont tuées par leurs deux employées, Christine et Léa Papin.',
      date_mission: '2027-01-11',
      echeance: '2027-03-15',
      questions: '1. Quels éléments ont pu permettre le passage à l’acte ?\n2. Comment les quatre dimensions se combinent-elles ?',
      personne_nom: 'Christine Papin',
      personne_infos: 'Employée de maison au service de la famille Lancelin, au Mans, avec sa sœur Léa.',
      contexte: 'Affaire réelle de 1933, utilisée comme exemple de démonstration. L’analyse est illustrative : ce document n’est pas une expertise.',
      conclusions: '',
    });

    for (const [role, nom] of [['Mis en cause', 'Christine Papin'], ['Mis en cause', 'Léa Papin'], ['Victime', 'Léonie Lancelin'], ['Victime', 'Geneviève Lancelin']]) {
      repo.save(db, 'acteur', { mission_id: m.id, role, nom });
    }
    const piece = (cote, titre, origine) => repo.save(db, 'piece', { mission_id: m.id, cote, titre, origine, etiquette: 'Autre' });
    const presse = piece('P1', 'Récit du procès dans la presse de l’époque', 'RetroNews (BnF)');
    const notice = piece('P2', 'Notice « Affaire Papin (1933) »', 'Criminocorpus');
    // Cité par sa référence et son lien : le texte, sous licence CC BY-NC-ND, n'est pas reproduit dans le logiciel.
    const chapitre = piece('P3', 'I. Garcin-Marrou, « Le crime des sœurs Papin : des archives aux discours médiatiques », 2023, p. 389-399', 'Éditions de l’Université de Lorraine, doi:10.62688/edul/b9782384510207/c25');

    for (const [date, description, source] of [
      ['1933-02-02', 'Léonie Lancelin et sa fille Geneviève sont tuées au domicile familial, au Mans.', notice],
      ['1933-07-01', 'Au cours de l’instruction (juillet, jour non précisé), Christine modifie sa version et s’accuse seule.', notice],
      ['1933-09-29', 'Audience et condamnation (les sources divergent d’un jour) : la mort pour Christine, dix ans de travaux forcés pour Léa.', presse],
      ['1934-01-22', 'Christine est graciée : peine commuée en travaux forcés à perpétuité.', notice],
    ]) repo.save(db, 'evenement', { mission_id: m.id, date, description, piece_id: source.id });

    repo.save(db, 'entretien', { mission_id: m.id, date: '2027-01-20', personne: 'Entretien simulé (formation)', lieu: 'Cabinet', duree_min: 90, compte_rendu: 'Aucun entretien réel : cette fiche montre seulement la forme d’un compte rendu.' });

    for (const [dimension_id, role, description, analyse] of [
      [1, 'Prédisposant', 'Aucun élément organique établi par les sources retenues.', 'À vérifier sur les pièces.'],
      [2, 'Prédisposant', 'Lien fusionnel et exclusif entre les deux sœurs.', 'Hypothèse. Lacan y a vu une psychose paranoïaque ; les experts du procès ont retenu la responsabilité entière.'],
      [3, 'Précipitant', 'Condition de domestiques et isolement dans la maison employeuse.', 'Hypothèse souvent discutée. Garcin-Marrou (2023) analyse comment la presse de 1933 a lu le crime selon la classe et le genre (P3).'],
      [4, 'Déclenchant', 'Incident domestique (panne liée à un fer à repasser) puis face-à-face avec les victimes.', 'Version couramment rapportée, à vérifier sur les pièces.'],
    ]) repo.save(db, 'facteur', { mission_id: m.id, dimension_id, role, description, analyse, piece_id: notice.id });

    const noeud = (nom, categorie) => repo.save(db, 'noeud', { mission_id: m.id, nom, categorie });
    const christine = noeud('Christine Papin', 'Personne');
    const lea = noeud('Léa Papin', 'Personne');
    const leonie = noeud('Léonie Lancelin', 'Personne');
    const genevieve = noeud('Geneviève Lancelin', 'Personne');
    const maison = noeud('Maison Lancelin, Le Mans', 'Lieu');
    for (const [source, libelle, cible] of [
      [christine, 'sœur de', lea], [christine, 'employée de', leonie], [lea, 'employée de', leonie],
      [leonie, 'mère de', genevieve], [christine, 'travaille à', maison],
    ]) repo.save(db, 'lien', { mission_id: m.id, source_id: source.id, cible_id: cible.id, libelle, piece_id: notice.id });

    // Extraits : des reformulations de la pièce P3, sans numéro de page, l’analyse de l’autrice distinguée des faits.
    const crime = repo.list(db, 'evenement', m.id)[0];
    for (const [auteur, statut, texte] of [
      ['I. Garcin-Marrou (2023)', 'Information tirée d’une pièce', 'Le rapport médico-légal du 1er juin 1933, signé des docteurs Schutzenberger, Baruk et Truelle, conclut à la pleine responsabilité des deux sœurs.'],
      ['I. Garcin-Marrou (2023)', 'Information tirée d’une pièce', 'Selon le chapitre, les sœurs disent s’être défendues après un échange avec Mme Lancelin au sujet d’un fer à repasser en panne.'],
      ['I. Garcin-Marrou (2023)', 'Information tirée d’une pièce', 'La défense demande une seconde expertise au docteur Logre ; elle est refusée. Celui-ci, sans avoir pu voir les sœurs, pointe un trouble psychiatrique.'],
      ['I. Garcin-Marrou (2023)', 'Analyse', 'Les médecins se prononcent aussi sur la vraisemblance du motif avancé par les sœurs, ce qui semble sortir du registre de l’examen médico-légal.'],
    ]) repo.save(db, 'extrait', { mission_id: m.id, piece_id: chapitre.id, texte, auteur, statut, evenement_id: crime.id, commentaire: 'Reformulation, non citation. Voir le chapitre en ligne.', retenu: 'oui' });

    repo.save(db, 'temps', { mission_id: m.id, date: '2027-01-20', activite: 'Étude des pièces', minutes: 90 });
    repo.createEvaluation(db, m.id, grille.id, '2027-01-25');
    return m;
  })();
}

module.exports = { load };
