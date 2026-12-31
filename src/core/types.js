'use strict';

// Les missions du criminologue libéral. Chaque type choisit les onglets du dossier et le plan du rapport.
// Ce fichier sert à la fois à l'interface et au rapport Word.
(function (root) {
  const TYPES = [
    {
      nom: 'Évaluation criminologique', famille: 'Personne',
      description: 'Comprendre le passage à l’acte et évaluer risques et protections.',
      onglets: ['personne', 'pieces', 'chrono', 'entretiens', 'acte', 'evaluations'],
      rapport: ['questions', 'personne', 'contexte', 'methode', 'chrono', 'entretiens', 'acte', 'evaluations', 'discussion', 'conclusions'],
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
      onglets: ['pieces', 'chrono', 'constats', 'acte'],
      rapport: ['questions', 'contexte', 'methode', 'chrono', 'constats', 'acte', 'discussion', 'conclusions'],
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
      onglets: ['personne', 'pieces', 'chrono', 'entretiens', 'constats'],
      rapport: ['questions', 'personne', 'contexte', 'methode', 'chrono', 'entretiens', 'constats', 'discussion', 'conclusions'],
    },
    {
      nom: 'Prévention et sûreté', famille: 'Organisation',
      description: 'Diagnostic pour une entreprise, une association ou une collectivité.',
      onglets: ['pieces', 'chrono', 'entretiens', 'constats'],
      rapport: ['questions', 'contexte', 'methode', 'chrono', 'entretiens', 'constats', 'discussion', 'conclusions'],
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
      onglets: ['pieces', 'constats'],
      rapport: ['questions', 'contexte', 'methode', 'constats', 'discussion', 'conclusions'],
    },
  ];
  const typeDe = (nom) => TYPES.find((t) => t.nom === nom) || TYPES[0];
  const api = { TYPES, typeDe };
  if (typeof module === 'object') module.exports = api;
  else root.Missions = api;
})(this);
