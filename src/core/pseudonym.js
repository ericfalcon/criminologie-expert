'use strict';

// Pseudonymisation des rapports : les termes connus du dossier sont remplacés par des codes.
// Ce n'est pas une anonymisation : un détail peut suffire à reconnaître quelqu'un, d'où la relecture.
const repo = require('./repo');
const { content, frDate } = require('./report');

const CODES = [
  [/mis en cause|sujet/i, 'SUJET', true],
  [/victime|partie civile/i, 'VICTIME'],
  [/témoin/i, 'TEMOIN', true],
  [/avocat/i, 'AVOCAT'],
  [/magistrat/i, 'MAGISTRAT'],
  [/expert/i, 'EXPERT'],
  [/demandeur/i, 'DEMANDEUR'],
  [/défendeur/i, 'DEFENDEUR'],
  [/mandant|commanditaire/i, 'MANDANT'],
  [/lieu/i, 'LIEU'],
];
const SMALL = new Set(['me', 'm', 'mme', 'mlle', 'dr', 'pr', 'maître', 'monsieur', 'madame', 'de', 'du', 'des', 'la', 'le', 'les', 'et', 'née', 'fictif', 'fictive', 'société', 'cabinet', 'tribunal']);

// Lieux trop généraux pour identifier quelqu'un, et dont le remplacement abîmerait le texte.
const GENERIC = /^(cabinet|domicile|visio(conférence)?|téléphone|bureau|tribunal|maison d[’']arrêt|voie publique|prison|hôpital)$/i;

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');

// Motif d'un terme, insensible à la casse et aux accents, limité aux mots entiers.
function pattern(term) {
  const letters = [...fold(term.trim())].map((c) => {
    if (/\s/.test(c)) return '\\s+';
    if (/['’]/.test(c)) return '[\'’]';
    return /\p{L}/u.test(c) ? `${c}\\p{M}*` : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return `(?<![\\p{L}\\p{N}])${letters.join('').replace(/\\s\+(\\s\+)+/g, '\\s+')}(?![\\p{L}\\p{N}])`;
}

// Remplacement en une seule passe, le terme le plus long d'abord.
function replacer(terms) {
  const usable = terms.filter((t) => t.terme && t.terme.trim().length >= 2).sort((a, b) => b.terme.length - a.terme.length);
  if (!usable.length) return (text) => text;
  const all = new RegExp(usable.map((t) => `(${pattern(t.terme)})`).join('|'), 'giu');
  return (text) => {
    // La comparaison se fait sur le texte décomposé, pour ignorer les accents.
    const plain = String(text).normalize('NFD');
    return plain.replace(all, (...found) => usable[found.slice(1, usable.length + 1).findIndex((g) => g !== undefined)].remplacement).normalize('NFC');
  };
}

// Coordonnées reconnaissables à leur forme, même si elles ne sont pas dans la liste.
const SHAPES = [
  [/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '[COURRIEL]'],
  [/\bFR\d{2}(?: ?[A-Z0-9]{4}){5} ?[A-Z0-9]{3}\b/g, '[IBAN]'],
  [/(?<!\d)[12] ?\d{2} ?(?:0[1-9]|1[0-2]) ?\d{2} ?\d{3} ?\d{3}(?: ?\d{2})?(?!\d)/g, '[N° SÉCURITÉ SOCIALE]'],
  [/(?<![\d+])(?:\+33 ?|0)[1-9](?:[ .-]?\d{2}){4}(?!\d)/g, '[TÉLÉPHONE]'],
  [/\b[A-Z]{2}-\d{3}-[A-Z]{2}\b/g, '[IMMATRICULATION]'],
];

function letter(n) {
  return n < 26 ? String.fromCharCode(65 + n) : letter(Math.floor(n / 26) - 1) + letter(n % 26);
}

// Ajoute à la liste les termes du dossier qui n'y sont pas, sans toucher aux choix déjà faits.
function suggest(db, missionId) {
  const m = repo.get(db, 'mission', missionId);
  if (!m) throw new Error('Mission introuvable.');
  const known = repo.list(db, 'pseudonyme', missionId);
  const seen = new Map(known.map((t) => [fold(t.terme), t.remplacement]));
  const used = new Set(known.map((t) => t.remplacement));
  let added = 0;
  const add = (terme, remplacement) => {
    const value = String(terme || '').trim();
    if (value.length < 2 || seen.has(fold(value))) return;
    repo.save(db, 'pseudonyme', { mission_id: missionId, terme: value, remplacement });
    seen.set(fold(value), remplacement);
    used.add(remplacement);
    added++;
  };
  const code = (role) => {
    const [, prefix, lettered] = CODES.find(([re]) => re.test(role)) || [null, 'PERSONNE'];
    let n = 0;
    let value;
    do value = `${prefix}_${lettered ? letter(n++) : ++n}`;
    while (used.has(value));
    return value;
  };

  const people = [];
  const person = (name, role) => {
    const value = String(name || '').trim();
    if (value.length < 2 || people.some((p) => fold(p.name) === fold(value))) return;
    const replacement = seen.get(fold(value)) || code(role);
    used.add(replacement);
    people.push({ name: value, replacement });
  };
  person(m.personne_nom, m.personne_statut || 'Mis en cause');
  const acteurs = repo.list(db, 'acteur', missionId);
  for (const a of acteurs) person(a.nom, a.role);
  const contact = m.contact_id && repo.get(db, 'contact', m.contact_id);
  person(contact ? contact.nom : m.commanditaire, 'Mandant');
  person(m.magistrat, 'Magistrat');
  for (const e of repo.list(db, 'entretien', missionId)) person(e.personne, 'Témoin');
  for (const n of repo.list(db, 'noeud', missionId)) person(n.nom, n.type || 'Autre');
  for (const d of repo.list(db, 'dire', missionId)) person(d.avocat, 'Avocat');
  for (const x of repo.list(db, 'extrait', missionId)) person(x.auteur, 'Témoin');

  db.transaction(() => {
    for (const p of people) add(p.name, p.replacement);
    // Un nom ou un prénom employé seul : même code s'il ne désigne qu'une personne.
    const parts = new Map();
    for (const p of people) {
      // Une précision entre parenthèses n'est pas un nom.
      for (const part of p.name.replace(/\([^)]*\)/g, ' ').split(/[^\p{L}-]+/u)) {
        if (part.length < 3 || SMALL.has(part.toLocaleLowerCase('fr')) || part === p.name) continue;
        const entry = parts.get(fold(part)) || { part, codes: new Set() };
        entry.codes.add(p.replacement);
        parts.set(fold(part), entry);
      }
    }
    for (const { part, codes } of parts.values()) add(part, codes.size === 1 ? [...codes][0] : code('Nom partagé'));

    add(m.numero, '[NUMÉRO DE PROCÉDURE]');
    add(m.reference, '[RÉFÉRENCE]');
    add(m.juridiction, '[JURIDICTION]');
    add(m.minute, '[N° DE MINUTE]');
    add(frDate(m.personne_naissance), '[DATE DE NAISSANCE]');
    for (const a of acteurs) {
      for (const line of String(a.coordonnees || '').split(/\r?\n/)) if (line.trim().length >= 6) add(line, '[ADRESSE]');
      for (const plate of String(a.vehicules || '').split(/[;,\r\n]+/)) if (plate.trim().length >= 4) add(plate, '[VÉHICULE]');
    }
    const places = [...repo.list(db, 'evenement', missionId), ...repo.list(db, 'entretien', missionId), ...repo.list(db, 'vacation', missionId), ...repo.list(db, 'reunion', missionId)];
    for (const x of places) if (x.lieu && !GENERIC.test(x.lieu.trim()) && !seen.has(fold(x.lieu.trim()))) add(x.lieu, code('Lieu'));
  })();
  return added;
}

const TEXT_KEYS = ['text', 'label'];

// Le rapport du dossier, pseudonymisé. Les images et la signature sont retirées.
function report(db, missionId) {
  const terms = repo.list(db, 'pseudonyme', missionId);
  if (!terms.length) throw new Error('La liste des remplacements est vide.');
  const source = content(db, missionId);
  const listed = replacer(terms);
  let replaced = 0;
  const change = (value) => {
    const before = String(value);
    // Les formes d'abord : un nom de la liste contenu dans une adresse la rendrait méconnaissable.
    const after = listed(SHAPES.reduce((text, [re, by]) => text.replace(re, by), before));
    if (after !== before.normalize('NFC')) replaced++;
    return after;
  };
  const blocks = [{ kind: 'band', text: 'VERSION PSEUDONYMISÉE' }];
  for (const b of source.blocks) {
    if (b.kind === 'signature') continue;
    if (b.kind === 'image') {
      blocks.push({ kind: 'text', text: '[Image retirée de la version pseudonymisée]', italics: true });
      continue;
    }
    // Les empreintes permettraient de rapprocher un extrait du fichier d'origine.
    if (b.kind === 'field' && b.label.startsWith('Empreinte')) continue;
    const copy = { ...b };
    // Le texte est remplacé d'un bloc : les fragments en gras garderaient les noms d'origine.
    delete copy.runs;
    for (const key of TEXT_KEYS) if (copy[key]) copy[key] = change(copy[key]);
    if (b.kind === 'table') copy.rows = b.rows.map((row) => row.map(change));
    blocks.push(copy);
  }
  return { title: change(source.title), header: change(source.header), footer: change(source.footer), blocks, replaced };
}

const lines = (doc) => doc.blocks.flatMap((b) => {
  if (b.kind === 'table') return [b.head, ...b.rows].map((r) => r.join(' | '));
  if (b.kind === 'field') return [`${b.label} : ${b.text}`];
  return b.text ? [b.text] : [];
});

// Mots à majuscule en milieu de phrase : de possibles noms oubliés, à vérifier à la relecture.
function suspects(doc) {
  const found = new Set();
  for (const line of [doc.header, ...lines(doc)]) {
    for (const [word] of line.matchAll(/(?<=[\p{Ll},;] )\p{Lu}\p{Ll}[\p{L}-]+/gu)) found.add(word);
  }
  return [...found].sort((a, b) => a.localeCompare(b, 'fr'));
}

function preview(db, missionId) {
  const doc = report(db, missionId);
  return { lines: lines(doc), suspects: suspects(doc), replaced: doc.replaced };
}

module.exports = { suggest, report, preview, replacer };
