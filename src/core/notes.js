'use strict';

// Surlignages, commentaires et signets d'un PDF, et relevé de ces annotations.
const repo = require('./repo');

// Pour un « Repère » dans un enregistrement, `page` est la seconde.
// Surligneurs : la couleur n'est jamais seule, chacune porte un sujet écrit.
const COLORS = { jaune: 'Général', vert: 'Témoignages', rose: 'Les faits', orange: 'À vérifier', bleu: 'Personnes' };

function colors(db) {
  let own = {};
  try { own = JSON.parse(db.prepare('SELECT surligneurs AS s FROM reglage WHERE id = 1').get().s || '{}'); } catch { /* sujets d'origine */ }
  return Object.fromEntries(Object.entries(COLORS).map(([key, label]) => [key, own[key] || label]));
}

function setColors(db, labels) {
  const kept = Object.fromEntries(Object.keys(COLORS).map((key) => [key, String(labels?.[key] ?? '').trim().slice(0, 40)]));
  db.prepare('UPDATE reglage SET surligneurs = ? WHERE id = 1').run(JSON.stringify(kept));
}

const KINDS = ['Surlignage', 'Commentaire', 'Signet', 'Repère'];
const time = (s) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

const piece = (db, id) => {
  const p = db.prepare('SELECT id, mission_id, cote, titre, uid, empreinte FROM piece WHERE id = ?').get(id);
  if (!p) throw new Error('Pièce introuvable.');
  return p;
};

const inside = (n) => Number.isFinite(n) && n >= 0 && n <= 1;

// `ancienne` : l'annotation a été faite sur un fichier remplacé depuis.
function list(db, pieceId) {
  const { empreinte } = piece(db, pieceId);
  return db.prepare('SELECT * FROM piece_note WHERE piece_id = ? ORDER BY page, id').all(pieceId)
    .map((n) => ({ ...n, zones: JSON.parse(n.zones || '[]'), ancienne: n.empreinte !== empreinte }));
}

// `position` : début d'un surlignage fait dans le texte lu, en nombre de caractères dans la page.
function add(db, pieceId, { page, genre, zones = [], texte, commentaire, couleur, position }) {
  const p = piece(db, pieceId);
  if (!KINDS.includes(genre)) throw new Error('Annotation inconnue.');
  if (!Number.isInteger(page) || page < (genre === 'Repère' ? 0 : 1)) throw new Error('Page incorrecte.');
  if (!Array.isArray(zones) || zones.length > 500 || !zones.every((z) => Array.isArray(z) && z.length === 4 && z.every(inside))) throw new Error('Zone incorrecte.');
  const quoted = String(texte || '').trim().slice(0, 5000);
  const comment = String(commentaire || '').trim().slice(0, 5000);
  const inText = Number.isInteger(position) && position >= 0 && !!quoted;
  if (genre === 'Surlignage' && !zones.length && !inText) throw new Error('Choisissez au moins une ligne ou tracez une zone.');
  if (genre === 'Commentaire' && !comment) throw new Error('Écrivez le commentaire.');
  return Number(db.prepare('INSERT INTO piece_note (mission_id, piece_id, page, genre, zones, texte, commentaire, empreinte, date, couleur, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(p.mission_id, p.id, page, genre, JSON.stringify(zones), quoted, comment, p.empreinte, new Date().toISOString(), genre === 'Surlignage' ? (Object.hasOwn(COLORS, couleur) ? couleur : 'jaune') : null, inText ? position : null).lastInsertRowid);
}

const remove = (db, id) => { db.prepare('DELETE FROM piece_note WHERE id = ?').run(id); };

function summary(db, pieceId) {
  const p = piece(db, pieceId);
  const mission = repo.get(db, 'mission', p.mission_id);
  const name = [p.cote, p.titre].filter(Boolean).join(' – ');
  const blocks = [
    { kind: 'title', text: 'Relevé des annotations' },
    { kind: 'field', label: 'Dossier', text: `${mission.reference} – ${mission.titre}` },
    { kind: 'field', label: 'Pièce', text: `${p.uid} – ${name}` },
    { kind: 'field', label: 'Empreinte SHA-256 du fichier actuel', text: p.empreinte || 'aucune' },
  ];
  const notes = list(db, pieceId);
  const subjects = colors(db);
  for (const n of notes) {
    blocks.push({ kind: 'heading', level: 1, text: `${n.genre === 'Repère' ? time(n.page) : `Page ${n.page}`} – ${n.genre}${n.ancienne ? ' (faite sur un fichier remplacé depuis)' : ''}` });
    if (n.genre === 'Surlignage') blocks.push({ kind: 'field', label: 'Sujet', text: `${subjects[n.couleur || 'jaune']} (${n.couleur || 'jaune'})` });
    if (n.texte) blocks.push({ kind: 'field', label: 'Passage', text: `« ${n.texte} »` });
    if (n.commentaire) blocks.push({ kind: 'field', label: 'Commentaire', text: n.commentaire });
    if (!n.texte && n.zones.length) blocks.push({ kind: 'text', italics: true, text: 'Zone tracée sur l’image de la page.' });
  }
  if (!notes.length) blocks.push({ kind: 'text', text: 'Aucune annotation.' });
  return { title: `Annotations – ${name}`, header: mission.reference, footer: 'Confidentiel', blocks };
}

function transcribe(db, pieceId, text) {
  const p = piece(db, pieceId);
  db.prepare('UPDATE piece SET transcription = ? WHERE id = ?').run(String(text || '').slice(0, 2000000), p.id);
  repo.log(db, p.mission_id, `Transcription de la pièce « ${p.titre} » enregistrée`, new Date(), p.id);
}

module.exports = { colors, setColors, list, add, remove, summary, transcribe };
