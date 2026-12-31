'use strict';

const { AlignmentType, Document, Footer, Header, HeadingLevel, Packer, PageNumber, Paragraph, TextRun } = require('docx');
const repo = require('./repo');
const { typeDe } = require('./types');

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
  const h2 = (text) => out.push(title(text, HeadingLevel.HEADING_2));
  const h3 = (text) => out.push(title(text, HeadingLevel.HEADING_3));
  const list = (rows, toText, empty) => out.push(...(rows.length ? rows.map((r) => bullet(toText(r))) : [line(empty, { italics: true })]));
  const source = (...names) => {
    const found = names.filter(Boolean).join(' ; ');
    return found ? ` (source : ${found})` : '';
  };

  const sections = {
    questions: () => out.push(...prose(m.questions)),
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
    },
    chrono: () => list(repo.list(db, 'evenement', missionId), (e) => `${frDate(e.date)}${e.heure ? ` à ${e.heure}` : ''} : ${e.description}${source(pieceName(e.piece_id))}`, 'Aucun événement enregistré.'),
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
    discussion: () => out.push(...prose(m.discussion)),
    conclusions: () => out.push(...prose(m.conclusions)),
  };

  for (const text of [cabinet.nom, cabinet.titre, ...String(cabinet.adresse || '').split(/\r?\n/), cabinet.contact].filter(Boolean)) {
    out.push(new Paragraph({ text, alignment: AlignmentType.RIGHT }));
  }
  out.push(
    new Paragraph({ text: type.nom, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    field('Référence', m.reference),
    field('Objet', m.titre),
    field('Commanditaire', contact ? [contact.nom, contact.qualite].filter(Boolean).join(', ') : m.commanditaire),
    field('Date de la mission', frDate(m.date_mission)),
    field('Échéance', frDate(m.echeance)),
  );
  plan.sections.filter((x) => x.actif).forEach((x, i) => {
    out.push(title(`${i + 1}. ${x.titre}`));
    sections[x.cle]();
  });
  out.push(
    new Paragraph({ text: 'Fait à ____________, le ____________', spacing: { before: 600 } }),
    line('Signature :'),
  );

  return new Document({
    title: `${type.nom} – ${m.reference}`,
    styles: { default: { document: { run: { font: 'Calibri', size: 22, language: { value: 'fr-FR' } } } } },
    sections: [{
      headers: cabinet.nom ? { default: new Header({ children: [new Paragraph({ text: `${cabinet.nom} – ${m.reference}`, alignment: AlignmentType.RIGHT })] }) } : {},
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [`${cabinet.mention || 'Confidentiel'} – page `, PageNumber.CURRENT] })] })] }) },
      children: out,
    }],
  });
}

const toBuffer = (db, missionId) => Packer.toBuffer(build(db, missionId));

module.exports = { toBuffer, frDate };
