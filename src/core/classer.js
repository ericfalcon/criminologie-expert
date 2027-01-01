'use strict';

// Propose une étiquette pour les pièces qui n'en ont pas, d'après des mots repérés. C'est une
// proposition : l'utilisateur la valide, et le mot qui l'a motivée est montré.
const repo = require('./repo');

const fold = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'").toLowerCase();

// Du plus précis au plus général.
const RULES = [
  ['Expertise psychiatrique ou psychologique', /expertise (psychiatrique|psychologique|medico-psychologique)|examen psychiatrique/],
  ['Audition', /proces[- ]verbal d'audition|\baudition d[eu']|\binterrogatoire\b/],
  ['Procès-verbal', /proces[- ]verbal/],
  ['Rapport médical', /certificat medical|rapport medical|compte[- ]rendu d'hospitalisation|\bautopsie\b|medecin legiste/],
  ['Scellé', /\bscelles?\b/],
  ['Courrier', /\bcourriel\b|\bcourrier\b|\blettre (a|au|du|de)\b|madame, monsieur/],
];

function guess(name, title, text) {
  if (/\.(jpe?g|png|webp|heic|tiff?)$/i.test(name || '')) return ['Photographie', 'fichier image'];
  if (/\.(mp3|wav|m4a|ogg|flac|mp4|mov)$/i.test(name || '')) return ['Enregistrement audio', 'fichier audio ou vidéo'];
  if (/\.(eml|msg)$/i.test(name || '')) return ['Courrier', 'fichier de courriel'];
  // L'intitulé d'abord, puis le début du document : un mot cité plus loin ne dit pas sa nature.
  for (const [where, source] of [['intitulé', fold(`${title} ${name || ''}`)], ['début du texte', fold(String(text || '').slice(0, 1500))]]) {
    for (const [label, pattern] of RULES) {
      const found = source.match(pattern);
      if (found) return [label, `« ${found[0]} » (${where})`];
    }
  }
  return null;
}

function proposals(db, missionId) {
  const first = db.prepare('SELECT substr(texte, 1, 1500) AS t FROM texte_piece WHERE piece_id = ? ORDER BY page LIMIT 1');
  return repo.list(db, 'piece', missionId).filter((p) => !p.etiquette).flatMap((p) => {
    const found = guess(p.fichier_nom, p.titre, first.get(p.id)?.t);
    return found ? [{ id: p.id, titre: [p.cote, p.titre].filter(Boolean).join(' – '), etiquette: found[0], indice: found[1] }] : [];
  });
}

// Seules les propositions cochées sont appliquées, et jamais sur une étiquette déjà posée.
function apply(db, missionId, choices) {
  const set = db.prepare("UPDATE piece SET etiquette = ? WHERE id = ? AND mission_id = ? AND coalesce(etiquette, '') = ''");
  const allowed = new Set(proposals(db, missionId).map((p) => `${p.id}:${p.etiquette}`));
  return db.transaction(() => choices.filter((c) => allowed.has(`${c.id}:${c.etiquette}`))
    .reduce((n, c) => n + set.run(c.etiquette, c.id, missionId).changes, 0))();
}

module.exports = { guess, proposals, apply };
