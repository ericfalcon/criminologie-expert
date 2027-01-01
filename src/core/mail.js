'use strict';

// Courriels : lecture de fichiers .eml et .msg, et préparation de brouillons.
// Rien n'est envoyé ni relevé : le logiciel ne se connecte à aucune messagerie.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PostalMime = require('postal-mime');
const MsgReader = require('@kenjiuno/msgreader').default;
const repo = require('./repo');
const { sha256 } = require('./integrity');
const trace = require('./trace');

const address = (name, email) => (name && email && name !== email ? `${name} <${email}>` : email || name || '');
const day = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('sv-SE') : null;
};
const ENTITES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', euro: '€', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ugrave: 'ù', ocirc: 'ô', icirc: 'î' };
// Un message en HTML ramené à son texte : sans les styles, un paragraphe par ligne.
const strip = (html) => String(html || '')
  .replace(/<!--[\s\S]*?-->|<(head|style|script)\b[\s\S]*?<\/\1>/gi, '')
  .replace(/\s+/g, ' ')
  .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
  .replace(/<\/t[dh]>/gi, ' ')
  .replace(/<[^>]+>/g, '')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, code) => {
    if (code[0] !== '#') return ENTITES[code.toLowerCase()] ?? all;
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : all;
  })
  .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// Outlook garde souvent le seul HTML, en octets, dans le jeu de caractères indiqué à part.
function htmlBody(m) {
  if (typeof m.html === 'string') return strip(m.html);
  if (!m.html) return strip(m.bodyHtml);
  const charset = m.internetCodepage === 65001 ? 'utf-8' : m.internetCodepage === 28605 ? 'iso-8859-15' : 'windows-1252';
  return strip(new TextDecoder(charset).decode(m.html));
}

async function parseEml(data) {
  const m = await new PostalMime().parse(data);
  if (!m.from && !m.subject && !m.date) throw new Error('Ce fichier n’est pas un courriel.');
  const list = (a) => (a || []).flatMap((x) => (x.group ? x.group : [x])).map((x) => address(x.name, x.address));
  return {
    expediteur: m.from ? list([m.from])[0] : '',
    destinataires: [...list(m.to), ...list(m.cc)].join(', '),
    date: day(m.date),
    objet: m.subject || '',
    texte: m.text || strip(m.html),
    attachments: m.attachments.map((a, i) => ({ nom: a.filename || `piece-jointe-${i + 1}${a.mimeType === 'message/rfc822' ? '.eml' : ''}`, data: Buffer.from(a.content), incorporee: a.disposition === 'inline' && !!a.contentId })),
  };
}

function parseMsg(data) {
  const reader = new MsgReader(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  const m = reader.getFileData();
  if (m.error || (!m.subject && !m.senderName && !m.body)) throw new Error('Ce fichier n’est pas un courriel Outlook lisible.');
  return {
    expediteur: address(m.senderName, m.senderSmtpAddress || m.senderEmail),
    destinataires: (m.recipients || []).map((r) => address(r.name, r.smtpAddress || r.email)).join(', '),
    date: day(m.messageDeliveryTime || m.clientSubmitTime || m.creationTime),
    objet: m.subject || '',
    texte: m.body?.trim() ? m.body : htmlBody(m),
    attachments: (m.attachments || []).map((a, i) => {
      const file = reader.getAttachment(a);
      return { nom: file.fileName || `piece-jointe-${i + 1}`, data: Buffer.from(file.content), incorporee: !!a.attachmentHidden };
    }),
  };
}

async function read(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== '.eml' && ext !== '.msg') throw new Error('Choisissez un fichier .eml ou .msg.');
  if (fs.statSync(filePath).size > repo.MAX_FILE) throw new Error('Fichier trop volumineux (200 Mo au maximum).');
  const data = fs.readFileSync(filePath);
  const mail = ext === '.eml' ? await parseEml(data) : parseMsg(data);
  return { ...mail, nom: path.basename(filePath), data, empreinte: sha256(data) };
}

const known = (db, missionId, hash) => db.prepare('SELECT cote, titre FROM piece WHERE mission_id = ? AND empreinte = ?').get(missionId, hash);
const label = (p) => p && ([p.cote, p.titre].filter(Boolean).join(' – '));

// Ce qui sera importé, sans rien écrire.
function preview(db, missionId, mail) {
  return {
    nom: mail.nom, expediteur: mail.expediteur, destinataires: mail.destinataires, date: mail.date, objet: mail.objet,
    extrait: mail.texte.trim().slice(0, 600),
    empreinte: mail.empreinte,
    deja: label(known(db, missionId, mail.empreinte)) || null,
    jointes: mail.attachments.map((a) => ({ nom: a.nom, taille: a.data.length, incorporee: a.incorporee, deja: label(known(db, missionId, sha256(a.data))) || null })),
  };
}

// Le message d'origine et les pièces jointes retenues deviennent des pièces, avec leur empreinte.
function importMail(db, missionId, mail, { sens, keep }) {
  if (!['Reçu', 'Envoyé'].includes(sens)) throw new Error('Indiquez si le message a été reçu ou envoyé.');
  if (known(db, missionId, mail.empreinte)) throw new Error('Ce message est déjà dans le dossier.');
  return db.transaction(() => {
    const add = (titre, fileName, data, note) => {
      const piece = repo.save(db, 'piece', { mission_id: missionId, titre, etiquette: 'Courriel', origine: mail.expediteur, date_reception: mail.date, note, rangement: 'echange' });
      repo.attachContent(db, piece.id, fileName, data);
      return piece.id;
    };
    const source = add(`Courriel : ${mail.objet || mail.nom}`, mail.nom, mail.data, `${sens} le ${mail.date || 'date inconnue'}`);
    const lines = [];
    for (const i of keep) {
      const a = mail.attachments[i];
      if (!a) throw new Error('Pièce jointe introuvable.');
      const hash = sha256(a.data);
      lines.push(`${a.nom} — SHA-256 ${hash}`);
      // Un fichier déjà présent n'est pas versé deux fois.
      if (!known(db, missionId, hash)) add(a.nom.replace(/\.[^.]+$/, ''), a.nom, a.data, `Joint au courriel « ${mail.objet} »`);
    }
    const echange = repo.save(db, 'echange', { mission_id: missionId, date: mail.date, sens, moyen: 'Courriel', expediteur: mail.expediteur, destinataires: mail.destinataires, objet: mail.objet, resume: mail.texte.trim().slice(0, 4000) });
    db.prepare('UPDATE echange SET jointes = ?, source_piece_id = ? WHERE id = ?').run(lines.join('\n') || null, source, echange.id);
    repo.log(db, missionId, `Courriel importé (${sens.toLowerCase()}) : « ${mail.objet} », ${lines.length} pièce(s) jointe(s)`);
    return echange.id;
  })();
}

// ── Brouillons ──
const oneLine = (s) => String(s || '').replace(/[\r\n\u0000-\u001f]+/g, ' ').trim();
const base64 = (data) => Buffer.from(data).toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');
// En-têtes accentués : mots encodés de longueur limitée (RFC 2047).
const encodeWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s
  : Array.from(s).reduce((parts, c) => {
    if (Buffer.byteLength(parts[parts.length - 1] + c) > 42) parts.push('');
    parts[parts.length - 1] += c;
    return parts;
  }, ['']).map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n '));
const recipients = (s) => oneLine(s).split(/[;,]/).map((x) => x.trim()).filter(Boolean).map((x) => {
  const m = /^(.*?)\s*<([^<>]+)>$/.exec(x);
  const email = m ? m[2].trim() : x;
  if (!/^[^\s@<>"]+@[^\s@<>"]+$/.test(email)) throw new Error(`Adresse électronique non reconnue : ${x}`);
  const name = m?.[1].replace(/"/g, '');
  if (!name) return email;
  return `${/^[\x20-\x7e]*$/.test(name) ? `"${name}"` : encodeWord(name)} <${email}>`;
});

function attachmentPart(name, data) {
  const clean = oneLine(name).replace(/["\\/]/g, '_');
  const ascii = clean.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]/g, '_');
  const full = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return [
    `Content-Type: application/octet-stream; name="${ascii}"`,
    `Content-Disposition: attachment; filename="${ascii}"; filename*=UTF-8''${full}`,
    'Content-Transfer-Encoding: base64',
    '',
    base64(data),
  ].join('\r\n');
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Fabrique le fichier .eml à ouvrir dans la messagerie et l'inscrit au registre comme brouillon.
function draft(db, missionId, { destinataires, copie, objet, texte, pieces = [], relance }) {
  const to = recipients(destinataires);
  const cc = recipients(copie);
  if (!to.length) throw new Error('Indiquez au moins un destinataire.');
  const subject = oneLine(objet);
  if (!subject) throw new Error('Indiquez l’objet du message.');
  if (relance && !DATE.test(relance)) throw new Error('Date de relance non valide.');
  const files = pieces.map((id) => {
    const p = db.prepare('SELECT cote, titre, fichier_nom, fichier, coffre FROM piece WHERE id = ? AND mission_id = ?').get(id, missionId);
    if (p?.coffre) throw new Error('Une pièce de plus de 200 Mo ne peut pas partir par courriel : utilisez un transfert chiffré.');
    if (!p?.fichier) throw new Error('Une pièce choisie n’a pas de fichier dans ce dossier.');
    return { ...p, empreinte: sha256(p.fichier) };
  });
  const lines = files.map((f) => `${label(f)} : ${f.fichier_nom} — SHA-256 ${f.empreinte}`);
  const body = [String(texte || '').trim(), files.length && ['', 'Bordereau des pièces jointes (empreintes SHA-256) :', ...lines.map((l, i) => `${i + 1}. ${l}`)].join('\n')].filter(Boolean).join('\n').replace(/\r?\n/g, '\r\n');
  const boundary = `bordereau-${crypto.randomBytes(12).toString('hex')}`;
  const eml = [
    `To: ${to.join(',\r\n ')}`,
    cc.length && `Cc: ${cc.join(',\r\n ')}`,
    `Subject: ${encodeWord(subject)}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(body),
    ...files.flatMap((f) => [`--${boundary}`, attachmentPart(f.fichier_nom, f.fichier)]),
    `--${boundary}--`,
    '',
  ].filter((l) => l !== false && l !== 0).join('\r\n');
  const id = db.transaction(() => {
    const echange = repo.save(db, 'echange', { mission_id: missionId, sens: 'Brouillon', moyen: 'Courriel', destinataires: [oneLine(destinataires), oneLine(copie)].filter(Boolean).join(', '), objet: subject, resume: String(texte || '').trim(), relance: relance || null });
    db.prepare('UPDATE echange SET jointes = ?, piece_ids = ? WHERE id = ?').run(lines.join('\n') || null, JSON.stringify(pieces), echange.id);
    repo.log(db, missionId, `Brouillon préparé : « ${subject} », ${files.length} pièce(s) jointe(s)`);
    return echange.id;
  })();
  return { id, eml: Buffer.from(eml, 'utf8') };
}

// C'est le praticien qui confirme l'envoi : le logiciel ne peut pas le savoir.
function markSent(db, echangeId, date = new Date().toLocaleDateString('sv-SE')) {
  db.transaction(() => {
    const e = db.prepare("SELECT * FROM echange WHERE id = ? AND sens = 'Brouillon'").get(echangeId);
    if (!e) throw new Error('Brouillon introuvable.');
    db.prepare("UPDATE echange SET sens = 'Envoyé', date = ? WHERE id = ?").run(date, e.id);
    trace.record(db, e.mission_id, e.id, trace.names(e.destinataires), date, JSON.parse(e.piece_ids || '[]'));
    if (e.relance) repo.save(db, 'tache', { mission_id: e.mission_id, titre: `Réponse attendue : ${e.objet}`, etat: 'En attente de réponse', relance: e.relance, echeance: e.relance });
    repo.log(db, e.mission_id, `Envoi déclaré : « ${e.objet} » à ${e.destinataires}`);
  })();
}

module.exports = { htmlText: htmlBody, parseEml, parseMsg, read, preview, importMail, draft, markSent };
