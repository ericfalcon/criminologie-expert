'use strict';

const { AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, Table, TableCell, TableRow, WidthType, HeadingLevel, Packer, PageNumber, Paragraph, TextRun } = require('docx');
const repo = require('./repo');
const { typeDe } = require('./types');

const frDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : iso || '');

// Le rapport est d'abord une liste de blocs, rendue ensuite en Word ou en PDF.
const title = (text, level = 1) => ({ kind: 'heading', level, text });
const line = (text, options = {}) => ({ kind: 'text', text, italics: !!options.italics });
const field = (label, value) => ({ kind: 'field', label, text: value || 'à compléter' });
const bullet = (text) => ({ kind: 'bullet', text });
const DEFAULT_ATTESTATION = 'Je soussigné(e) {{expert.nom}} atteste avoir personnellement accompli la mission qui m’a été confiée, et déclare l’avoir accomplie en mon honneur et en ma conscience.';

function content(db, missionId) {
  const m = repo.get(db, 'mission', missionId);
  if (!m) throw new Error('Mission introuvable.');
  const pieces = repo.list(db, 'piece', missionId);
  const entretiens = repo.list(db, 'entretien', missionId);
  const pieceName = (id) => {
    const p = pieces.find((x) => x.id === id);
    return p && [p.cote, p.titre].filter(Boolean).join(' – ');
  };
  const entretienName = (id) => {
    const e = entretiens.find((x) => x.id === id);
    return e && `entretien avec ${e.personne}${e.date ? ` du ${frDate(e.date)}` : ''}`;
  };

  const type = typeDe(m.type);
  const plan = repo.getPlan(db, m.type);
  const cabinet = repo.get(db, 'cabinet', 1);
  const contact = m.contact_id && repo.get(db, 'contact', m.contact_id);
  const out = [];

  // Variables {{…}} utilisables dans les textes saisis. Une variable inconnue reste visible.
  const variables = {
    'dossier.reference': m.reference,
    'dossier.numero_parquet': m.numero,
    'dossier.juridiction': m.juridiction,
    'dossier.magistrat': m.magistrat,
    'expert.nom': cabinet.nom,
    'personne.nom': m.personne_nom,
    'pieces.liste': pieces.map((p) => [p.cote, p.titre].filter(Boolean).join(' – ')).join(' ; '),
  };
  const fill = (text) => String(text).replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (all, key) => (Object.hasOwn(variables, key) && variables[key]) || all);
  const prose = (text, empty = 'À compléter.') => (text ? fill(text).split(/\r?\n/).map((l) => line(l)) : [line(empty, { italics: true })]);
  const h2 = (text) => out.push(title(text, 2));
  const h3 = (text) => out.push(title(text, 3));
  const list = (rows, toText, empty) => out.push(...(rows.length ? rows.map((r) => bullet(toText(r))) : [line(empty, { italics: true })]));
  const source = (...names) => {
    const found = names.filter(Boolean).join(' ; ');
    return found ? ` (source : ${found})` : '';
  };

  const sections = {
    questions: () => {
      out.push(...prose(m.questions));
      if (m.resume) {
        h2('Résumé des faits');
        out.push(...prose(m.resume));
      }
      const acteurs = repo.list(db, 'acteur', missionId);
      if (acteurs.length) {
        h2('Parties et intervenants');
        list(acteurs, (a) => `${a.role} : ${a.nom}`);
      }
    },
    personne: () => out.push(field('Nom', m.personne_nom), field('Date de naissance', frDate(m.personne_naissance)), ...prose(m.personne_infos, '')),
    contexte: () => out.push(...prose(m.contexte)),
    methode: () => {
      out.push(...prose(m.methodologie || plan.methodologie));
      if (type.onglets.includes('pieces')) {
        h2('Pièces consultées');
        list(pieces, (p) => [p.cote, p.titre, p.origine, p.date_reception && `reçue le ${frDate(p.date_reception)}`].filter(Boolean).join(' – '), 'Aucune pièce enregistrée.');
      }
      if (type.onglets.includes('entretiens')) {
        h2('Entretiens réalisés');
        list(entretiens, (e) => [frDate(e.date), e.personne, e.lieu, e.duree_min && `${e.duree_min} min`].filter(Boolean).join(' – '), 'Aucun entretien enregistré.');
      }
      if (type.onglets.includes('evaluations')) {
        h2('Outils et grilles d’évaluation utilisés');
        list([...new Set(repo.list(db, 'evaluation', missionId).map((e) => e.grille_nom))], (name) => name, 'Aucune grille utilisée.');
      }
    },
    chrono: () => list(repo.list(db, 'evenement', missionId), (e) => `${frDate(e.date)}${e.heure ? ` à ${e.heure}` : ''}${e.lieu ? `, ${e.lieu}` : ''} : ${e.description}${source(pieceName(e.piece_id))}`, 'Aucun événement enregistré.'),
    entretiens: () => {
      for (const e of entretiens) {
        h2([e.personne, frDate(e.date)].filter(Boolean).join(' – '));
        out.push(...prose(e.compte_rendu));
      }
      if (!entretiens.length) out.push(...prose(''));
    },
    constats: () => {
      const constats = repo.list(db, 'constat', missionId);
      if (!constats.length) out.push(...prose(''));
      for (const categorie of new Set(constats.map((c) => c.categorie))) {
        h2(categorie);
        list(constats.filter((c) => c.categorie === categorie), (c) => `${c.description} (priorité ${c.priorite.toLowerCase()})${c.recommandation ? `. Recommandation : ${c.recommandation}` : ''}${source(pieceName(c.piece_id))}`);
      }
    },
    acte: () => {
      const facteurs = repo.list(db, 'facteur', missionId);
      for (const d of repo.list(db, 'dimension')) {
        h2(`Dimension ${d.nom.toLowerCase()}`);
        list(facteurs.filter((x) => x.dimension_id === d.id), (x) => `${x.description} (${x.role.toLowerCase()})${x.analyse ? ` : ${x.analyse}` : ''}${source(pieceName(x.piece_id), entretienName(x.entretien_id))}`, 'Aucun élément retenu.');
      }
      h2('Articulation des dimensions');
      out.push(...prose(m.passage_acte));
    },
    evaluations: () => {
      const evaluations = repo.list(db, 'evaluation', missionId);
      if (!evaluations.length) out.push(...prose(''));
      for (const ev of evaluations) {
        h2([ev.grille_nom, frDate(ev.date)].filter(Boolean).join(' – '));
        const cotations = repo.list(db, 'cotation', ev.id);
        for (const [nature, heading] of [['Risque', 'Facteurs de risque'], ['Protection', 'Facteurs de protection']]) {
          const group = cotations.filter((c) => c.nature === nature);
          if (!group.length) continue;
          h3(heading);
          list(group, (c) => `${c.libelle} : ${c.niveau}${c.commentaire ? `. ${c.commentaire}` : ''}${source(pieceName(c.piece_id), entretienName(c.entretien_id))}`);
        }
        h3('Synthèse');
        out.push(...prose(ev.synthese));
        h3('Plan de suivi');
        out.push(...prose(ev.plan_suivi));
      }
    },
    seances: () => {
      const seances = repo.list(db, 'seance', missionId);
      if (!seances.length) out.push(...prose(''));
      for (const x of seances) {
        h2([x.intitule, frDate(x.date)].filter(Boolean).join(' – '));
        out.push(field('Public', x.public), field('Participants', x.participants && String(x.participants)), field('Durée', x.duree_min && `${x.duree_min} min`));
        for (const [heading, text] of [['Objectifs', x.objectifs], ['Contenu', x.contenu], ['Bilan', x.bilan]]) {
          h3(heading);
          out.push(...prose(text));
        }
      }
    },
    relations: () => {
      const noeuds = repo.list(db, 'noeud', missionId);
      const nom = (id) => noeuds.find((n) => n.id === id)?.nom;
      list(repo.list(db, 'lien', missionId), (l) => `${nom(l.source_id)} – ${l.libelle} – ${nom(l.cible_id)}${source(pieceName(l.piece_id))}`, 'Aucune relation enregistrée.');
    },
    attestation: () => out.push(...prose(cabinet.attestation || DEFAULT_ATTESTATION)),
    anamnese: () => out.push(...prose(m.anamnese)),
    retentissement: () => out.push(...prose(m.retentissement)),
    discussion: () => {
      for (const x of repo.list(db, 'reponse', missionId)) {
        h2(x.question);
        out.push(...prose(x.reponse));
      }
      out.push(...prose(m.discussion, repo.list(db, 'reponse', missionId).length ? '' : 'À compléter.'));
    },
    conclusions: () => out.push(...prose(m.conclusions)),
  };

  if (m.bandeau) out.push({ kind: 'band', text: m.bandeau });
  for (const text of [cabinet.nom, cabinet.titre, cabinet.diplomes, cabinet.inscription, cabinet.siret && `SIRET ${cabinet.siret}`, ...String(cabinet.adresse || '').split(/\r?\n/), cabinet.contact].filter(Boolean)) {
    out.push({ kind: 'letterhead', text });
  }
  out.push(
    { kind: 'title', text: type.nom },
    field('Référence', m.reference),
    field('Objet', m.titre),
    ...[['Numéro de parquet, d’instruction ou RG', m.numero], ['Juridiction', m.juridiction], ['Magistrat mandant', m.magistrat]].filter(([, value]) => value).map(([label, value]) => field(label, value)),
    field('Commanditaire', contact ? [contact.nom, contact.qualite].filter(Boolean).join(', ') : m.commanditaire),
    ...(m.personne_nom ? [field(m.personne_statut || 'Personne examinée', [m.personne_nom, m.personne_naissance && `né(e) le ${frDate(m.personne_naissance)}`].filter(Boolean).join(', '))] : []),
    field('Date de la mission', frDate(m.date_mission)),
    field('Échéance', frDate(m.echeance)),
  );
  plan.sections.filter((x) => x.actif).forEach((x, i) => {
    out.push(title(`${i + 1}. ${x.titre}`));
    sections[x.cle]();
  });
  const signature = repo.getSignature(db);
  out.push({ kind: 'signature', place: cabinet.lieu, date: '', image: signature });

  return {
    title: `${type.nom} – ${m.reference}`,
    header: cabinet.nom ? `${cabinet.nom} – ${m.reference}` : '',
    footer: cabinet.mention || 'Confidentiel',
    blocks: out,
  };
}

// ── Word ──
const HEADINGS = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 };

const frame = () => Object.fromEntries(['top', 'bottom', 'left', 'right'].map((side) => [side, { style: BorderStyle.SINGLE, size: 6, space: 4 }]));

// Dimensions lues dans l'en-tête PNG, réduites à 220 × 110 au plus.
function imageSize(png) {
  const width = png.readUInt32BE(16) || 1;
  const height = png.readUInt32BE(20) || 1;
  const scale = Math.min(1, 220 / width, 110 / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function paragraphs(b) {
  const spaced = { after: 80 };
  switch (b.kind) {
    case 'letterhead': return [new Paragraph({ text: b.text, alignment: AlignmentType.RIGHT })];
    case 'title': return [new Paragraph({ text: b.text, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER })];
    case 'heading': return [new Paragraph({ text: b.text, heading: HEADINGS[b.level], spacing: { before: 280, after: 140 } })];
    case 'text': return [new Paragraph({ children: [new TextRun({ text: b.text, italics: b.italics })], spacing: spaced })];
    case 'field': return [new Paragraph({ children: [new TextRun({ text: `${b.label} : `, bold: true }), new TextRun(b.text)], spacing: spaced })];
    case 'bullet': return [new Paragraph({ text: b.text, bullet: { level: 0 } })];
    case 'band': return [new Paragraph({ alignment: AlignmentType.CENTER, border: frame(), children: [new TextRun({ text: b.text, bold: true })], spacing: { after: 200 } })];
    case 'table': return [new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [b.head, ...b.rows].map((row, i) => new TableRow({ tableHeader: i === 0, children: row.map((t) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: String(t), bold: i === 0 })] })] })) })),
    })];
    case 'box': return [new Paragraph({ text: b.text, border: frame(), spacing: { before: 400, after: 1600 } })];
    case 'signature': return [
      new Paragraph({ text: `Fait à ${b.place || '____________'}, le ____________`, spacing: { before: 600 } }),
      new Paragraph({ text: 'Signature et cachet :' }),
      ...(b.image ? [new Paragraph({ children: [new ImageRun({ type: 'png', data: b.image, transformation: imageSize(b.image), altText: { name: 'signature', title: 'Signature', description: 'Signature de l’expert' } })] })] : []),
    ];
    default: throw new Error(`Bloc inconnu : ${b.kind}`);
  }
}

function toDocx(report) {
  const right = (children) => new Paragraph({ alignment: AlignmentType.RIGHT, children });
  return new Document({
    title: report.title,
    styles: { default: { document: { run: { font: 'Calibri', size: 22, language: { value: 'fr-FR' } } } } },
    sections: [{
      headers: report.header ? { default: new Header({ children: [right([new TextRun(report.header)])] }) } : {},
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [`${report.footer} – page `, PageNumber.CURRENT] })] })] }) },
      children: report.blocks.flatMap(paragraphs),
    }],
  });
}

// ── PDF (HTML imprimé par Electron) ──
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function html(b) {
  const t = escape(b.text ?? '');
  switch (b.kind) {
    case 'letterhead': return `<p class="right">${t}</p>`;
    case 'title': return `<h1>${t}</h1>`;
    case 'heading': return `<h${b.level + 1}>${t}</h${b.level + 1}>`;
    case 'text': return `<p>${b.italics ? `<em>${t}</em>` : t}</p>`;
    case 'field': return `<p><strong>${escape(b.label)} :</strong> ${t}</p>`;
    case 'bullet': return `<li>${t}</li>`;
    case 'band': return `<p class="band">${t}</p>`;
    case 'table': return `<table><thead><tr>${b.head.map((c) => `<th scope="col">${escape(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${escape(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    case 'box': return `<div class="box">${t}</div>`;
    case 'signature': return `<p class="sign">Fait à ${escape(b.place || '____________')}, le ____________</p><p>Signature et cachet :</p>${b.image ? `<img class="signature" alt="Signature de l’expert" src="data:image/png;base64,${b.image.toString('base64')}">` : ''}`;
    default: throw new Error(`Bloc inconnu : ${b.kind}`);
  }
}

const STYLE = `body { font: 11pt Calibri, "Segoe UI", sans-serif; color: #111; }
h1 { text-align: center; font-size: 18pt; } h2 { font-size: 14pt; margin-top: 18pt; } h3 { font-size: 12pt; } h4 { font-size: 11pt; }
h2, h3, h4 { break-after: avoid; } p { margin: 0 0 4pt; } .right { text-align: right; margin: 0; } .sign { margin-top: 30pt; }
.band { border: 1.5pt solid #111; text-align: center; font-weight: bold; padding: 4pt; margin-bottom: 10pt; }
table { width: 100%; border-collapse: collapse; margin: 6pt 0; } th, td { border: 1px solid #555; padding: 3pt 5pt; text-align: left; vertical-align: top; }
.box { border: 1px solid #111; height: 90pt; padding: 5pt; margin-top: 18pt; break-inside: avoid; }
.signature { max-width: 220px; max-height: 110px; }
.filigrane { position: fixed; top: 45%; left: -10%; width: 120%; text-align: center; transform: rotate(-35deg); font-size: 54pt; font-weight: bold; color: #000; opacity: .08; }`;

// Renvoie le contenu de la page et les réglages d'impression (en-tête et pied).
function toPrint(report, watermark) {
  const parts = [];
  let items = [];
  const flush = () => {
    if (items.length) parts.push(`<ul>${items.join('')}</ul>`);
    items = [];
  };
  for (const b of report.blocks) {
    if (b.kind === 'bullet') items.push(html(b));
    else {
      flush();
      parts.push(html(b));
    }
  }
  flush();
  const mark = String(watermark || '').trim();
  const band = (text) => `<div style="width:100%;font-size:8px;text-align:center;font-family:sans-serif">${text}</div>`;
  return {
    page: `<head><meta charset="utf-8"><title>${escape(report.title)}</title><style>${STYLE}</style></head><body>${mark ? `<div class="filigrane" aria-hidden="true">${escape(mark)}</div>` : ''}<main>${parts.join('\n')}</main></body>`,
    header: band(escape(report.header)),
    footer: band(`${escape(report.footer)} – page <span class="pageNumber"></span> / <span class="totalPages"></span>`),
  };
}

const toBuffer = (db, missionId) => Packer.toBuffer(toDocx(content(db, missionId)));
const printable = (db, missionId, watermark) => toPrint(content(db, missionId), watermark);

module.exports = { toBuffer, printable, frDate, toPrint, content };
