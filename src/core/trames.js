'use strict';

// Trames d'entretien proposées, modifiables dans les paramètres.
// Chaque ligne devient une rubrique à remplir ; les lignes « - » qui suivent sont des repères.
const DEFAULTS = {
  'Premier contact': {
    'Premier entretien': ['Cadre et limites de la confidentialité', '- mandat, destinataires de l’écrit, droit de ne pas répondre', 'Parcours de vie', 'Situation actuelle', 'Récit des faits', 'Projet et perspectives'],
    'Prise de contact courte': ['Cadre et consentement', 'Demande ou motif de la rencontre', 'Urgences et besoins immédiats', 'Suite convenue'],
  },
  'Personne mise en cause': {
    'Parcours de vie': ['Enfance et famille', 'Scolarité et travail', 'Vie affective et sociale', 'Santé et consommations', 'Antécédents'],
    'Récit des faits et passage à l’acte': ['Contexte avant les faits', 'Récit des faits', '- avec les mots de la personne, sans question suggestive', 'État au moment des faits', 'Après les faits', 'Regard porté sur les faits'],
  },
  Victime: {
    'Récit et retentissement': ['Cadre et précautions', '- pauses possibles, personne de confiance', 'Récit libre', 'Retentissement physique et psychologique', 'Retentissement social et professionnel', 'Besoins de protection'],
    'Évaluation des besoins': ['Sécurité actuelle', 'Soutiens disponibles', 'Risque de victimisation répétée', 'Orientations proposées'],
  },
  'Témoin ou entourage': {
    'Témoin': ['Lien avec les personnes concernées', 'Ce qui a été vu ou entendu directement', 'Ce qui a été rapporté par d’autres', 'Précisions sur les lieux et les horaires'],
    'Famille ou proche': ['Lien et fréquence des contacts', 'Parcours connu de la personne', 'Changements observés', 'Attentes'],
  },
  'Professionnel': {
    'Partenaire ou professionnel': ['Fonction et cadre de l’intervention', 'Éléments communicables', '- secret professionnel : préciser ce qui l’autorise', 'Points de vigilance', 'Suite convenue'],
  },
  Restitution: {
    'Restitution des conclusions': ['Rappel de la mission', 'Conclusions présentées', 'Observations de la personne', 'Suites'],
  },
};

const TYPES = Object.keys(DEFAULTS);

// Une seule fois par base : une trame supprimée ensuite ne revient pas.
function seed(db) {
  if (db.prepare('SELECT trames_proposees AS t FROM reglage WHERE id = 1').get().t) return;
  db.transaction(() => {
    const has = db.prepare('SELECT 1 FROM trame WHERE nom = ?');
    const add = db.prepare('INSERT INTO trame (nom, contenu, type_entretien) VALUES (?, ?, ?)');
    for (const [type, list] of Object.entries(DEFAULTS)) {
      for (const [nom, lines] of Object.entries(list)) if (!has.get(nom)) add.run(nom, lines.join('\n'), type);
    }
    db.prepare('UPDATE reglage SET trames_proposees = 1 WHERE id = 1').run();
  })();
}

module.exports = { TYPES, DEFAULTS, seed };
