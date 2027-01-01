'use strict';

// Les missions du criminologue libéral. Chaque type choisit les onglets du dossier et le plan du rapport.
// Ce fichier sert à la fois à l'interface et au rapport Word.
(function (root) {
  // Intitulés par défaut des sections d'un rapport.
  const SECTIONS = {
    questions: 'Mission et questions posées',
    personne: 'Personne concernée',
    contexte: 'Contexte',
    methode: 'Méthodologie',
    chrono: 'Chronologie des faits',
    entretiens: 'Éléments recueillis en entretien',
    relations: 'Relations entre les personnes, les lieux et les faits',
    constats: 'Constats et recommandations',
    acte: 'Analyse du passage à l’acte',
    evaluations: 'Évaluation',
    seances: 'Programme et séances',
    discussion: 'Discussion',
    conclusions: 'Conclusions et réponses aux questions posées',
    attestation: 'Déontologie et attestation',
    anamnese: 'Anamnèse et parcours de vie',
    retentissement: 'Retentissement traumatique',
    observations: 'Éléments cliniques observés',
    risque: 'Évaluation du risque de récidive et de la dangerosité',
    mandat: 'Cadre juridique et légitimité du mandat',
    sujets: 'Identification des sujets de l’enquête',
    moyens: 'Moyens mis en œuvre',
    constatations: 'Chronologie détaillée des constatations',
    planches: 'Annexes et planches photographiques horodatées',
    synthese: 'Synthèse des constatations',
    operations: 'Rappel de la procédure et des opérations contradictoires',
    technique: 'Constatations techniques et analyses',
    dires: 'Note de synthèse et réponses aux dires des parties',
    frais: 'État récapitulatif des frais et honoraires',
    sources: 'Périmètre d’analyse et sources étudiées',
    risques: 'Diagnostic et analyse des risques',
    preconisations: 'Préconisations opérationnelles',
    matrice: 'Confrontation des déclarations et des sources',
    rapprochements: 'Contradictions et corroborations relevées',
    hypotheses: 'Hypothèses examinées',
  };

  // Intitulés propres aux rapports destinés à la justice.
  const JUDICIAIRE = {
    questions: 'Rappel de la mission',
    methode: 'Méthodologie et opérations d’expertise',
    chrono: 'Rappel synthétique des faits',
    discussion: 'Discussion et réponses aux questions de la mission',
    conclusions: 'Conclusions',
  };

  const TYPES = [
    {
      nom: 'Évaluation criminologique', famille: 'Personne',
      description: 'Comprendre le passage à l’acte et évaluer risques et protections.',
      onglets: ['personne', 'pieces', 'chrono', 'entretiens', 'acte', 'evaluations', 'relations'],
      rapport: ['questions', 'personne', 'contexte', 'methode', 'chrono', 'entretiens', 'relations', 'acte', 'evaluations', 'discussion', 'conclusions'],
    },
    {
      nom: 'Enquête de personnalité', famille: 'Personne',
      description: 'Parcours de vie et environnement (habilitation requise).',
      onglets: ['personne', 'pieces', 'chrono', 'entretiens'],
      rapport: ['questions', 'personne', 'contexte', 'methode', 'chrono', 'entretiens', 'discussion', 'conclusions'],
    },
    {
      nom: 'Analyse de dossier', famille: 'Avocat',
      description: 'Incohérences, lacunes et pistes dans une procédure, y compris ancienne.',
      onglets: ['pieces', 'chrono', 'constats', 'acte', 'relations'],
      rapport: ['questions', 'contexte', 'methode', 'chrono', 'relations', 'constats', 'acte', 'discussion', 'conclusions'],
    },
    {
      nom: 'Avis sur une expertise', famille: 'Avocat',
      description: 'Lecture critique d’une expertise, appui à une demande de contre-expertise.',
      onglets: ['personne', 'pieces', 'constats'],
      rapport: ['questions', 'contexte', 'methode', 'constats', 'discussion', 'conclusions'],
    },
    {
      nom: 'Accompagnement et suivi', famille: 'Personne',
      description: 'Prévention de la récidive : séances, évaluation et objectifs.',
      onglets: ['personne', 'entretiens', 'acte', 'evaluations', 'constats'],
      rapport: ['questions', 'personne', 'contexte', 'methode', 'entretiens', 'acte', 'evaluations', 'constats', 'conclusions'],
    },
    {
      nom: 'Aide aux victimes', famille: 'Personne',
      description: 'Situation de la victime, retentissement, besoins de protection.',
      onglets: ['personne', 'pieces', 'chrono', 'entretiens', 'constats', 'relations'],
      rapport: ['questions', 'personne', 'contexte', 'methode', 'chrono', 'entretiens', 'relations', 'constats', 'discussion', 'conclusions'],
    },
    {
      nom: 'Prévention et sûreté', famille: 'Organisation',
      description: 'Diagnostic pour une entreprise, une association ou une collectivité.',
      onglets: ['pieces', 'chrono', 'entretiens', 'constats', 'relations'],
      rapport: ['questions', 'contexte', 'methode', 'chrono', 'entretiens', 'relations', 'constats', 'discussion', 'conclusions'],
    },
    {
      nom: 'Formation et conférence', famille: 'Organisation',
      description: 'Programme, séances et bilan.',
      onglets: ['seances', 'pieces'],
      rapport: ['questions', 'contexte', 'seances', 'conclusions'],
    },
    {
      nom: 'Étude et recherche', famille: 'Organisation',
      description: 'Étude thématique, publication, avis technique.',
      onglets: ['pieces', 'constats', 'relations'],
      rapport: ['questions', 'contexte', 'methode', 'relations', 'constats', 'discussion', 'conclusions'],
    },
  ];
  TYPES.push(
    {
      nom: 'Expertise criminologique judiciaire', famille: 'Justice',
      description: 'Rapport sur ordonnance ou réquisition, avec mémoire de frais.',
      onglets: ['personne', 'pieces', 'chrono', 'entretiens', 'acte', 'evaluations', 'relations', 'memoire'],
      rapport: ['questions', 'attestation', 'methode', 'chrono', 'anamnese', 'observations', 'acte', 'risque', 'evaluations', 'discussion', 'conclusions'],
      titres: JUDICIAIRE, romains: true,
    },
    {
      nom: 'Expertise victimologique', famille: 'Justice',
      description: 'Retentissement des faits sur une victime, avec mémoire de frais.',
      onglets: ['personne', 'pieces', 'chrono', 'entretiens', 'evaluations', 'memoire'],
      rapport: ['questions', 'attestation', 'methode', 'chrono', 'anamnese', 'observations', 'retentissement', 'evaluations', 'discussion', 'conclusions'],
      titres: JUDICIAIRE, romains: true,
    },
  );
  TYPES.push(
    {
      nom: 'Enquête privée', famille: 'Enquête',
      description: 'Rapport d’agent de recherches privées : mandat, constatations horodatées, planches.',
      onglets: ['enquete', 'pieces', 'chrono', 'relations'],
      rapport: ['mandat', 'sujets', 'moyens', 'constatations', 'planches', 'synthese'],
      titre: 'Rapport d’enquête privée', romains: true, bandeau: 'STRICTEMENT CONFIDENTIEL',
      signataire: 'de l’agent de recherches privées', cloture: 'Rapport établi pour servir et valoir ce que de droit.',
    },
    {
      nom: 'Expertise judiciaire technique', famille: 'Justice',
      description: 'Expertise contradictoire : réunions, scellés, dires, consignation.',
      onglets: ['contradictoire', 'pieces', 'chrono', 'memoire'],
      rapport: ['questions', 'operations', 'technique', 'dires', 'discussion', 'conclusions', 'frais'],
      titres: { questions: 'Désignation et rappel de la mission', discussion: 'Réponses aux chefs de mission', conclusions: 'Conclusions' },
      titre: 'Expertise judiciaire – rapport définitif', romains: true,
    },
    {
      nom: 'Note de conseil', famille: 'Organisation',
      description: 'Consultation privée : diagnostic des risques et préconisations.',
      onglets: ['conseil', 'pieces', 'constats'],
      rapport: ['contexte', 'sources', 'risques', 'preconisations'],
      titres: { contexte: 'Contexte et problématique posée' },
      titre: 'Note d’analyse criminologique et de conseil', bandeau: 'CONFIDENTIEL', signataire: 'du consultant',
    },
  );
  // Les dossiers avec des pièces ont des extraits ; avec une chronologie, une matrice des faits.
  for (const t of TYPES) {
    if (!t.onglets.includes('pieces')) continue;
    const chrono = t.onglets.includes('chrono');
    t.onglets.splice(t.onglets.indexOf(chrono ? 'chrono' : 'pieces') + 1, 0, ...(chrono ? ['extraits', 'matrice', 'analyse'] : ['extraits', 'analyse']));
    const before = ['synthese', 'technique', 'risques', 'constats', 'discussion', 'conclusions'].map((k) => t.rapport.indexOf(k)).find((i) => i >= 0);
    const after = t.rapport.indexOf('chrono');
    t.rapport.splice(after >= 0 ? after + 1 : before ?? t.rapport.length, 0, 'matrice', 'rapprochements', 'hypotheses');
  }

  // Ce qu'est une information : à ne jamais confondre.
  const STATUTS_EXTRAIT = ['Information tirée d’une pièce', 'Déclaration d’une personne', 'Observation du professionnel', 'Hypothèse de travail', 'Analyse', 'Conclusion', 'Fait établi'];

  const typeDe = (nom) => TYPES.find((t) => t.nom === nom) || TYPES[0];
  const TYPES_ENTRETIEN = ['Premier contact', 'Personne mise en cause', 'Victime', 'Témoin ou entourage', 'Professionnel', 'Restitution'];

  const api = { TYPES_ENTRETIEN, SECTIONS, TYPES, STATUTS_EXTRAIT, typeDe };
  if (typeof module === 'object') module.exports = api;
  else root.Missions = api;
})(this);
