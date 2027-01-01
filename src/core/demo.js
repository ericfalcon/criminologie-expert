'use strict';

const fs = require('fs');
const path = require('path');
const repo = require('./repo');

// Gallica autorise la réutilisation non commerciale avec mention de la source ; une version payante
// du logiciel demanderait une licence de la BnF. Voir aussi assets/demo/documents/SOURCES.md.
const PETIT_PARISIEN = path.join(__dirname, '..', 'assets', 'demo', 'le-petit-parisien-1933-09-30.pdf');

// Professions et fonctions telles que les donnent les sources citées dans la démonstration.
const PROFESSIONS = {
  'Christine Papin': 'Cuisinière, employée de maison', 'Léa Papin': 'Femme de chambre, employée de maison', 'M. Lancelin': 'Ancien avoué',
  'M. Hébert': 'Juge d’instruction', 'M. Beucher': 'Président de la cour d’assises', 'M. Riegert': 'Procureur de la République',
  'Me Germaine Brière': 'Avocate', 'Me Pierre Chautemps': 'Avocat', 'Me Moulière': 'Avocat',
  'Dr Schutzenberger': 'Médecin aliéniste', 'Dr Chartier (ou Chartais)': 'Médecin légiste',
  'Commissaire Dupuy': 'Commissaire central', 'Commissaire Namur': 'Commissaire d’arrondissement',
};

// Exemple pédagogique tiré d'une affaire ancienne et très étudiée : les sœurs Papin (Le Mans, 1933).
// Les faits sont résumés de sources publiques ; l'analyse est une illustration, pas une expertise.
// Le commanditaire, la mission, l'entretien et la grille sont inventés.
// Autres documents livrés avec le logiciel, nommés d'après la cote de leur pièce (« P4 - … .pdf »).
const DOCUMENTS = path.join(__dirname, '..', 'assets', 'demo', 'documents');

function joinDocuments(db, missionId, folder) {
  if (!fs.existsSync(folder)) return;
  const files = fs.readdirSync(folder).filter((f) => /\.(pdf|jpe?g|png)$/i.test(f)).map((f) => path.join(folder, f));
  for (const { file, id } of repo.matchByCote(db, missionId, files).found) {
    repo.attachFile(db, id, file);
    const piece = repo.get(db, 'piece', id);
    // La consigne de téléchargement n'a plus d'objet.
    repo.save(db, 'piece', { ...piece, note: 'Reproduction jointe pour les essais. Les conditions du site d’origine s’appliquent (« Ouvrir le site source »).' });
  }
}

function load(db, { documents = DOCUMENTS } = {}) {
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
      personne_infos: [
        'Employée de maison (cuisinière) au service de la famille Lancelin, au Mans ; sa sœur Léa y est femme de chambre. 28 et 22 ans au procès (Le Journal, 30 septembre 1933).',
        'Enfance à l’orphelinat du Bon Pasteur jusqu’à quinze ans, puis placements (Le Journal, 30 septembre 1933). Environ sept ans chez les Lancelin ; 23 000 francs d’économies, selon le président à l’audience.',
        'Informations de presse, à vérifier sur les pièces de procédure.',
      ].join('\n'),
      parcours: 'Enfance à l’orphelinat du Bon Pasteur jusqu’à quinze ans, puis placements comme employée de maison ; environ sept ans au service de la famille Lancelin (Le Journal, 30 septembre 1933). À vérifier sur les pièces de procédure.',
      discussion: [
        'Points à vérifier sur les pièces, les sources se contredisant :',
        '- durée de l’interdiction de séjour de Léa : vingt ans selon Le Journal et L’Humanité, dix ans selon Garcin-Marrou ;',
        '- prénom de l’avocat Chautemps : Pierre dans la presse de 1933, Frédéric dans le chapitre de 2023 ;',
        '- origine de la dispute : plomb électrique sauté ou fer à repasser en panne ;',
        '- préméditation : Le Petit Journal du 9 février demande si un marteau a été acheté pour le crime ;',
        '- nombre de couteaux : un seul selon Christine, deux selon Léa (Le Petit Journal, 9 février) ;',
        '- visite à la mairie : en 1931 selon la presse de février, une semaine avant le crime selon Police Magazine ;',
        '- épilepsie : « diagnostic certain » prêté au Dr Logre à l’audience, « je ne sais » dans son entretien à Police Magazine ;',
        '- fer à repasser et plomb sauté : deux versions, ou deux moments (la veille et le soir) selon Le Crapouillot (1938) ;',
        '- qui attaque : un geste de menace de Mme Lancelin (février) ou, à l’audience, Christine elle-même.',
      ].join('\n'),
      contexte: 'Affaire réelle de 1933, utilisée comme exemple de démonstration. L’analyse est illustrative : ce document n’est pas une expertise.',
      conclusions: '',
    });

    for (const [role, nom, note] of [
      ['Mis en cause', 'Christine Papin', 'Aînée. Condamnée à mort le 29 septembre 1933, graciée en 1934, morte en 1937.'],
      ['Mis en cause', 'Léa Papin', 'Cadette. Dix ans de travaux forcés ; libérée en 1943, morte en 2001.'],
      ['Victime', 'Léonie Lancelin', 'Maîtresse de maison, 54 ans selon L’Éclaireur de l’Est.'],
      ['Victime', 'Geneviève Lancelin', 'Sa fille, 27 ans selon L’Éclaireur de l’Est.'],
      ['Partie civile', 'M. Lancelin', 'Ancien avoué. Donne l’alerte le 2 février.'],
      ['Magistrat', 'M. Hébert', 'Juge d’instruction.'],
      ['Magistrat', 'M. Beucher', 'Président de la cour d’assises.'],
      ['Magistrat', 'M. Riegert', 'Procureur de la République. Requiert la mort pour Christine, les travaux forcés à perpétuité pour Léa.'],
      ['Avocat de la défense', 'Me Germaine Brière', 'Défense.'],
      ['Avocat de la défense', 'Me Pierre Chautemps', 'Défenseur de Léa selon Le Journal.'],
      ['Avocat de la partie civile', 'Me Moulière', 'Pour la partie civile.'],
      ['Expert', 'Dr Schutzenberger', 'Médecin aliéniste, asile du Mans. Expert commis.'],
      ['Expert', 'Dr Baruk', 'Expert commis.'],
      ['Expert', 'Dr Truelle', 'Expert commis.'],
      ['Expert', 'Dr Logre', 'Cité par la défense ; n’a pas examiné les accusées.'],
      ['Expert', 'Dr Chartier (ou Chartais)', 'Médecin légiste ; les deux graphies se lisent dans la presse.'],
      ['Témoin', 'Commissaire Dupuy', 'Commissaire central.'],
      ['Témoin', 'Commissaire Namur', 'Commissaire d’arrondissement.'],
    ]) repo.save(db, 'acteur', { mission_id: m.id, role, nom, note, profession: PROFESSIONS[nom] || '' });
    // Les liens connus : chacun télécharge sa propre copie sur le site d'origine.
    const LOT1 = 'https://criminocorpus.org/fr/bibliotheque/doc/470/';
    const LOT2 = 'https://criminocorpus.org/fr/bibliotheque/doc/471/';
    const piece = (cote, titre, origine, lien) => repo.save(db, 'piece', {
      mission_id: m.id, cote, titre, origine, lien, etiquette: 'Autre',
      note: lien ? 'Pour lire le document ici : « Ouvrir le site source », téléchargez votre copie dans les conditions du site, puis « Joindre un fichier ».' : '',
    });
    const presse = piece('P1', 'Récit du procès dans la presse de l’époque', 'RetroNews (BnF)');
    const notice = piece('P2', 'Notice « Affaire Papin (1933) »', 'Criminocorpus');
    // Cité par sa référence et son lien : le texte, sous licence CC BY-NC-ND, n'est pas reproduit dans le logiciel.
    const chapitre = piece('P3', 'I. Garcin-Marrou, « Le crime des sœurs Papin : des archives aux discours médiatiques », 2023, p. 389-399', 'Éditions de l’Université de Lorraine, doi:10.62688/edul/b9782384510207/c25', 'https://editions.univ-lorraine.fr/edul/catalog/book/b9782384510207/chapter/209');

    for (const [date, description, source] of [
      ['1931-07-01', 'En 1931 (jour non précisé), les sœurs se plaignent au maire du Mans d’être persécutées ; le commissaire central avertit la famille Lancelin (presse de février 1933).', notice],
      ['1933-02-03', 'Premier interrogatoire par le juge Hébert, avec le Dr Schutzenberger ; incarcération à la prison du Vert-Galant.', notice],
      ['1933-02-06', 'Le Dr Schutzenberger déclare qu’il lui faut au moins un mois d’examens.', notice],
      ['1933-02-08', 'Obsèques des victimes ; nouvel interrogatoire des deux sœurs.', notice],
      ['1933-06-01', 'Rapport médico-légal des Drs Schutzenberger, Baruk et Truelle : pleine responsabilité.', chapitre],
      ['1933-10-01', 'Les deux sœurs se pourvoient en cassation.', notice],
      ['1937-07-01', 'Mort de Christine Papin (1937, jour non précisé ; Chauvaud, cité par Garcin-Marrou).', chapitre],
      ['1943-07-01', 'Léa est libérée (1943, jour non précisé).', chapitre],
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
    const evenement = (date) => repo.list(db, 'evenement', m.id).find((e) => e.date === date);
    const crime = evenement('1933-02-02');
    for (const [auteur, statut, texte] of [
      ['I. Garcin-Marrou (2023)', 'Information tirée d’une pièce', 'Le rapport médico-légal du 1er juin 1933, signé des docteurs Schutzenberger, Baruk et Truelle, conclut à la pleine responsabilité des deux sœurs.'],
      ['I. Garcin-Marrou (2023)', 'Information tirée d’une pièce', 'Selon le chapitre, les sœurs disent s’être défendues après un échange avec Mme Lancelin au sujet d’un fer à repasser en panne.'],
      ['I. Garcin-Marrou (2023)', 'Information tirée d’une pièce', 'La défense demande une seconde expertise au docteur Logre ; elle est refusée. Celui-ci, sans avoir pu voir les sœurs, pointe un trouble psychiatrique.'],
      ['I. Garcin-Marrou (2023)', 'Analyse', 'Les médecins se prononcent aussi sur la vraisemblance du motif avancé par les sœurs, ce qui semble sortir du registre de l’examen médico-légal.'],
    ]) repo.save(db, 'extrait', { mission_id: m.id, piece_id: chapitre.id, texte, auteur, statut, evenement_id: crime.id, commentaire: 'Reformulation, non citation. Voir le chapitre en ligne.', retenu: 'oui' });

    // Presse de 1933 : courtes citations relevées sur les coupures.
    // Reproductions pour les essais (assets/demo/documents) : à retirer avant toute diffusion commerciale.
    const dossier = 'Criminocorpus, document 470 (pz-502-01)';
    const verdict = evenement('1933-09-29');
    piece('D1', 'Dossier de presse complet, 1933 (21 vues)', dossier, LOT1);
    for (const [cote, journal, date, event, lignes] of [
      ['P4', 'Le Journal', '4 février 1933', crime, [['Information tirée d’une pièce', 'Mme Lancelin leur ayant fait une observation pour le plomb électrique sauté et ayant esquissé un geste de menace, Christine s’est jetée sur elle']]],
      ['P5', 'La Volonté', '4 février 1933', crime, [['Information tirée d’une pièce', 'prétend Christine, une altercation entre patronnes et servantes. Se croyant menacées, les deux filles se précipitèrent alors sur leurs maîtresses']]],
      ['P6', 'Le Quotidien', '7 février 1933', crime, [['Déclaration d’une personne', 'Ce crime pose un problème délicat, d’ordre pathologique', 'Dr Schutzenberger, cité par ']]],
      ['P7', 'Le Petit Journal', '9 février 1933', crime, [
        ['Information tirée d’une pièce', 'L’aînée, Christine, a maintenu sa thèse précédente, affirmant s’être bien servie du seul couteau qui a été retrouvé'],
        ['Information tirée d’une pièce', 'précisa qu’il y avait bien deux couteaux', 'Léa Papin, selon '],
      ]],
      ['P8', 'L’Humanité', '1er octobre 1933', verdict, [['Information tirée d’une pièce', 'l’autre à 10 ans de travaux forcés et vingt ans d’interdiction de séjour']]],
      ['P9', 'Le Journal', '30 septembre 1933, page 4', verdict, [['Information tirée d’une pièce', 'à dix ans de travaux forcés et à vingt ans d’interdiction de séjour']]],
    ]) {
      const article = piece(cote, `${journal}, ${date}`, dossier, LOT1);
      for (const [statut, texte, avant = ''] of lignes) repo.save(db, 'extrait', { mission_id: m.id, piece_id: article.id, page: 1, evenement_id: event.id, statut, texte, auteur: `${avant}${journal}`, retenu: 'oui' });
    }
    // Second lot : Criminocorpus (pz-502-02 et VU) et Gallica.
    for (const [cote, titre, origine, event, statut, texte, auteur, lien] of [
      ['P10', 'L’Éclaireur de l’Est, « Deux bonnes assassinent leur patronne et sa fille », février 1933', 'Criminocorpus, document 471 (pz-502-02)', crime, 'Information tirée d’une pièce', 'Elles ont fait des aveux et déclaré qu’elles avaient commis leur acte à la suite de reproches de Mme Lancelin.', 'L’Éclaireur de l’Est', LOT2],
      ['P11', 'Police Magazine, « A-t-on condamné deux folles ? », novembre 1933', 'Criminocorpus, document 471 (pz-502-02)', verdict, 'Hypothèse de travail', 'Ce sont deux folles qui ont été condamnées par le jury de la Sarthe ?', 'Police Magazine (M. C.)', LOT2],
      ['P12', 'Le Petit Parisien, 30 septembre 1933', 'Source gallica.bnf.fr / Bibliothèque nationale de France, ark:/12148/bpt6k627867t', verdict, 'Information tirée d’une pièce', 'C’est le visage fermé, le regard fixe que les inculpées écoutent le récit fait par le président de leur horrible forfait', 'Le Petit Parisien', 'https://gallica.bnf.fr/ark:/12148/bpt6k627867t/f1.item'],
      ['P13', 'VU n° 290, L. Martin-Chauffier, « Les mauvaises brebis du Bon Pasteur », 1933', 'Criminocorpus', crime, 'Analyse', 'Les sœurs Papin : un crime sans motif', 'VU (couverture)'],
    ]) {
      const article = piece(cote, titre, origine, lien);
      repo.save(db, 'extrait', { mission_id: m.id, piece_id: article.id, page: 1, evenement_id: event.id, statut, texte, auteur, retenu: 'oui' });
      if (cote === 'P12') {
        repo.attachFile(db, article.id, PETIT_PARISIEN);
        repo.save(db, 'piece', { ...article, note: 'Pages 1 et 2 du journal. Source gallica.bnf.fr / Bibliothèque nationale de France. Réutilisation non commerciale.' });
      }
    }

    // La même peine, avec une durée d'interdiction différente : à vérifier sur les minutes.
    repo.save(db, 'extrait', { mission_id: m.id, piece_id: chapitre.id, evenement_id: verdict.id, statut: 'Information tirée d’une pièce', auteur: 'I. Garcin-Marrou (2023)', texte: 'Léa Papin est condamnée à dix ans de travaux forcés et dix ans d’interdiction de séjour.', commentaire: 'Reformulation, non citation. L’Humanité du 1er octobre et Le Journal du 30 septembre 1933 indiquent vingt ans : à vérifier sur les minutes.', retenu: 'oui' });

    // Après le procès : Police Magazine, VU et le Crapouillot de 1938.
    const crapouillot = piece('P16', 'Le Crapouillot, Dr R. Allendy, « Le crime et les perversions instinctives », mai 1938', 'Criminocorpus, document 469 (documents divers)', 'https://criminocorpus.org/fr/bibliotheque/doc/469/');

    // Audience et instruction : propos rapportés et reformulations, chacun avec sa source.
    const source = (cote) => repo.list(db, 'piece', m.id).find((p) => p.cote === cote).id;
    const police = piece('P14', 'Police Magazine, « Les arracheuses d’yeux », février 1933', 'Criminocorpus, document 471 (pz-502-02)', LOT2);
    piece('P15', 'Voilà, Cl. Blanchard, « Justice et folie », 1933', 'Criminocorpus, document 471 (pz-502-02)', LOT2);
    const REFORMULE = 'Reformulation, non citation.';
    // Documents du dossier sans extrait relevé : ils attendent la lecture du praticien.
    piece('P17', 'Police Magazine, « Le procès des sœurs Papin », 8 octobre 1933', 'Criminocorpus, document 471 (pz-502-02)', LOT2);
    piece('P18', 'Le Journal, 29 septembre 1933', dossier, LOT1);
    piece('D2', 'Après l’affaire : couvertures d’ouvrage et affiche de film', 'Criminocorpus, document 469 (documents divers)', 'https://criminocorpus.org/fr/bibliotheque/doc/469/');
    piece('D3', 'Le Petit Parisien, 30 septembre 1933, numéro complet', 'Source gallica.bnf.fr / Bibliothèque nationale de France', 'https://gallica.bnf.fr/ark:/12148/bpt6k627867t/f1.item');
    for (const [piece_id, auteur, statut, event, texte, commentaire] of [
      [source('P9'), 'Christine Papin, à l’audience', 'Déclaration d’une personne', crime, 'Elle ne m’a rien dit ; c’est moi qui l’ai attaquée.'],
      [source('P9'), 'Dr Schutzenberger, à l’audience', 'Déclaration d’une personne', verdict, 'Pour tenir pour folles les sœurs Papin, il faudrait admettre qu’elles le sont devenues le même jour à la même seconde.'],
      [source('P9'), 'Dr Logre, à l’audience', 'Déclaration d’une personne', verdict, 'Ce geste des accusées est trop exceptionnel pour être normal.'],
      [source('P9'), 'Dr Logre, à l’audience', 'Hypothèse de travail', verdict, 'Il y a là un diagnostic certain d’épilepsie.'],
      [source('P9'), 'Le Journal', 'Information tirée d’une pièce', verdict, 'La défense demande un supplément d’enquête, que la cour rejette.', REFORMULE],
      [source('P9'), 'Le Journal', 'Information tirée d’une pièce', verdict, 'Une ancienne codétenue rapporte une nuit de crise très violente de Christine à la prison.', REFORMULE],
      [source('P12'), 'Le Petit Parisien', 'Information tirée d’une pièce', verdict, 'Le procureur requiert la mort pour Christine et le bagne à perpétuité pour Léa.', REFORMULE],
      [source('P7'), 'Léa Papin, selon Le Petit Journal', 'Déclaration d’une personne', crime, 'Léa se plaint de la sévérité de sa patronne, qui l’aurait pincée au bras trois ans plus tôt, et dit avoir juré de se venger.', REFORMULE],
      [police.id, 'Police Magazine', 'Information tirée d’une pièce', crime, 'Un plomb sauté a plongé la maison dans l’obscurité avant le retour des victimes.', REFORMULE],
      [source('P11'), 'Dr Logre, à Police Magazine', 'Déclaration d’une personne', verdict, 'Epilepsie ? Je ne sais.', 'À confronter au « diagnostic certain d’épilepsie » que Le Journal lui prête à l’audience.'],
      [source('P11'), 'Dr Logre, à Police Magazine', 'Déclaration d’une personne', verdict, 'Je ne dis pas que les sœurs Papin sont irresponsables. Je dis que le rapport n’établit pas leur responsabilité.'],
      [source('P13'), 'L. Martin-Chauffier, VU', 'Analyse', verdict, 'La défense demandait une nouvelle expertise, authentique : elle a été déboutée.'],
      [crapouillot.id, 'Léa Papin au juge d’instruction, citée par Le Crapouillot (1938)', 'Déclaration d’une personne', crime, 'La vie chez les Lancelin était dure. On ne sortait jamais. Madame était hautaine et distante.'],
      [crapouillot.id, 'Le Crapouillot (1938)', 'Information tirée d’une pièce', crime, 'La veille, Mme Lancelin avait retenu cinq francs sur les gages de Léa pour le fer électrique déréglé ; le lendemain, un court-circuit a fait sauter les plombs.', REFORMULE],
    ]) repo.save(db, 'extrait', { mission_id: m.id, piece_id, auteur, statut, texte, commentaire, evenement_id: event.id, page: 1, retenu: 'oui' });

    const personne = (nom) => noeud(nom, 'Personne');
    const hebert = personne('Juge Hébert');
    const briere = personne('Me Brière');
    const chautemps = personne('Me Chautemps');
    const logre = personne('Dr Logre');
    const experts = noeud('Experts commis', 'Organisation');
    for (const [from, libelle, cible, piece_id] of [
      [hebert, 'instruit contre', christine, source('P7')], [briere, 'défend', christine, source('P9')], [chautemps, 'défend', lea, source('P9')],
      [experts, 'jugent responsable', christine, chapitre.id], [logre, 'conteste', experts, source('P9')],
    ]) repo.save(db, 'lien', { mission_id: m.id, source_id: from.id, cible_id: cible.id, libelle, piece_id });

    for (const [dimension_id, role, description, analyse, cote] of [
      [2, 'Prédisposant', 'Sentiment de persécution signalé dès 1931.', 'Rapporté par la presse ; à vérifier sur les pièces.', 'P4'],
      [2, 'Prédisposant', 'Hypothèse d’un trouble (épilepsie, selon le Dr Logre), contre l’avis des experts commis.', 'Hypothèse non retenue par la cour. Le Dr Logre n’a pas examiné les accusées.', 'P9'],
      [3, 'Prédisposant', 'Enfance en institution, placements dès quinze ans, liens familiaux distendus.', 'Hypothèse à documenter.', 'P9'],
      [3, 'Précipitant', 'Reproches répétés de la patronne, rapportés par Léa.', 'Récit d’une des mises en cause.', 'P7'],
    ]) repo.save(db, 'facteur', { mission_id: m.id, dimension_id, role, description, analyse, piece_id: source(cote) });

    // Analyse : des divergences relevées dans les sources, laissées ouvertes.
    const releves = repo.list(db, 'extrait', m.id);
    const releve = (debut) => releves.find((x) => x.texte.startsWith(debut)).id;
    for (const [objet, relation, a, b, note] of [
      ['Durée de l’interdiction de séjour de Léa', 'Contredit', 'Léa Papin est condamnée', 'l’autre à 10 ans', 'Les minutes du verdict trancheraient.'],
      ['Nombre de couteaux', 'Contredit', 'L’aînée, Christine', 'précisa qu’il y avait', 'Deux récits d’audience rapportés par le même journal.'],
      ['Diagnostic d’épilepsie du Dr Logre', 'Nuance', 'Il y a là un diagnostic', 'Epilepsie ? Je ne sais.', 'Propos rapportés par deux journaux, à deux moments différents.'],
    ]) repo.save(db, 'rapprochement', { mission_id: m.id, objet, relation, extrait_a: releve(a), extrait_b: releve(b), note });

    const hypothese = repo.save(db, 'hypothese', { mission_id: m.id, enonce: 'Le passage à l’acte est précipité par l’incident du fer à repasser et la panne de courant.', degre: 'Partiellement étayée' });
    for (const [sens, texte, extrait] of [
      ['Favorable', 'Retenue sur les gages la veille, puis plombs sautés.', 'La veille, Mme Lancelin'],
      ['Favorable', 'Obscurité dans la maison avant le retour des victimes.', 'Un plomb sauté'],
      ['Défavorable', 'Un grief plus ancien est rapporté : l’incident ne peut être tenu pour la seule cause.', 'Léa se plaint'],
    ]) repo.save(db, 'element', { mission_id: m.id, hypothese_id: hypothese.id, sens, texte, extrait_id: releve(extrait) });

    repo.save(db, 'lacune', { mission_id: m.id, question: 'Que conclut exactement le rapport médico-légal ?', manque: 'Le rapport n’est connu ici que par des sources secondaires.', demarche: 'Chercher l’original dans les archives de la Sarthe.' });

    repo.save(db, 'temps', { mission_id: m.id, date: '2027-01-20', activite: 'Étude des pièces', minutes: 90 });
    repo.createEvaluation(db, m.id, grille.id, '2027-01-25');
    joinDocuments(db, m.id, documents);
    return m;
  })();
}

module.exports = { load };
