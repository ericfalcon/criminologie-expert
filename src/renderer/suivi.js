'use strict';

// Compte le temps passé dans un dossier, tant qu'il y a de l'activité et que la fenêtre est devant.
const ACTIVITES_AUTO = {
  pieces: 'Lecture des pièces', chrono: 'Analyse', extraits: 'Analyse', matrice: 'Analyse', analyse: 'Analyse', constats: 'Analyse',
  acte: 'Analyse', evaluations: 'Analyse', relations: 'Analyse', contradictoire: 'Analyse', conseil: 'Analyse', enquete: 'Enquête',
  entretiens: 'Entretiens', seances: 'Séances', echanges: 'Échanges', transmissions: 'Échanges', rapport: 'Rédaction du rapport',
  mission: 'Gestion du dossier', personne: 'Gestion du dossier', suivi: 'Gestion du dossier', cloture: 'Gestion du dossier',
};

const minuteur = {
  travail: null, // { mission, activite }
  pause: false,
  delai: 5 * 60000, // réglé à l'ouverture d'après les préférences
  restes: new Map(), // secondes pas encore enregistrées, par dossier et activité
  saisie: Date.now(),
  tic: Date.now(),

  // Les écrans de facturation ne sont pas comptés : ils n'ont pas d'activité.
  sur(mission, activite) { this.travail = activite ? { mission, activite } : null; this.tic = Date.now(); },
  hors() { this.travail = null; },

  async compter(secondes) {
    if (!this.travail || this.pause) return;
    const { mission, activite } = this.travail;
    const cle = `${mission}|${activite}`;
    const total = (this.restes.get(cle) || 0) + secondes;
    const minutes = Math.floor(total / 60);
    this.restes.set(cle, total - minutes * 60);
    if (minutes) await call('suivi:add', mission, activite, minutes);
  },

  // Au verrouillage : une demi-minute entamée compte pour une minute.
  async solder() {
    const restes = [...this.restes];
    this.restes.clear();
    for (const [cle, secondes] of restes) {
      const [mission, activite] = cle.split('|');
      if (secondes >= 30) await call('suivi:add', Number(mission), activite, 1);
    }
  },
};

// Un écran d'un dossier : le temps qu'on y passe est compté sous cette activité.
function ecranDossier(mission, activite, ...contenu) {
  layout('missions', ...contenu);
  minuteur.sur(mission, activite);
}

for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'scroll']) {
  document.addEventListener(type, () => { minuteur.saisie = Date.now(); }, { capture: true, passive: true });
}

setInterval(() => {
  const now = Date.now();
  // Plafonné : une mise en veille ne doit pas être comptée.
  const secondes = Math.min(10, Math.round((now - minuteur.tic) / 1000));
  minuteur.tic = now;
  if (mask || root.hidden) return;
  // Écouter ou regarder une pièce est du travail, même sans toucher au poste.
  const lecture = [...document.querySelectorAll('audio, video')].some((m) => !m.paused);
  if (lecture) resetIdle();
  else if (!document.hasFocus() || now - minuteur.saisie > minuteur.delai) return;
  minuteur.compter(secondes).catch(() => {});
}, 5000);
