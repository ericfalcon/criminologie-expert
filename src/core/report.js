'use strict';

const { AlignmentType, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, TextRun } = require('docx');
const repo = require('./repo');

const frDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : iso || '');

const title = (text, heading = HeadingLevel.HEADING_1) => new Paragraph({ text, heading, spacing: { before: 280, after: 140 } });
const line = (text, options = {}) => new Paragraph({ children: [new TextRun({ text, ...options })], spacing: { after: 80 } });
const field = (label, value) => new Paragraph({ children: [new TextRun({ text: `${label} : `, bold: true }), new TextRun(value || 'à compléter')], spacing: { after: 80 } });
const bullet = (text) => new Paragraph({ text, bullet: { level: 0 } });
const prose = (text, empty = 'À compléter.') => (text ? String(text).split(/\r?\n/).map((l) => line(l)) : [line(empty, { italics: true })]);

function build(db, missionId) {
  const m = repo.get(db, 'mission', missionId);
  if (!m) throw new Error('Mission introuvable.');
  const pieces = repo.list(db, 'piece', missionId);
  const entretiens = repo.list(db, 'entretien', missionId);
  const evenements = repo.list(db, 'evenement', missionId);
  const evaluations = repo.list(db, 'evaluation', missionId);

  const pieceName = (id) => {
    const p = pieces.find((x) => x.id === id);
    return p && [p.cote, p.titre].filter(Boolean).join(' – ');
  };
  const entretienName = (id) => {
    const e = entretiens.find((x) => x.id === id);
    return e && `entretien avec ${e.personne}${e.date ? ` du ${frDate(e.date)}` : ''}`;
  };

  const out = [
    new Paragraph({ text: "Rapport d'expertise criminologique", heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    field('Référence', m.reference),
    field('Objet', m.titre),
    field('Commanditaire', m.commanditaire),
    field('Date de la mission', frDate(m.date_mission)),
    field('Échéance', frDate(m.echeance)),

    title('1. Mission et questions posées'),
    ...prose(m.questions),

    title('2. Personne concernée'),
    field('Nom', m.personne_nom),
    field('Date de naissance', frDate(m.personne_naissance)),
    ...prose(m.personne_infos, ''),

    title('3. Contexte'),
    ...prose(m.contexte),

    title('4. Méthodologie'),
    ...prose(m.methodologie),
    title('Pièces consultées', HeadingLevel.HEADING_2),
    ...(pieces.length
      ? pieces.map((p) => bullet([p.cote, p.titre, p.origine, p.date_reception && `reçue le ${frDate(p.date_reception)}`].filter(Boolean).join(' – ')))
      : [line('Aucune pièce enregistrée.', { italics: true })]),
    title('Entretiens réalisés', HeadingLevel.HEADING_2),
    ...(entretiens.length
      ? entretiens.map((e) => bullet([frDate(e.date), e.personne, e.lieu, e.duree_min && `${e.duree_min} min`].filter(Boolean).join(' – ')))
      : [line('Aucun entretien enregistré.', { italics: true })]),

    title('5. Chronologie des faits'),
    ...(evenements.length
      ? evenements.map((e) => bullet(`${frDate(e.date)} : ${e.description}${e.piece_id ? ` (source : ${pieceName(e.piece_id)})` : ''}`))
      : [line('Aucun événement enregistré.', { italics: true })]),

    title('6. Éléments recueillis en entretien'),
  ];

  for (const e of entretiens) {
    out.push(title([e.personne, frDate(e.date)].filter(Boolean).join(' – '), HeadingLevel.HEADING_2), ...prose(e.compte_rendu));
  }
  if (!entretiens.length) out.push(...prose(''));

  out.push(title('7. Analyse du passage à l’acte'));
  const facteurs = repo.list(db, 'facteur', missionId);
  for (const d of repo.list(db, 'dimension')) {
    out.push(title(`Dimension ${d.nom.toLowerCase()}`, HeadingLevel.HEADING_2));
    const group = facteurs.filter((f) => f.dimension_id === d.id);
    if (!group.length) out.push(line('Aucun élément retenu.', { italics: true }));
    for (const f of group) {
      const sources = [pieceName(f.piece_id), entretienName(f.entretien_id)].filter(Boolean).join(' ; ');
      out.push(bullet(`${f.description} (${f.role.toLowerCase()})${f.analyse ? ` : ${f.analyse}` : ''}${sources ? ` (source : ${sources})` : ''}`));
    }
  }
  out.push(title('Articulation des dimensions', HeadingLevel.HEADING_2), ...prose(m.passage_acte));

  out.push(title('8. Évaluation'));
  if (!evaluations.length) out.push(...prose(''));
  for (const ev of evaluations) {
    out.push(title([ev.grille_nom, frDate(ev.date)].filter(Boolean).join(' – '), HeadingLevel.HEADING_2));
    const cotations = repo.list(db, 'cotation', ev.id);
    for (const [nature, heading] of [['Risque', 'Facteurs de risque'], ['Protection', 'Facteurs de protection']]) {
      const group = cotations.filter((c) => c.nature === nature);
      if (!group.length) continue;
      out.push(title(heading, HeadingLevel.HEADING_3));
      for (const c of group) {
        const sources = [pieceName(c.piece_id), entretienName(c.entretien_id)].filter(Boolean).join(' ; ');
        out.push(bullet(`${c.libelle} : ${c.niveau}${c.commentaire ? `. ${c.commentaire}` : ''}${sources ? ` (source : ${sources})` : ''}`));
      }
    }
    out.push(title('Synthèse', HeadingLevel.HEADING_3), ...prose(ev.synthese));
    out.push(title('Plan de suivi', HeadingLevel.HEADING_3), ...prose(ev.plan_suivi));
  }

  out.push(
    title('9. Discussion'), ...prose(m.discussion),
    title('10. Conclusions et réponses aux questions posées'), ...prose(m.conclusions),
    new Paragraph({ text: 'Fait à ____________, le ____________', spacing: { before: 600 } }),
    line('Signature :'),
  );

  return new Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Confidentiel – page ', PageNumber.CURRENT] })] })] }) },
      children: out,
    }],
  });
}

const toBuffer = (db, missionId) => Packer.toBuffer(build(db, missionId));

module.exports = { toBuffer, frDate };
