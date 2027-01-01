'use strict';

const crypto = require('crypto');
const { AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, Table, TableCell, TableRow, WidthType, HeadingLevel, Packer, PageNumber, Paragraph, TextRun, ShadingType } = require('docx');
const repo = require('./repo');
const markup = require('./markup');
const { typeDe } = require('./types');

const frDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : iso || '');

// Le rapport est d'abord une liste de blocs, rendue ensuite en Word ou en PDF.
const title = (text, level = 1) => ({ kind: 'heading', level, text });
const line = (text, options = {}) => ({ kind: 'text', text, italics: !!options.italics });
const field = (label, value) => ({ kind: 'field', label, text: value || 'à compléter' });
const bullet = (text) => ({ kind: 'bullet', text });
const DEFAULT_ATTESTATION = 'Je soussigné(e) {{expert.nom}} atteste avoir personnellement accompli la mission qui m’a été confiée, et déclare l’avoir accomplie en mon honneur et en ma conscience.';

// La formule est modifiable dans les paramètres ; la référence de l'article reste à vérifier par le praticien.
const DEFAULT_CNAPS = 'L’autorisation d’exercice ne confère aucune prérogative de puissance publique à l’entreprise ou aux personnes qui en bénéficient.';

const ROMAINS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];

// Format et dimensions d'une photo PNG ou JPEG ; null pour tout autre fichier.
function photo(data) {
  if (!data || data.length < 24) return null;
  if (data.readUInt32BE(0) === 0x89504e47) return { type: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < data.length;) {
    if (data[i] !== 0xff) return null;
    const marker = data[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { type: 'jpg', height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
    i += 2 + data.readUInt16BE(i + 2);
  }
  return null;
}

const slot = (v) => [v.debut && `de ${v.debut}`, v.fin && `à ${v.fin}`].filter(Boolean).join(' ');

function content(db, missionId) {
  const m = repo.get(db, 'mission', missionId);
  if (!m) throw new Error('Mission introuvable.');
  const pieces = repo.list(db, 'piece', missionId);
  // Ce qui est arrivé par les échanges n'est listé dans le rapport que si l'expert l'a versé au dossier.
  const versees = pieces.filter((p) => p.rangement !== 'echange');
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
    'pieces.liste': versees.map((p) => [p.cote, p.titre].filter(Boolean).join(' – ')).join(' ; '),
  };
  // Les noms de variables des modèles de documents sont aussi acceptés.
  const today = new Date().toLocaleDateString('fr-FR');
  const mandant = contact ? contact.nom : m.commanditaire;
  Object.assign(variables, {
    'expert.nom_prenom': cabinet.nom,
    'expert.adresse': cabinet.adresse,
    'expert.siret': cabinet.siret,
    'expert.ville': cabinet.lieu,
    'sujet.nom_prenom': m.personne_nom,
    'sujet.date_naissance': frDate(m.personne_naissance),
    'dossier.numero_rg': m.numero,
    'dossier.reference_interne': m.reference,
    'dossier.type_procedure': m.type_procedure,
    'mandant.nom_ou_societe': mandant,
    'client.nom_ou_entreprise': mandant,
    liste_pieces_automatique: variables['pieces.liste'],
    date_generation: today,
  });
  const acteurs = repo.list(db, 'acteur', missionId);
  const role = (name) => acteurs.filter((a) => a.role === name);
  const names = (name) => role(name).map((a) => a.nom).join(', ');
  const fileData = db.prepare('SELECT fichier FROM piece WHERE id = ?');
  const fill = (text) => String(text).replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (all, key) => (Object.hasOwn(variables, key) && variables[key]) || all);
  const formatted = (block, source) => {
    const parts = markup.runs(source);
    const plain = parts.map((p) => p.text).join('');
    return { ...block, text: plain, ...(parts.some((p) => p.bold || p.italics || p.color || p.highlight || p.size || p.underline) ? { runs: parts } : {}) };
  };
  // Un texte rédigé : titres, listes, citations, tableaux et mise en valeur.
  const prose = (text, empty = 'À compléter.') => {
    if (!text) return [line(empty, { italics: true })];
    return markup.blocks(fill(text)).map((b) => {
      if (b.type === 'table') return { kind: 'table', head: b.rows[0].map(markup.strip), rows: b.rows.slice(1).map((row) => row.map(markup.strip)) };
      const place = { ...(b.align ? { align: b.align } : {}), ...(b.indent ? { indent: b.indent } : {}) };
      if (b.type === 'h') return { ...title(markup.strip(b.text), b.level + 1), ...place };
      if (b.type === 'ul') return formatted({ ...bullet(''), ...(b.depth ? { depth: b.depth } : {}) }, b.text);
      if (b.type === 'quote') return formatted(line('', { italics: true }), b.text);
      return formatted({ ...line(''), ...place, ...(b.depth ? { indent: b.depth } : {}) }, b.type === 'ol' ? `${b.number}. ${b.text}` : b.text);
    });
  };
  const h2 = (text) => out.push(title(text, 2));
  const h3 = (text) => out.push(title(text, 3));
  const list = (rows, toText, empty) => out.push(...(rows.length ? rows.map((r) => bullet(toText(r))) : [line(empty, { italics: true })]));
  const source = (...names) => {
    const found = names.filter(Boolean).join(' ; ');
    return found ? ` (source : ${found})` : '';
  };

  // Une planche par photo rattachée au journal, dans l'ordre des vacations.
  function plates(vacations) {
    const found = [];
    for (const v of vacations) {
      const piece = pieces.find((p) => p.id === v.piece_id);
      if (!piece) continue;
      const known = found.find((x) => x.piece.id === piece.id);
      if (known) {
        known.vacations.push(v);
        continue;
      }
      const data = fileData.get(piece.id)?.fichier;
      const info = data && photo(data);
      if (info) found.push({ piece, data, info, vacations: [v] });
    }
    return found;
  }

  // Extraits retenus pour le rapport.
  const extraits = repo.list(db, 'extrait', missionId).filter((x) => x.retenu !== 'non');
  const quote = (x) => `${x.auteur ? `${x.auteur} – ` : ''}${x.statut} : ${guillemets(x)}${source(x.piece_id && `${pieceName(x.piece_id)}${x.page ? `, page ${x.page}` : ''}`)}`;

  const guillemets = (x) => (x.commentaire?.startsWith('Reformulation') ? x.texte.trim() : `« ${x.texte.trim()} »`);

  // Un rapprochement n'est repris que si ses deux extraits le sont : un extrait écarté ne revient pas par ce biais.
  const retained = new Map(extraits.map((x) => [x.id, x]));
  const rapprochements = repo.list(db, 'rapprochement', missionId).filter((x) => x.retenu !== 'non' && retained.has(x.extrait_a) && retained.has(x.extrait_b));
  const hypotheses = repo.list(db, 'hypothese', missionId).filter((x) => x.retenu !== 'non');
  const elements = repo.list(db, 'element', missionId);
  const RELATIONS = { Contredit: 'Contradiction', Corrobore: 'Corroboration', Nuance: 'Nuance' };

  const sections = {
    rapprochements: () => {
      for (const r of rapprochements) {
        h2(`${RELATIONS[r.relation] || r.relation} – ${r.objet}`);
        list([retained.get(r.extrait_a), retained.get(r.extrait_b)], quote, '');
        out.push(field('État', r.etat));
        if (r.note) out.push(...prose(r.note));
      }
    },
    hypotheses: () => {
      for (const y of hypotheses) {
        h2(y.enonce);
        out.push(field('Degré de vérification', y.degre));
        for (const [sens, titre] of [['Favorable', 'Éléments favorables'], ['Défavorable', 'Éléments défavorables']]) {
          out.push(line(`${titre} :`));
          list(elements.filter((x) => x.hypothese_id === y.id && x.sens === sens),
            (x) => `${x.texte}${retained.has(x.extrait_id) ? ` — ${quote(retained.get(x.extrait_id))}` : ''}`, 'Aucun élément noté.');
        }
      }
    },
    matrice: () => {
      const events = repo.list(db, 'evenement', missionId);
      for (const e of events) {
        const rows = extraits.filter((x) => x.evenement_id === e.id);
        if (!rows.length) continue;
        h2(`${frDate(e.date)}${e.heure ? ` à ${e.heure}` : ''} – ${e.description}`);
        list(rows, quote, '');
      }
      const others = extraits.filter((x) => !x.evenement_id);
      if (others.length) {
        h2('Extraits non rattachés à un événement');
        list(others, quote, '');
      }
    },
    questions: () => {
      out.push(...prose(m.questions));
      if (m.resume) {
        h2('Résumé des faits');
        out.push(...prose(m.resume));
      }
      if (acteurs.length) {
        h2('Parties et intervenants');
        list(acteurs, (a) => `${a.role} : ${a.nom}`);
      }
    },
    personne: () => {
      out.push(field('Nom', m.personne_nom), field('Date de naissance', frDate(m.personne_naissance)), ...prose(m.personne_infos, ''));
      for (const a of acteurs.filter((x) => x.concernee === 'oui' && x.nom !== m.personne_nom)) {
        h3(`${a.nom} (${a.role})`);
        if (a.naissance) out.push(field('Date de naissance', frDate(a.naissance)));
        out.push(...prose(a.parcours, ''));
      }
    },
    contexte: () => out.push(...prose(m.contexte)),
    methode: () => {
      out.push(...prose(m.methodologie || plan.methodologie));
      if (type.onglets.includes('pieces')) {
        h2('Pièces consultées');
        list(versees, (p) => [p.cote, p.titre, p.origine, p.date_reception && `reçue le ${frDate(p.date_reception)}`].filter(Boolean).join(' – '), 'Aucune pièce enregistrée.');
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
    anamnese: () => {
      if (!m.parcours) return out.push(...prose(m.anamnese));
      h2('Histoire familiale, développementale et sociale');
      out.push(...prose(m.anamnese));
      h2('Parcours scolaire, professionnel et antécédents');
      return out.push(...prose(m.parcours));
    },
    observations: () => out.push(...prose(m.observations)),
    risque: () => out.push(...prose(m.evaluation_risque)),
    mandat: () => {
      out.push(line(`Mandat confié le ${frDate(m.date_mandat) || '____________'} par ${mandant || '____________'}.`));
      h2('Intérêt légitime et proportionnalité de l’enquête');
      out.push(...prose(m.justification));
      if (m.type_procedure) out.push(field('Procédure concernée', m.type_procedure));
    },
    sujets: () => {
      const sujets = role('Sujet surveillé');
      if (!sujets.length) out.push(line('Aucun sujet enregistré.', { italics: true }));
      for (const a of sujets) {
        h2(a.nom);
        out.push(field('Signalement', a.note), field('Adresses connues', a.coordonnees), field('Véhicules', a.vehicules));
      }
    },
    moyens: () => {
      out.push(...prose(m.methodologie || plan.methodologie, ''));
      const dates = [...new Set(repo.list(db, 'vacation', missionId).map((v) => frDate(v.date)))];
      out.push(field('Dates des vacations', dates.join(', ')));
    },
    constatations: () => {
      const vacations = repo.list(db, 'vacation', missionId);
      if (!vacations.length) out.push(line('Aucune vacation enregistrée.', { italics: true }));
      const planches = plates(vacations);
      for (const v of vacations) {
        h2([`Le ${frDate(v.date)}`, slot(v), v.lieu].filter(Boolean).join(' – '));
        if (v.meteo) out.push(field('Météo', v.meteo));
        out.push(...prose(v.constat));
        const n = planches.findIndex((p) => p.piece.id === v.piece_id);
        if (n >= 0) out.push(line(`Voir la planche photo n° ${n + 1}.`));
        else if (v.piece_id) out.push(line(`Voir la pièce ${pieceName(v.piece_id)}.`));
      }
    },
    planches: () => {
      const planches = plates(repo.list(db, 'vacation', missionId));
      if (!planches.length) out.push(line('Aucune photo rattachée aux vacations.', { italics: true }));
      planches.forEach(({ piece, data, info, vacations }, i) => {
        h2(`Planche n° ${i + 1} – ${pieceName(piece.id)}`);
        const when = vacations.map((v) => [frDate(v.date), slot(v), v.lieu].filter(Boolean).join(', ')).join(' ; ');
        out.push({ kind: 'image', data, ...info, alt: `Photographie ${pieceName(piece.id)}, ${when}` });
        out.push(field('Vacation (date, heure et lieu saisis au journal)', when));
        out.push(field('Empreinte SHA-256 du fichier original', crypto.createHash('sha256').update(data).digest('hex')));
      });
    },
    synthese: () => out.push(...prose(m.conclusions)),
    operations: () => {
      h2('Consignation');
      const euros = (v) => (v || v === 0 ? `${Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €` : '');
      out.push(line(`Versée le ${frDate(m.consignation_date) || '____________'} pour un montant de ${euros(m.consignation_montant) || '____________'}.`));
      if (m.consignation_complement) out.push(field('Consignation complémentaire demandée', euros(m.consignation_complement)));
      h2('Pièces communiquées');
      list(versees, (p) => [p.cote, p.titre, p.origine && `communiquée par ${p.origine}`, p.date_reception && `reçue le ${frDate(p.date_reception)}`].filter(Boolean).join(' – '), 'Aucune pièce enregistrée.');
      h2('Réunions d’expertise');
      list(repo.list(db, 'reunion', missionId), (x) => `${[frDate(x.date), x.lieu, x.objet].filter(Boolean).join(' – ')}${x.presents ? `. Présents : ${x.presents}` : ''}`, 'Aucune réunion enregistrée.');
      const scelles = repo.list(db, 'scelle', missionId);
      if (scelles.length) {
        h2('Scellés et prélèvements');
        out.push({ kind: 'table', head: ['Scellé', 'Description', 'État à réception', 'Ouverture', 'Restitution'], rows: scelles.map((x) => [x.numero, x.description || '', x.etat || '', frDate(x.date_ouverture), frDate(x.date_restitution)]) });
      }
    },
    technique: () => out.push(...prose(m.developpement)),
    dires: () => {
      out.push(line(`Une note de synthèse a été adressée aux parties le ${frDate(m.prerapport_date) || '____________'}, avec un délai jusqu’au ${frDate(m.dires_limite) || '____________'} pour formuler leurs observations.`));
      const dires = repo.list(db, 'dire', missionId);
      if (!dires.length) out.push(line('Aucun dire enregistré.', { italics: true }));
      dires.forEach((x, i) => {
        h2([`Dire n° ${i + 1} de ${x.avocat}`, x.date_reception && `reçu le ${frDate(x.date_reception)}`].filter(Boolean).join(', '));
        out.push(field('Résumé de l’observation', x.resume));
        h3('Réponse de l’expert');
        out.push(...prose(x.reponse));
      });
    },
    frais: () => {
      const lines = repo.list(db, 'frais', missionId);
      const ht = lines.reduce((sum, l) => sum + Math.round(l.quantite * l.prix_unitaire * 100), 0);
      const ttc = ht + Math.round(ht * (cabinet.tva_taux || 0) / 100);
      out.push(line(lines.length ? `Montant total des frais et honoraires soumis à la taxe : ${(ttc / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € TTC.` : 'Aucune ligne de frais enregistrée.'));
    },
    sources: () => list(versees, (p) => [p.cote, p.titre, p.origine].filter(Boolean).join(' – '), 'Aucune source enregistrée.'),
    risques: () => {
      out.push(...prose(m.analyse_risques));
      list(repo.list(db, 'constat', missionId), (c) => `${c.categorie} : ${c.description} (priorité ${c.priorite.toLowerCase()})`, '');
    },
    preconisations: () => {
      out.push(...prose(m.recommandations));
      const recos = repo.list(db, 'constat', missionId).filter((c) => c.recommandation);
      if (recos.length) list(recos, (c) => `${c.recommandation} (priorité ${c.priorite.toLowerCase()})`, '');
    },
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

  const bandeau = m.bandeau || type.bandeau;
  if (bandeau) out.push({ kind: 'band', text: bandeau });
  const enquete = m.type === 'Enquête privée';
  const technique = m.type === 'Expertise judiciaire technique';
  for (const text of [cabinet.nom, cabinet.titre, cabinet.diplomes, cabinet.inscription,
    technique && cabinet.cour_appel && `Expert inscrit sur la liste de la cour d’appel de ${cabinet.cour_appel}`,
    technique && cabinet.specialite && `Spécialité : ${cabinet.specialite}`,
    enquete && `Agrément dirigeant CNAPS n° ${cabinet.agrement_cnaps || 'à compléter'}`,
    enquete && `Autorisation d’exercer CNAPS n° ${cabinet.autorisation_cnaps || 'à compléter'}`,
    cabinet.siret && `SIRET ${cabinet.siret}`,
    enquete && `Responsabilité civile professionnelle : ${cabinet.assureur || 'à compléter'}, contrat n° ${cabinet.police_rcp || 'à compléter'}`,
    ...String(cabinet.adresse || '').split(/\r?\n/), cabinet.contact].filter(Boolean)) {
    out.push({ kind: 'letterhead', text });
  }
  if (enquete) out.push(line(cabinet.mention_cnaps || DEFAULT_CNAPS, { italics: true }));
  const person = [m.personne_nom, m.personne_naissance && `né(e) le ${frDate(m.personne_naissance)}`].filter(Boolean).join(', ');
  const optional = (rows) => rows.filter(([, value]) => value).map(([label, value]) => field(label, value));
  out.push({ kind: 'title', text: type.titre || type.nom }, field('Référence', m.reference), field('Objet', m.titre));
  if (enquete) {
    out.push(field('Mandant', mandant), ...optional([['Avocat', names('Avocat du demandeur') || names('Avocat de la défense') || names('Avocat de la partie civile')]]), field('Date du mandat', frDate(m.date_mandat)));
  } else if (technique) {
    out.push(
      field('Juridiction', m.juridiction), field('N° RG', m.numero), ...optional([['N° de minute', m.minute]]),
      field('Magistrat chargé du contrôle', m.magistrat), field('Date de la désignation', frDate(m.date_mission)),
      field('Demandeur', [names('Demandeur'), names('Avocat du demandeur') && `représenté par ${names('Avocat du demandeur')}`].filter(Boolean).join(', ')),
      field('Défendeur', [names('Défendeur'), names('Avocat du défendeur') && `représenté par ${names('Avocat du défendeur')}`].filter(Boolean).join(', ')),
    );
  } else if (m.type === 'Note de conseil') {
    out.push(field('Client ou commanditaire', mandant ? [mandant, contact?.qualite].filter(Boolean).join(', ') : ''), field('Date', today));
  } else {
    out.push(
      ...optional([['Numéro de parquet, d’instruction ou RG', m.numero], ['Juridiction', m.juridiction], ['Magistrat mandant', m.magistrat]]),
      field('Commanditaire', contact ? [contact.nom, contact.qualite].filter(Boolean).join(', ') : m.commanditaire),
      ...(person ? [field(m.personne_statut || 'Personne examinée', person)] : []),
      field('Date de la mission', frDate(m.date_mission)),
      field('Échéance', frDate(m.echeance)),
    );
  }
  // Sans rien à y mettre, les sections d'analyse n'apparaissent pas.
  const filled = { matrice: extraits.length, rapprochements: rapprochements.length, hypotheses: hypotheses.length };
  plan.sections.filter((x) => x.actif && (!(x.cle in filled) || filled[x.cle])).forEach((x, i) => {
    out.push(title(`${(type.romains && ROMAINS[i]) || i + 1}. ${x.titre}`));
    sections[x.cle]();
  });
  if (type.cloture) out.push(line(type.cloture));
  if (m.type === 'Note de conseil') out.push(line(`Document strictement confidentiel destiné à l’usage exclusif de ${mandant || 'son destinataire'}.`));
  const signature = repo.getSignature(db);
  out.push({ kind: 'signature', place: cabinet.lieu, date: today, signer: type.signataire, image: signature });

  // Les textes repris ailleurs qu'en prose (listes, tableaux) ne gardent pas les marques.
  for (const b of out) {
    if (b.runs) continue;
    if (b.text) b.text = markup.strip(b.text);
    if (b.kind === 'table') b.rows = b.rows.map((row) => row.map((c) => markup.strip(c)));
  }

  return {
    title: `${type.titre || type.nom} – ${m.reference}`,
    header: cabinet.nom ? `${cabinet.nom} – ${m.reference}` : '',
    footer: cabinet.mention || 'Confidentiel',
    blocks: out,
  };
}

// ── Word ──
const HEADINGS = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3, 4: HeadingLevel.HEADING_4, 5: HeadingLevel.HEADING_5, 6: HeadingLevel.HEADING_6 };

const textRuns = (b) => (b.runs || [{ text: b.text }]).map((r) => new TextRun({ text: r.text, bold: r.bold, italics: r.italics || b.italics, color: r.color, size: r.size ? parseInt(r.size, 10) * 2 : undefined, underline: r.underline ? {} : undefined, shading: r.highlight ? { fill: r.highlight, type: ShadingType.CLEAR, color: 'auto' } : undefined }));

const frame = () => Object.fromEntries(['top', 'bottom', 'left', 'right'].map((side) => [side, { style: BorderStyle.SINGLE, size: 6, space: 4 }]));

// Dimensions lues dans l'en-tête PNG, réduites à 220 × 110 au plus.
function imageSize(png) {
  const width = png.readUInt32BE(16) || 1;
  const height = png.readUInt32BE(20) || 1;
  const scale = Math.min(1, 220 / width, 110 / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

// Photo ramenée à la largeur utile de la page.
function fit({ width, height }) {
  const scale = Math.min(1, 560 / (width || 1), 420 / (height || 1));
  return { width: Math.round((width || 1) * scale), height: Math.round((height || 1) * scale) };
}

const ALIGNMENTS = { centre: AlignmentType.CENTER, droite: AlignmentType.RIGHT, justifie: AlignmentType.JUSTIFIED };
const placement = (b) => ({ ...(b.align ? { alignment: ALIGNMENTS[b.align] } : {}), ...(b.indent ? { indent: { left: b.indent * 720 } } : {}) });

function paragraphs(b) {
  const spaced = { after: 80 };
  switch (b.kind) {
    case 'letterhead': return [new Paragraph({ text: b.text, alignment: AlignmentType.RIGHT })];
    case 'title': return [new Paragraph({ text: b.text, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER })];
    case 'heading': return [new Paragraph({ text: b.text, heading: HEADINGS[b.level], spacing: { before: 280, after: 140 }, ...placement(b) })];
    case 'text': return [new Paragraph({ children: textRuns(b), spacing: spaced, ...placement(b) })];
    case 'field': return [new Paragraph({ children: [new TextRun({ text: `${b.label} : `, bold: true }), new TextRun(b.text)], spacing: spaced })];
    case 'bullet': return [new Paragraph({ children: textRuns(b), bullet: { level: b.depth || 0 } })];
    case 'band': return [new Paragraph({ alignment: AlignmentType.CENTER, border: frame(), children: [new TextRun({ text: b.text, bold: true })], spacing: { after: 200 } })];
    case 'table': return [new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [b.head, ...b.rows].map((row, i) => new TableRow({ tableHeader: i === 0, children: row.map((t) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: String(t), bold: i === 0 })] })] })) })),
    })];
    case 'box': return [new Paragraph({ text: b.text, border: frame(), spacing: { before: 400, after: 1600 } })];
    case 'image': return [new Paragraph({ children: [new ImageRun({ type: b.type, data: b.data, transformation: fit(b), altText: { name: 'photo', title: 'Photographie', description: b.alt } })] })];
    case 'signature': return [
      new Paragraph({ text: `Fait à ${b.place || '____________'}, le ${b.date || '____________'}`, spacing: { before: 600 } }),
      new Paragraph({ text: `Signature et cachet${b.signer ? ` ${b.signer}` : ''} :` }),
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

// Le texte d'un bloc, avec ses passages en gras ou en italique.
const rich = (b) => (b.runs || [{ text: b.text ?? '' }]).map((r) => {
  let out = escape(r.text);
  const style = [r.color && `color:#${r.color}`, r.size && `font-size:${r.size.toLowerCase()}`, r.underline && 'text-decoration:underline', r.highlight && `background:#${r.highlight};print-color-adjust:exact`].filter(Boolean).join(';');
  if (style) out = `<span style="${style}">${out}</span>`;
  if (r.italics) out = `<em>${out}</em>`;
  return r.bold ? `<strong>${out}</strong>` : out;
}).join('');

const placed = (b) => {
  const css = [b.align && `text-align:${{ centre: 'center', droite: 'right', justifie: 'justify' }[b.align]}`, b.indent && `margin-left:${b.indent * 30}pt`, b.depth && `margin-left:${b.depth * 18}pt`].filter(Boolean).join(';');
  return css ? ` style="${css}"` : '';
};

function html(b) {
  const t = escape(b.text ?? '');
  switch (b.kind) {
    case 'letterhead': return `<p class="right">${t}</p>`;
    case 'title': return `<h1>${t}</h1>`;
    case 'heading': return `<h${Math.min(6, b.level + 1)}${placed(b)}>${t}</h${Math.min(6, b.level + 1)}>`;
    case 'text': return `<p${placed(b)}>${b.italics ? `<em>${rich(b)}</em>` : rich(b)}</p>`;
    case 'field': return `<p><strong>${escape(b.label)} :</strong> ${t}</p>`;
    case 'bullet': return `<li${placed(b)}>${rich(b)}</li>`;
    case 'band': return `<p class="band">${t}</p>`;
    case 'table': return `<table><thead><tr>${b.head.map((c) => `<th scope="col">${escape(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${escape(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    case 'box': return `<div class="box">${t}</div>`;
    case 'image': return `<img class="photo" alt="${escape(b.alt)}" src="data:image/${b.type === 'jpg' ? 'jpeg' : 'png'};base64,${b.data.toString('base64')}">`;
    case 'signature': return `<p class="sign">Fait à ${escape(b.place || '____________')}, le ${escape(b.date || '____________')}</p><p>Signature et cachet${b.signer ? ` ${escape(b.signer)}` : ''} :</p>${b.image ? `<img class="signature" alt="Signature de l’expert" src="data:image/png;base64,${b.image.toString('base64')}">` : ''}`;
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
.photo { max-width: 100%; max-height: 420px; break-inside: avoid; }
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

const docxBuffer = (report) => Packer.toBuffer(toDocx(report));

module.exports = { toBuffer, printable, frDate, toPrint, content, docxBuffer };
