'use strict';

// Qui a reçu quoi, bordereau et traçabilité des pièces. Le logiciel rapporte ce qui a été noté :
// il ne prouve ni la réception, ni l'authenticité, ni la recevabilité.
const repo = require('./repo');

const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const fr = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const label = (p) => [p.cote, p.titre].filter(Boolean).join(' – ');
const PARTIES = /avocat|demandeur|defendeur|partie|magistrat|conseil|mis en cause|victime|plaignant/;

// « Maître Dupont <d@exemple.fr>; Greffe » donne deux noms.
const names = (text) => [...new Set(String(text || '').split(/[;,]/).map((x) => x.replace(/<[^>]*>/, '').trim() || x.replace(/[<>]/g, '').trim()).filter(Boolean))];

function record(db, missionId, echangeId, recipients, date, pieceIds) {
  const insert = db.prepare('INSERT INTO diffusion (mission_id, piece_id, echange_id, destinataire, date, libelle, empreinte) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const id of pieceIds) {
    const p = db.prepare('SELECT id, cote, titre, uid, empreinte FROM piece WHERE id = ? AND mission_id = ?').get(id, missionId);
    if (!p) continue;
    for (const name of recipients) insert.run(missionId, p.id, echangeId, name, date, label(p), p.empreinte);
    repo.log(db, missionId, `Pièce « ${p.titre} » notée transmise le ${fr(date)} à ${recipients.join(', ')}`, new Date(), p.id);
  }
}

// Transmission notée à la main : courrier, plateforme, remise en main propre…
function transmit(db, missionId, { destinataires, date, moyen, objet, pieces = [], accuse }) {
  const recipients = names(destinataires);
  if (!recipients.length) throw new Error('Indiquez au moins un destinataire.');
  if (!DATE.test(date || '')) throw new Error('Indiquez la date de la transmission.');
  if (!pieces.length) throw new Error('Choisissez au moins une pièce.');
  return db.transaction(() => {
    const chosen = pieces.map((id) => {
      const p = db.prepare('SELECT id, cote, titre, fichier_nom, empreinte FROM piece WHERE id = ? AND mission_id = ?').get(id, missionId);
      if (!p) throw new Error('Une pièce choisie n’est pas dans ce dossier.');
      return p;
    });
    const echange = repo.save(db, 'echange', { mission_id: missionId, date, sens: 'Envoyé', moyen: moyen || 'Courrier', destinataires: recipients.join('; '), objet: String(objet || '').trim() || 'Transmission de pièces', accuse });
    db.prepare('UPDATE echange SET jointes = ? WHERE id = ?').run(chosen.map((p) => `${label(p)}${p.empreinte ? ` : ${p.fichier_nom} — SHA-256 ${p.empreinte}` : ' (sans fichier)'}`).join('\n'), echange.id);
    record(db, missionId, echange.id, recipients, date, pieces);
    return echange.id;
  })();
}

// Tableau pièces × destinataires. Une case vide signifie « rien de noté », pas « non reçue ».
function state(db, missionId) {
  const rows = db.prepare('SELECT * FROM diffusion WHERE mission_id = ? ORDER BY date, id').all(missionId);
  const people = new Map();
  for (const a of repo.list(db, 'acteur', missionId)) if (a.nom && PARTIES.test(fold(a.role || ''))) people.set(fold(a.nom), a.nom);
  for (const r of rows) if (!people.has(fold(r.destinataire))) people.set(fold(r.destinataire), r.destinataire);
  const parties = [...people.values()];
  const pieces = repo.list(db, 'piece', missionId).map((p) => ({
    id: p.id,
    libelle: label(p),
    uid: p.uid,
    envois: parties.map((name) => rows.filter((r) => r.piece_id === p.id && fold(r.destinataire) === fold(name)).map((r) => ({ date: r.date, ancienne: !!r.empreinte && r.empreinte !== p.empreinte }))),
  }));
  return { parties, pieces };
}

// Fichiers identiques dans le même dossier.
function duplicates(db, missionId) {
  const groups = new Map();
  for (const p of repo.list(db, 'piece', missionId)) {
    if (!p.empreinte) continue;
    groups.set(p.empreinte, [...(groups.get(p.empreinte) || []), label(p)]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

function heading(db, missionId, title) {
  const m = db.prepare('SELECT * FROM mission WHERE id = ?').get(missionId);
  if (!m) throw new Error('Mission introuvable.');
  const cabinet = repo.get(db, 'cabinet', 1);
  return {
    mission: m,
    cabinet,
    doc: {
      title: `${title} – ${m.reference}`,
      header: cabinet.nom ? `${cabinet.nom} – ${m.reference}` : m.reference,
      footer: 'Confidentiel',
      blocks: [{ kind: 'title', text: title }, { kind: 'field', label: 'Dossier', text: `${m.reference} – ${m.titre}` }, { kind: 'field', label: 'Établi le', text: new Date().toLocaleDateString('fr-FR') }],
    },
  };
}

const size = (db, id) => db.prepare('SELECT coalesce(taille, length(fichier)) AS n FROM piece WHERE id = ?').get(id).n;

function bordereau(db, missionId) {
  const { doc } = heading(db, missionId, 'Bordereau des pièces');
  const pieces = repo.list(db, 'piece', missionId);
  doc.blocks.push({
    kind: 'table',
    head: ['Cote', 'Identifiant', 'Intitulé', 'Origine', 'Reçue le', 'Fichier'],
    rows: pieces.map((p) => [p.cote || '', p.uid, p.titre, p.origine || '', fr(p.date_reception), p.fichier_nom ? `${p.fichier_nom} (${Math.max(1, Math.round(size(db, p.id) / 1024))} Ko)` : 'aucun']),
  });
  doc.blocks.push({ kind: 'heading', level: 1, text: 'Empreintes SHA-256' });
  for (const p of pieces.filter((x) => x.empreinte)) doc.blocks.push({ kind: 'bullet', text: `${p.uid} : ${p.empreinte}` });
  doc.blocks.push({ kind: 'text', italics: true, text: `${pieces.length} pièce(s). Une empreinte montre qu’un fichier n’a pas changé depuis son calcul ; elle ne prouve ni son origine ni son authenticité.` });
  doc.blocks.push({ kind: 'signature', place: repo.get(db, 'cabinet', 1).lieu, date: new Date().toLocaleDateString('fr-FR'), signer: '', image: null });
  return doc;
}

function traceability(db, missionId) {
  const { doc, cabinet } = heading(db, missionId, 'Rapport de traçabilité des pièces');
  doc.blocks.push({ kind: 'text', italics: true, text: `Ce rapport décrit les opérations enregistrées par le logiciel sur un poste à utilisateur unique (${cabinet.nom || 'titulaire non renseigné'}). Le journal n’est pas infalsifiable : il ne garantit ni l’authenticité ni la recevabilité des pièces. Les opérations antérieures à l’enregistrement d’un identifiant n’y figurent pas par pièce.` });
  for (const p of repo.list(db, 'piece', missionId)) {
    doc.blocks.push({ kind: 'heading', level: 1, text: `${p.uid} – ${label(p)}` });
    if (p.empreinte) doc.blocks.push({ kind: 'field', label: 'Empreinte SHA-256', text: `${p.empreinte} (calculée le ${fr(p.empreinte_le)})` });
    const entries = db.prepare('SELECT date, action FROM journal WHERE piece_id = ? ORDER BY id').all(p.id);
    for (const e of entries) doc.blocks.push({ kind: 'bullet', text: `${new Date(e.date).toLocaleString('fr-FR')} : ${e.action}` });
    if (!entries.length) doc.blocks.push({ kind: 'text', italics: true, text: 'Aucune opération enregistrée.' });
  }
  return doc;
}

module.exports = { names, record, transmit, state, duplicates, bordereau, traceability };
