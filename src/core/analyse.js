'use strict';

// Aide à l'analyse : signale ce qui mérite vérification et rassemble ce qui concerne un sujet.
const repo = require('./repo');

const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const fold = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const fr = (iso) => iso.split('-').reverse().join('/');
const short = (s) => (s.length > 90 ? `${s.slice(0, 90)}…` : s);

// Dates complètes citées dans un texte, au format ISO.
function dates(text) {
  const found = new Set();
  const t = fold(text);
  const add = (d, m, y) => { if (d >= 1 && d <= 31 && m >= 1 && m <= 12) found.add(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`); };
  for (const x of t.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) add(Number(x[1]), Number(x[2]), x[3]);
  for (const x of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:er)? (${MONTHS.join('|')}) (\\d{4})\\b`, 'g'))) add(Number(x[1]), MONTHS.indexOf(x[2]) + 1, x[3]);
  return [...found];
}

function signals(db, missionId) {
  const extraits = repo.list(db, 'extrait', missionId);
  const events = repo.list(db, 'evenement', missionId);
  const hypotheses = repo.list(db, 'hypothese', missionId);
  const elements = repo.list(db, 'element', missionId);
  const out = [];
  const add = (nature, texte, onglet) => out.push({ nature, texte, onglet });
  for (const x of extraits) {
    if (!x.piece_id) add('Référence manquante', `Extrait sans pièce source : « ${short(x.texte)} »`, 'extraits');
    const event = events.find((e) => e.id === x.evenement_id);
    const cited = event ? dates(x.texte) : [];
    if (cited.length && !cited.includes(event.date)) add('Date à vérifier', `Un extrait rattaché à l’événement du ${fr(event.date)} cite le ${cited.map(fr).join(', ')} : « ${short(x.texte)} »`, 'extraits');
  }
  for (const e of events) if (!e.piece_id) add('Référence manquante', `Événement sans pièce source : ${fr(e.date)} – ${short(e.description)}`, 'chrono');
  for (const h of hypotheses) {
    const own = elements.filter((x) => x.hypothese_id === h.id);
    if (!own.length) add('Hypothèse non étayée', `Aucun élément noté pour : ${short(h.enonce)}`, 'analyse');
    else if (!own.some((x) => x.sens === 'Défavorable')) add('Contre-examen', `Aucun élément défavorable noté pour : ${short(h.enonce)}. En a-t-on cherché ?`, 'analyse');
  }
  return out;
}

// Ce qui reste ouvert avant de conclure, d'où que ce soit dans le dossier.
function open(db, missionId) {
  const out = [];
  for (const r of repo.list(db, 'rapprochement', missionId)) if (r.etat === 'À éclaircir') out.push({ nature: 'Contradiction à éclaircir', texte: r.objet });
  for (const r of repo.list(db, 'reponse', missionId)) if (!r.reponse?.trim()) out.push({ nature: 'Question posée sans réponse', texte: r.question });
  for (const h of repo.list(db, 'hypothese', missionId)) if (['Non vérifiée', 'Partiellement étayée'].includes(h.degre)) out.push({ nature: `Hypothèse ${h.degre.toLowerCase()}`, texte: h.enonce });
  return out;
}

const SOURCES = [
  ['extrait', 'Extrait', ['auteur', 'texte', 'commentaire'], 'extraits'],
  ['evenement', 'Événement', ['date', 'lieu', 'description'], 'chrono'],
  ['acteur', 'Acteur', ['nom', 'role', 'note'], 'mission'],
  ['entretien', 'Entretien', ['personne', 'lieu', 'compte_rendu'], 'entretiens'],
  ['echange', 'Échange', ['objet', 'expediteur', 'destinataires', 'resume'], 'echanges'],
  ['noeud', 'Relations', ['nom', 'note'], 'relations'],
  ['facteur', 'Passage à l’acte', ['description', 'analyse'], 'acte'],
  ['hypothese', 'Hypothèse', ['enonce'], 'analyse'],
  ['element', 'Élément d’hypothèse', ['texte'], 'analyse'],
  ['lacune', 'Question ouverte', ['question', 'manque', 'demarche'], 'analyse'],
];

// `sujet` : un nom, un lieu, une question… ou un événement désigné par son numéro.
function synthesis(db, missionId, { sujet = '', evenement = null }) {
  const words = fold(sujet).split(/\s+/).filter(Boolean);
  if (!evenement && fold(sujet).trim().length < 2) throw new Error('Indiquez au moins deux caractères, ou choisissez un événement.');
  const matches = (text) => words.every((w) => fold(text).includes(w));
  const results = [];
  for (const [table, libelle, cols, onglet] of SOURCES) {
    for (const row of repo.list(db, table, missionId)) {
      const text = cols.map((c) => row[c]).filter(Boolean).join(' · ');
      if (evenement ? !((table === 'extrait' && row.evenement_id === evenement) || (table === 'evenement' && row.id === evenement)) : !matches(text)) continue;
      results.push({ libelle, onglet, texte: table === 'evenement' ? `${fr(row.date)} · ${[row.lieu, row.description].filter(Boolean).join(' · ')}` : text, piece_id: row.piece_id || null, page: row.page || null });
    }
  }
  if (!evenement) {
    const pages = db.prepare('SELECT p.id, p.cote, p.titre, t.page, t.texte FROM texte_piece t JOIN piece p ON p.id = t.piece_id WHERE p.mission_id = ? ORDER BY p.cote, p.id, t.page').iterate(missionId);
    for (const p of pages) {
      if (results.length >= 200) break;
      if (!matches(p.texte)) continue;
      const at = Math.max(0, fold(p.texte).indexOf(words[0]) - 80);
      results.push({ libelle: 'Texte d’une pièce', onglet: 'pieces', texte: `${[p.cote, p.titre].filter(Boolean).join(' – ')}, page ${p.page} : …${p.texte.slice(at, at + 200)}…`, piece_id: p.id, page: p.page });
    }
  }
  return results.slice(0, 200);
}

module.exports = { dates, signals, open, synthesis };
