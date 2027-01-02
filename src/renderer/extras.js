'use strict';

// Paragraphes types, recherche, relations, frise, comparaison et modèles de rapport.
/* global h, call, button, guard, toast, layout, collection, form, leave, edited, frDate, showMission, TABS, TYPES */

// ── Paragraphes types ──────────────────────────────────
function snippetPicker([name, label]) {
  const select = h('select', { 'data-outil': true }, h('option', { value: '' }, 'Choisir…'));
  const box = h('label', { class: 'snippet', hidden: true }, `Insérer un paragraphe type dans « ${label} »`, select);
  call('data:list', 'paragraphe').then((rows) => {
    if (!rows.length) return;
    box.hidden = false;
    select.append(...rows.map((r) => h('option', { value: r.id }, r.titre)));
    select.addEventListener('change', () => {
      const area = select.form.elements[name];
      const text = rows.find((r) => String(r.id) === select.value)?.contenu;
      if (!text) return;
      area.value = area.value ? `${area.value}\n${text}` : text;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      select.value = '';
      toast('Paragraphe inséré à la fin du champ.');
    });
  }).catch((err) => toast(err.message, true));
  return box;
}

// ── Fiche d'une personne ───────────────────────────────
// Ce que le dossier sait d'elle : ses renseignements, ses propos relevés, ses liens.
async function personSheet(missionId, person) {
  const [quotes, noeuds, liens] = await Promise.all(['extrait', 'noeud', 'lien'].map((t) => call('data:list', t, missionId)));
  const rows = [['Rôle', person.role], ['Personne concernée par la mission', person.concernee === 'oui' ? 'oui' : null],
    ['Date de naissance', frDate(person.naissance)], ['Lieu de naissance', person.lieu_naissance], ['Profession ou fonction', person.profession],
    ['Coordonnées ou adresses connues', person.coordonnees], ['Renseignements', person.note], ['Véhicules', person.vehicules]];
  const story = h('div');
  // Markup échappe tout le texte : seules ses propres balises existent.
  story.innerHTML = Markup.toHtml(person.parcours);
  const said = quotes.filter((q) => (q.auteur || '').startsWith(person.nom));
  const names = new Map(noeuds.map((n) => [n.id, n.nom]));
  const links = liens.filter((l) => [names.get(l.source_id), names.get(l.cible_id)].includes(person.nom));
  return h('div', { class: 'card' },
    h('dl', {}, rows.filter(([, v]) => v).map(([k, v]) => [h('dt', {}, k), h('dd', { class: 'texte' }, v)])),
    person.parcours ? [h('h3', {}, 'Parcours de vie et éléments d’analyse'), story] : null,
    h('h3', {}, 'Propos relevés'),
    said.length ? h('ul', {}, said.map((q) => h('li', {}, `${quoted(q)} (${q.statut})`))) : h('p', { class: 'muted' }, 'Aucun extrait à son nom.'),
    h('h3', {}, 'Liens'),
    links.length ? h('ul', {}, links.map((l) => h('li', {}, `${names.get(l.source_id)} – ${l.libelle} – ${names.get(l.cible_id)}`))) : h('p', { class: 'muted' }, 'Aucun lien enregistré.'));
}

// ── Entretiens ─────────────────────────────────────────
// Le compte rendu reste un seul texte : chaque rubrique y commence par « ## titre ».
function splitSections(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const title = line.match(/^## (.*)$/);
    if (title) out.push({ title: title[1], lines: [] });
    else {
      if (!out.length) out.push({ title: '', lines: [] });
      out[out.length - 1].lines.push(line);
    }
  }
  return out.map((s) => ({ title: s.title, text: s.lines.join('\n').trim() }));
}

function templateSections(trame) {
  const out = [];
  for (const line of String(trame.contenu || '').split('\n').map((l) => l.trim()).filter(Boolean)) {
    const hint = line.match(/^- (.*)$/);
    if (hint && out.length) out[out.length - 1].hints.push(hint[1]);
    else out.push({ title: line.replace(/^#+ /, ''), hints: [] });
  }
  return out;
}

function interviews(parent) {
  let list;
  const fields = async (row) => {
    const trames = await call('data:list', 'trame');
    const hints = new Map(trames.flatMap(templateSections).map((s) => [s.title, s.hints.join(' ; ')]));
    const sections = splitSections(row.compte_rendu);
    const structured = sections.some((s) => s.title);
    const usable = (type) => trames.filter((t) => !type || !t.type_entretien || t.type_entretien === type);
    const options = (type) => [['', 'Aucune'], ...usable(type).map((t) => [String(t.id), t.nom])];
    // Choisir une trame ajoute ses rubriques, sans rien perdre de ce qui est saisi.
    const apply = async (value, el) => {
      const trame = trames.find((t) => String(t.id) === value);
      if (!trame) return;
      const data = Object.fromEntries(new FormData(el));
      const kept = compose(data).trim();
      const present = new Set(splitSections(kept).map((s) => s.title));
      const added = templateSections(trame).filter((s) => !present.has(s.title)).map((s) => `## ${s.title}\n`);
      edited.delete(el.closest('form') || el);
      await list.ouvrir({ ...row, ...data, type_entretien: data.type_entretien || trame.type_entretien, compte_rendu: [kept, ...added].filter(Boolean).join('\n') });
    };
    const filter = (type, el) => {
      el.elements.trame.replaceChildren(...options(type).map(([v, text]) => h('option', { value: v }, text)));
    };
    const titles = [];
    const own = structured ? sections.map((s, i) => {
      titles[i] = s.title;
      const name = `rubrique${i}`;
      row[name] = s.text;
      const hint = hints.get(s.title);
      return [name, s.title ? `${s.title}${hint ? ` (repères : ${hint})` : ''}` : 'Notes libres', 'large'];
    }) : [['compte_rendu', 'Compte rendu', 'large']];
    // Les titres saisis dans une rubrique deviennent des sous-titres : ils ne la coupent pas.
    const compose = (data) => (structured
      ? titles.map((title, i) => {
        const text = String(data[`rubrique${i}`] || '').replace(/^## /gm, '### ');
        return title ? `## ${title}\n${text}` : text;
      }).filter(Boolean).join('\n')
      : String(data.compte_rendu || ''));
    row.composer = compose;
    return [['date', 'Date', 'date'], ['personne', 'Personne rencontrée', 'text', 'required'], ['lieu', 'Lieu'], ['duree_min', 'Durée (minutes)', 'number'],
      ['type_entretien', 'Type d’entretien', 'select', [['', 'Non précisé'], ...window.Missions.TYPES_ENTRETIEN.map((t) => [t, t])], filter],
      ['trame', 'Ajouter les rubriques d’une trame', 'select', options(row.type_entretien), apply],
      ...own];
  };
  let compose = null;
  list = collection({
    table: 'entretien', parent, title: 'Entretiens', empty: 'Aucun entretien enregistré.',
    fields: async (row) => {
      const out = await fields(row);
      compose = row.composer;
      return out;
    },
    save: (data) => call('data:save', 'entretien', { ...data, compte_rendu: compose(data) }),
    line: (r) => [h('strong', {}, r.personne), h('div', { class: 'muted' }, [r.type_entretien, frDate(r.date), r.lieu, r.duree_min && `${r.duree_min} min`].filter(Boolean).join(' · '))],
  });
  return list;
}

// ── Dessin ─────────────────────────────────────────────
function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

const short = (s, n = 26) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ── Frise chronologique ────────────────────────────────
const DAY = 86400000;
const instant = (e) => Date.parse(`${e.date}T${e.heure || '00:00'}:00Z`);

function gapText(before, after) {
  const days = Math.round((Date.parse(after.date) - Date.parse(before.date)) / DAY);
  if (days === 0) {
    if (!before.heure || !after.heure) return 'Le même jour';
    const min = Math.round((instant(after) - instant(before)) / 60000);
    return min ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} plus tard` : 'À la même heure';
  }
  return days === 1 ? 'Le lendemain' : `${days} jours plus tard`;
}

// Dates cliquables, rangées par année ; le résumé de l'événement choisi s'affiche dessous.
function timeline(events) {
  if (events.length < 2) return [];
  const detail = h('div', { class: 'card resume', role: 'status' }, h('p', { class: 'muted' }, 'Choisissez une date pour lire l’événement.'));
  const buttons = events.map((e, i) => {
    const day = e.date.slice(5).split('-').reverse().join('/');
    const b = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': `Événement ${i + 1} : ${[frDate(e.date), e.heure].filter(Boolean).join(' à ')}` },
      h('span', { class: 'numero' }, String(i + 1)), ` ${[day, e.heure].filter(Boolean).join(' · ')}`);
    b.addEventListener('click', () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === b));
      detail.replaceChildren(
        h('h3', {}, [frDate(e.date), e.heure].filter(Boolean).join(' à ')),
        h('p', {}, [e.lieu, e.description].filter(Boolean).join(' : ')),
        h('p', { class: 'muted' }, i ? `Après l’événement précédent : ${gapText(events[i - 1], e).toLowerCase()}.` : 'Premier événement de la chronologie.'));
    });
    return b;
  });
  const years = [...new Set(events.map((e) => e.date.slice(0, 4)))];
  return [
    h('h2', {}, 'Frise'),
    h('ol', { class: 'frise' }, years.map((year) => h('li', {},
      h('span', { class: 'annee' }, year),
      h('div', { class: 'row' }, buttons.filter((b, i) => events[i].date.startsWith(year)))))),
    detail,
  ];
}

// ── Schéma de relations ────────────────────────────────
const CATEGORIES_NOEUD = ['Personne', 'Lieu', 'Fait', 'Objet', 'Organisation'];

function drawing(noeuds, liens) {
  const w = 960;
  const height = Math.max(420, noeuds.length * 28);
  // Disposition en cercle : stable d'une ouverture à l'autre.
  const at = new Map(noeuds.map((n, i) => {
    const angle = (i / noeuds.length) * 2 * Math.PI - Math.PI / 2;
    return [n.id, { x: w / 2 + Math.cos(angle) * 340, y: height / 2 + Math.sin(angle) * (height / 2 - 60) }];
  }));
  return svg('svg', { class: 'graph', viewBox: `0 0 ${w} ${height}`, role: 'img', 'aria-label': `Schéma de ${noeuds.length} éléments et ${liens.length} liens, détaillés dans les listes ci-dessous.` },
    liens.map((l) => {
      const a = at.get(l.source_id);
      const b = at.get(l.cible_id);
      return [svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }),
        svg('text', { class: 'edge', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 4 }, short(l.libelle, 32))];
    }),
    noeuds.map((n) => {
      const { x, y } = at.get(n.id);
      // La catégorie est écrite : la forme n'est pas le seul repère.
      const shape = n.categorie === 'Personne' ? svg('circle', { cx: x, cy: y, r: 14 }) : svg('rect', { x: x - 13, y: y - 13, width: 26, height: 26, rx: 3 });
      return [shape, svg('text', { x, y: y + 32 }, short(n.nom)), svg('text', { class: 'edge', x, y: y + 46 }, n.categorie)];
    }));
}

function relationsView(missionId) {
  const graph = h('div');
  const links = h('div');
  const parent = ['mission_id', missionId];
  let names = new Map();
  let known = [];
  async function redraw() {
    const [noeuds, liens, acteurs] = await Promise.all(['noeud', 'lien', 'acteur'].map((t) => call('data:list', t, missionId)));
    names = new Map(noeuds.map((n) => [n.id, n.nom]));
    known = [...new Set([...noeuds.map((n) => n.nom), ...acteurs.map((a) => a.nom)])];
    graph.replaceChildren(...(noeuds.length ? [drawing(noeuds, liens)] : []));
    return liens;
  }
  // Un nom saisi qui n'existe pas encore devient un élément du schéma.
  async function element(nom) {
    const wanted = nom.trim();
    const same = (n) => n.nom.localeCompare(wanted, 'fr', { sensitivity: 'accent' }) === 0;
    const found = (await call('data:list', 'noeud', missionId)).find(same);
    return found ? found.id : (await call('data:save', 'noeud', { mission_id: missionId, nom: wanted, categorie: 'Personne' })).id;
  }
  const linkList = () => collection({
    table: 'lien', parent, title: 'Relations', add: 'Ajouter une relation', empty: 'Aucune relation. Indiquez qui, quel lien, avec qui.',
    changed: redraw,
    fields: async (row) => {
      const [liens, pieces] = await Promise.all([redraw(), call('data:list', 'piece', missionId)]);
      row.de = names.get(row.source_id);
      row.vers = names.get(row.cible_id);
      return [['de', 'Qui (choisissez ou saisissez un nom)', 'suggest', () => known],
        ['libelle', 'Quel lien', 'suggest', () => [...new Set([...liens.map((l) => l.libelle), ...LIENS_COURANTS])]],
        ['vers', 'Avec qui ou quoi', 'suggest', () => known],
        ['piece_id', 'Pièce source', 'select', [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]]];
    },
    save: async ({ de, vers, ...link }) => {
      if (![de, link.libelle, vers].every((v) => v.trim())) throw new Error('Remplissez « Qui », « Quel lien » et « Avec qui ou quoi ».');
      await call('data:save', 'lien', { ...link, source_id: await element(de), cible_id: await element(vers) });
      nodes.replaceChildren(nodeList());
    },
    line: (l) => h('span', {}, h('strong', {}, names.get(l.source_id)), ` – ${l.libelle} – `, h('strong', {}, names.get(l.cible_id))),
  });
  const nodes = h('div');
  const nodeList = () => collection({
    table: 'noeud', parent, title: 'Personnes, lieux et faits du schéma', empty: 'Aucun élément.',
    // Supprimer un élément supprime ses liens : la liste des liens est reconstruite.
    changed: async () => {
      await redraw();
      if (!links.querySelector('form')) links.replaceChildren(linkList()); // ne pas écraser une saisie en cours
    },
    fields: [['nom', 'Nom', 'text', 'required'], ['categorie', 'Catégorie', 'select', CATEGORIES_NOEUD], ['note', 'Notes', 'textarea']],
    line: (n) => h('span', {}, h('strong', {}, n.nom), h('span', { class: 'muted' }, ` · ${n.categorie}`)),
  });
  nodes.append(nodeList());
  return h('div', { class: 'relations' }, links, graph,
    h('details', {}, h('summary', {}, 'Modifier les personnes, lieux et faits du schéma'), nodes));
}

// ── Comparaison de deux évaluations ────────────────────
function comparison(rows) {
  const label = (e) => `${e.grille_nom} – ${frDate(e.date) || 'sans date'}`;
  const pick = (value) => {
    const s = h('select', {}, rows.map((r) => h('option', { value: r.id }, label(r))));
    s.value = value;
    return s;
  };
  const first = pick(rows[rows.length - 2].id);
  const second = pick(rows[rows.length - 1].id);
  const result = h('div', { 'aria-live': 'polite' });
  return h('div', { class: 'card' },
    h('h2', {}, 'Comparer deux évaluations'),
    h('label', {}, 'Première évaluation', first),
    h('label', {}, 'Seconde évaluation', second),
    button('Comparer', async () => {
      const diff = await call('data:compare', Number(first.value), Number(second.value));
      result.replaceChildren(h('table', {},
        h('caption', {}, `${diff.filter((d) => d.evolution !== 'Inchangé').length} différence(s) sur ${diff.length} items`),
        h('thead', {}, h('tr', {}, ['Item', 'Nature', 'Première', 'Seconde', 'Évolution'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, diff.map((d) => h('tr', {}, h('th', { scope: 'row' }, d.libelle), [d.nature, d.avant ?? '—', d.apres ?? '—', d.evolution].map((t) => h('td', {}, t)))))));
    }),
    result);
}

// ── Recherche ──────────────────────────────────────────
let lastQuery = '';

function showSearch() {
  const field = h('input', { type: 'search', name: 'q' });
  field.value = lastQuery;
  const results = h('div');
  const summary = h('p', { role: 'status' });
  const run = async () => {
    lastQuery = field.value;
    const [found, pending] = await Promise.all([call('data:search', lastQuery), call('text:pending')]);
    summary.textContent = lastQuery.trim().length < 2 ? 'Saisissez au moins deux caractères.' : `${found.length} résultat(s)${pending ? `. ${pending} pièce(s) en cours de lecture : relancez la recherche dans un moment.` : ''}`;
    results.replaceChildren(...found.map((r, i) => h('div', { class: 'card row' },
      h('div', { class: 'grow', id: `resultat-${i}` },
        h('strong', {}, `${r.reference} · ${r.libelle}`),
        h('div', {}, r.extrait),
        h('div', { class: 'muted' }, r.titre)),
      h('button', { type: 'button', 'aria-describedby': `resultat-${i}`, onclick: guard(() => (r.piece_id ? showPieceText(r.mission_id, r.piece_id, r.page) : showMission(r.mission_id, r.onglet))) }, 'Ouvrir'))));
  };
  const el = h('form', { class: 'card', role: 'search' }, h('label', {}, 'Rechercher dans tous les dossiers', field), h('button', { type: 'submit', class: 'primary' }, 'Rechercher'));
  el.addEventListener('submit', guard(run));
  layout('recherche', h('h1', {}, 'Recherche'), el,
    h('p', { class: 'muted' }, 'La recherche porte sur vos saisies et sur le texte lu dans les fichiers joints. Un mot peut être saisi en partie, par son début.'),
    summary, results);
  field.focus();
  if (lastQuery) run().catch((err) => toast(err.message, true));
}

// ── Modèles de rapport ─────────────────────────────────
async function showReportModels(typeName = TYPES[0].nom) {
  const [plan, cabinet, refs] = await Promise.all([call('plan:get', typeName), call('data:get', 'cabinet', 1), call('chorus:lists')]);
  const choice = h('select', {}, TYPES.map((t) => h('option', { value: t.nom }, t.nom)));
  choice.value = typeName;
  choice.addEventListener('change', guard(async () => {
    if (leave()) await showReportModels(choice.value);
    else choice.value = typeName;
  }));

  const list = h('ol');
  const methode = h('textarea', {});
  methode.value = plan.methodologie;
  const editor = h('form', { class: 'card', oninput: () => { edited.add(editor); } });
  const draw = () => list.replaceChildren(...plan.sections.map((s, i) => {
    const active = h('input', { type: 'checkbox' });
    active.checked = s.actif;
    active.addEventListener('change', () => { s.actif = active.checked; });
    const titre = h('input', { type: 'text' });
    titre.value = s.titre;
    titre.addEventListener('input', () => { s.titre = titre.value; });
    const move = (delta, text) => h('button', {
      type: 'button', disabled: !plan.sections[i + delta], 'data-move': `${s.cle}${delta}`, 'aria-label': `${text} la section ${s.titre}`,
      onclick: () => {
        plan.sections.splice(i, 1);
        plan.sections.splice(i + delta, 0, s);
        edited.add(editor);
        draw();
        const again = list.querySelector(`[data-move="${s.cle}${delta}"]`);
        (again && !again.disabled ? again : list.querySelector(`[data-move="${s.cle}${-delta}"]`)).focus();
      },
    }, text);
    return h('li', { class: 'row' },
      h('label', { class: 'check' }, active, ' Inclure'),
      h('label', { class: 'grow' }, `Intitulé de la section ${i + 1}`, titre),
      move(-1, 'Monter'), move(1, 'Descendre'));
  }));
  draw();
  editor.append(list, h('label', {}, 'Méthodologie par défaut (reprise si la mission n’en précise pas)', methode),
    h('div', { class: 'row' },
      h('button', { type: 'submit', class: 'primary' }, 'Enregistrer le plan'),
      button('Revenir au plan d’origine', async () => {
        if (!window.confirm('Abandonner votre plan personnalisé ?')) return;
        await call('plan:reset', typeName);
        edited.delete(editor);
        await showReportModels(typeName);
      })));
  editor.addEventListener('submit', guard(async () => {
    await call('plan:save', typeName, plan.sections, methode.value);
    edited.delete(editor);
    toast('Plan enregistré.');
  }));

  layout('rapports',
    h('h1', {}, 'Modèles de rapport'),
    h('h2', {}, 'Identité de l’expert'),
    form([['nom', 'Nom du cabinet ou de l’expert'], ['titre', 'Titre'], ['diplomes', 'Diplômes'], ['inscription', 'Inscription sur une liste d’experts (si applicable)'], ['adresse', 'Adresse', 'textarea'], ['contact', 'Courriel et téléphone'], ['siret', 'SIRET'], ['lieu', 'Lieu de signature'], ['mention', 'Mention en pied de page (« Confidentiel » par défaut)'], ['attestation', 'Texte d’attestation (un texte par défaut est utilisé si vide)', 'textarea'],
      ['iban', 'IBAN'], ['bic', 'BIC'], ['tva_mention', 'Mention de TVA (ex. TVA non applicable, art. 293 B du CGI)'], ['tva_taux', 'Taux de TVA en % (vide si non assujetti)', 'number'], ['taux_km', 'Indemnité kilométrique en euros selon votre véhicule', 'number'],
      ['cour_appel', 'Cour d’appel (expert inscrit)'], ['specialite', 'Spécialité'],
      ['agrement_cnaps', 'Agrément dirigeant CNAPS (enquêteur privé)'], ['autorisation_cnaps', 'Autorisation d’exercer CNAPS'], ['assureur', 'Assureur responsabilité civile professionnelle'], ['police_rcp', 'Numéro du contrat d’assurance'], ['mention_cnaps', 'Mention légale du rapport d’enquête (formule d’usage si vide ; ajoutez l’article après vérification)', 'textarea'],
      ['tva_type', 'Type de TVA sur Chorus Pro (si assujetti)', 'select', [['', 'Choisir…'], 'TVA sur les débits', 'TVA sur les encaissements']],
      ['categorie_chorus', 'Catégorie de prestataire Chorus Pro', 'select', [['', 'Choisir…'], ...refs.categories]]],
      cabinet, (data) => call('data:save', 'cabinet', { ...data, id: 1 })),
    h('div', { class: 'card row' },
      h('span', { class: 'grow' }, cabinet.a_signature ? 'Signature numérisée enregistrée.' : 'Aucune signature numérisée. L’image est chiffrée avec vos dossiers.'),
      button('Choisir l’image de signature (PNG)', async () => { if (leave() && await call('signature:choose')) await showReportModels(typeName); }),
      cabinet.a_signature ? button('Retirer la signature', async () => { if (!leave()) return; await call('signature:remove'); await showReportModels(typeName); }) : null),
    h('h2', {}, 'Plan par type de mission'),
    h('label', { class: 'filter' }, 'Type de mission', choice),
    editor,
    collection({
      table: 'paragraphe', title: 'Paragraphes types', empty: 'Aucun paragraphe. Ils seront proposés sous les grands champs de texte.',
      fields: [['titre', 'Titre', 'text', 'required'], ['contenu', 'Texte', 'large', 'required']],
      line: (r) => [h('strong', {}, r.titre), h('div', { class: 'muted' }, r.contenu.slice(0, 120))],
    }));
}

const LIENS_COURANTS = ['est le parent de', 'est l’enfant de', 'est le frère ou la sœur de', 'est le conjoint de', 'est l’employeur de', 'est employé par', 'habite chez', 'connaît', 'est en conflit avec', 'a agressé', 'est témoin de'];

// Une page de texte lu : correction, extrait et surlignage, avec une barre qui suit le défilement.
function textPage(missionId, pieceId, p, notes, subjects, image) {
  const full = p.texte || '';
  // Les mots que la reconnaissance n'a pas lus avec assurance.
  const doubtful = p.douteux ? JSON.parse(p.douteux) : [];
  const doubt = doubtful.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${doubtful.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
  // Le texte d'une pièce reste tel quel : les morceaux sont posés sans passer par `h`.
  const checked = (part) => {
    if (!doubt) return [part];
    return part.split(doubt).map((piece, i) => {
      if (!(i % 2)) return piece;
      const span = h('span', { class: 'douteux', title: 'Mot à vérifier' });
      span.textContent = piece;
      return span;
    });
  };
  const text = h('p', { class: 'texte' });
  const highlights = h('div');
  const slot = h('div');
  const body = h('div', { class: 'feuille-texte' }, text);
  let marks = notes.filter((n) => n.genre === 'Surlignage' && n.page === p.page && n.texte && !n.ancienne);

  // Les passages surlignés : à leur place d'origine, ou là où on les retrouve après une correction.
  const paint = () => {
    const found = marks.map((n) => ({ n, at: full.startsWith(n.texte, n.position ?? -1) && n.position !== null ? n.position : full.indexOf(n.texte) }))
      .filter((m) => m.at >= 0).sort((a, b) => a.at - b.at);
    const parts = [];
    let done = 0;
    for (const { n, at } of found) {
      const end = at + n.texte.length;
      if (end <= done) continue;
      // Le texte d'une pièce reste tel quel : il n'est pas passé par `h`.
      const mark = h('mark', { class: n.couleur || 'jaune', title: subjects[n.couleur || 'jaune'] });
      mark.replaceChildren(...checked(full.slice(Math.max(done, at), end)));
      parts.push(...checked(full.slice(done, Math.max(done, at))), mark);
      done = end;
    }
    parts.push(...checked(full.slice(done)));
    text.replaceChildren(...(full ? parts : ['Aucun texte sur cette page.']));
    highlights.replaceChildren(marks.length ? h('details', {}, h('summary', {}, `Passages surlignés de la page (${marks.length})`),
      marks.map((n) => h('div', { class: 'row' },
        h('span', { class: 'grow' }, h('span', { class: `pastille ${n.couleur || 'jaune'}` }, subjects[n.couleur || 'jaune']), ` « ${n.texte} »`),
        button('Retirer le surlignage', async () => {
          await call('note:remove', n.id);
          await refresh();
        })))) : '');
  };
  const refresh = async () => {
    marks = (await call('note:list', pieceId)).filter((n) => n.genre === 'Surlignage' && n.page === p.page && n.texte && !n.ancienne);
    paint();
  };

  // Le passage sélectionné dans cette page, et son début compté dans le texte.
  const selection = () => {
    const chosen = window.getSelection();
    if (!chosen.rangeCount || !text.contains(chosen.anchorNode) || !text.contains(chosen.focusNode)) return { texte: '', position: 0 };
    const range = chosen.getRangeAt(0);
    const before = document.createRange();
    before.selectNodeContents(text);
    before.setEnd(range.startContainer, range.startOffset);
    const raw = range.toString();
    return { texte: raw.trim(), position: before.toString().length + raw.length - raw.trimStart().length };
  };

  const close = () => {
    slot.replaceChildren();
    body.replaceChildren(text);
    tools(false);
  };
  const cancel = async () => { if (leave()) close(); };

  const correct = async () => {
    if (!leave()) return;
    close();
    const area = h('textarea', { name: 'texte', class: 'correction', rows: Math.min(30, full.split('\n').length + 2) });
    area.value = full;
    const editor = h('form', { id: `correction-${p.page}`, oninput: () => edited.add(editor) }, h('label', {}, `Texte de la page ${p.page}`, area));
    editor.addEventListener('submit', guard(async () => {
      await call('text:correct', pieceId, p.page, area.value);
      edited.delete(editor);
      await showPieceText(missionId, pieceId, p.page);
      toast('Texte corrigé. La recherche en tient compte.');
    }));
    body.replaceChildren(editor);
    // D'un mot à vérifier au suivant, le mot sélectionné dans le texte à corriger.
    const next = doubt && button('Mot douteux suivant', async () => {
      doubt.lastIndex = area.selectionEnd;
      const found = doubt.exec(area.value) || (doubt.lastIndex = 0, doubt.exec(area.value));
      if (!found) return toast('Plus de mot douteux.');
      const value = area.value;
      // Le champ défile jusqu'au mot : on mesure la hauteur du texte qui le précède.
      area.value = value.slice(0, found.index);
      area.scrollTop = area.scrollHeight;
      const top = area.scrollTop + area.clientHeight / 2;
      area.value = value;
      area.focus();
      area.setSelectionRange(found.index, found.index + found[0].length);
      area.scrollTop = top;
    });
    tools([h('button', { type: 'submit', class: 'primary', form: editor.id }, 'Enregistrer la correction'), next]);
    area.focus();
  };

  const quote = async () => {
    const { texte } = selection();
    if (!leave()) return;
    close();
    const { fields } = await extractFields(missionId);
    const editor = form(fields, { piece_id: pieceId, page: p.page, texte }, async (data) => {
      await call('data:save', 'extrait', { ...data, mission_id: missionId });
      close();
    }, [button('Annuler', cancel)]);
    slot.replaceChildren(editor);
    tools(true);
    editor.querySelector(texte ? '[name=auteur]' : '[name=texte]').focus();
  };

  let color = localStorage.getItem('surligneur') || 'jaune';
  if (!subjects[color]) color = 'jaune';
  const pick = h('select', { 'data-outil': 'oui' }, Object.entries(subjects).map(([key, label]) => h('option', { value: key }, label)));
  pick.value = color;
  pick.addEventListener('change', () => localStorage.setItem('surligneur', pick.value));
  const highlight = async () => {
    const { texte, position } = selection();
    if (!texte) {
      toast('Sélectionnez d’abord un passage de cette page à la souris.', true);
      return;
    }
    await call('note:add', pieceId, { page: p.page, genre: 'Surlignage', texte, position, couleur: pick.value });
    window.getSelection().removeAllRanges();
    await refresh();
  };

  const bar = h('div', { class: 'barre-page', role: 'group', 'aria-label': `Actions sur la page ${p.page}` });
  // `open` : faux en lecture ; sinon un formulaire est ouvert, avec au besoin son bouton d'enregistrement.
  function tools(open) {
    const actions = [
      button(`Corriger le texte, page ${p.page}`, correct),
      button(`Relever un extrait, page ${p.page}`, quote, open ? '' : 'primary'),
      ...(Array.isArray(open) ? open : []),
      open ? button('Annuler', cancel) : null,
      !open && full ? button('Surligner la sélection', highlight) : null,
      !open && full ? h('label', {}, 'Surligneur', pick) : null,
    ];
    // Un clic sur un bouton ne doit pas effacer la sélection.
    for (const b of actions) if (b?.tagName === 'BUTTON') b.addEventListener('mousedown', (e) => e.preventDefault());
    bar.replaceChildren(h('strong', {}, `Agir sur la page ${p.page}`), ...actions.filter(Boolean));
  }
  tools(false);
  paint();
  // Au-delà d'un mot sur sept, le soulignement couvrirait la page : il reste à demander.
  const show = h('input', { type: 'checkbox', checked: doubtful.length * 7 <= full.split(/\s+/).length, 'data-outil': 'oui' });
  body.classList.toggle('sans-reperes', !show.checked);
  show.addEventListener('change', () => body.classList.toggle('sans-reperes', !show.checked));
  return h('section', { class: 'card', id: `page-${p.page}`, tabindex: '-1' },
    h('h2', {}, `Page ${p.page}${p.corrige ? ' (texte corrigé par vous)' : p.ocr ? ' (texte reconnu)' : ''}`),
    bar, slot,
    h('div', { class: image ? 'face-a-face' : '' }, image,
      h('div', { class: 'texte-lu' },
        doubtful.length ? h('label', { class: 'check' }, show, ` Souligner les mots à vérifier (${doubtful.length})`) : null,
        body, highlights)));
}

async function showPieceText(missionId, pieceId, target, start = null) {
  const [{ piece, pages: shown, from, total }, notes, subjects] = await Promise.all([call('text:get', pieceId, target ?? null, start), call('note:list', pieceId), call('note:colors')]);
  const name = [piece.cote, piece.titre].filter(Boolean).join(' – ');
  const pictured = /\.(pdf|jpe?g|png|webp)$/i.test(piece.fichier_nom || '');
  const pager = () => total > shown.length && h('p', { class: 'row' },
    h('span', {}, `Pages ${shown[0]?.page} à ${shown[shown.length - 1]?.page} sur ${total}`),
    from > 0 && button('Pages précédentes', () => leave() && showPieceText(missionId, pieceId, null, Math.max(0, from - 500))),
    from + shown.length < total && button('Pages suivantes', () => leave() && showPieceText(missionId, pieceId, null, from + shown.length)));
  ecranDossier(missionId, 'Lecture des pièces', h('div', { class: 'titre-lecture' }, button('Retour aux pièces', () => showMission(missionId, 'pieces'), 'retour'), h('h1', {}, name),
    /\.(pdf|jpe?g|png|webp)$/i.test(piece.fichier_nom || '') && button(/\.pdf$/i.test(piece.fichier_nom) ? 'Lire et annoter' : 'Voir l’image', async () => { if (leave()) await showViewer(missionId, piece); })),
    h('p', { class: 'muted', 'data-texte': piece.id }, textState(piece)),
    h('p', { class: 'muted' }, 'La reconnaissance automatique peut se tromper : vérifiez toute citation sur la pièce originale. L’écriture manuscrite est mal reconnue.'),
    pager(),
    shown.length ? h('div', { class: 'lecture-texte' }, shown.map((p) => textPage(missionId, pieceId, p, notes, subjects, pictured ? pageImage(pieceId, p.page) : null))) : h('p', {}, 'Aucun texte disponible pour le moment.'),
    pager());
  const found = target && document.getElementById(`page-${target}`);
  if (found) {
    found.focus();
    found.scrollIntoView();
  }
}

// ── Version pseudonymisée ──
async function showPseudonyms(missionId) {
  const preview = h('div');
  const reset = () => preview.replaceChildren();
  const holder = h('div');
  const list = () => collection({
    table: 'pseudonyme', parent: ['mission_id', missionId], title: 'Remplacements', empty: 'Aucun remplacement. Commencez par « Proposer depuis le dossier ».', changed: reset,
    fields: [['terme', 'Texte à remplacer', 'text', 'required'], ['remplacement', 'Remplacer par', 'text', 'required']],
    line: (r) => [h('strong', {}, r.terme), ` → ${r.remplacement}`],
  });
  const show = async () => {
    if (unsaved()) throw new Error('Enregistrez vos modifications avant l’aperçu.');
    const data = await call('pseudo:preview', missionId);
    const exports = [['pdf', 'Exporter en PDF'], ['docx', 'Exporter en Word'], ['odt', 'Exporter en ODT']].map(([format, label]) => {
      const b = button(label, async () => { if (await call('pseudo:export', missionId, format)) toast('Version pseudonymisée exportée.'); });
      b.disabled = true;
      return b;
    });
    const read = h('input', { type: 'checkbox', 'data-outil': 'relecture' });
    read.addEventListener('change', () => { for (const b of exports) b.disabled = !read.checked; });
    preview.replaceChildren(
      h('h2', { tabindex: '-1' }, 'Aperçu à relire'),
      h('p', {}, `${data.replaced} passage(s) modifié(s). Les images et le bloc de signature sont retirés.`),
      data.suspects.length ? h('div', { class: 'card' }, h('h3', {}, 'Mots à vérifier'), h('p', {}, data.suspects.join(', '))) : null,
      h('div', { class: 'card', tabindex: '0', role: 'region', 'aria-label': 'Texte du rapport pseudonymisé' }, data.lines.map((l) => h('p', { class: 'texte' }, l))),
      h('label', { class: 'case' }, read, ' J’ai relu le texte : aucune personne n’y est reconnaissable.'),
      h('div', { class: 'row' }, exports));
    preview.querySelector('h2').focus();
  };
  holder.append(list());
  ecranDossier(missionId, 'Rédaction du rapport', h('h1', {}, 'Version pseudonymisée'),
    h('p', {}, button('Retour au rapport', () => showMission(missionId, 'rapport'))),
    h('p', { class: 'muted' }, 'Pour un enseignement, une publication ou un envoi à un tiers. Un détail (métier, date, lieu, fait connu) peut suffire à identifier quelqu’un : ce document reste une donnée personnelle et doit être relu en entier.'),
    button('Proposer depuis le dossier', async () => {
      if (!leave()) return;
      const added = await call('pseudo:suggest', missionId);
      holder.replaceChildren(list());
      toast(added ? `${added} remplacement(s) ajouté(s).` : 'Rien de nouveau à proposer.');
    }),
    holder,
    button('Voir l’aperçu', show, 'primary'),
    preview);
}

// ── Extraits et matrice des faits ──
const jour = (iso) => (iso || '').split('-').reverse().join('/');

// Les guillemets sont réservés au mot pour mot.
const quoted = (y) => (y.commentaire?.startsWith('Reformulation') ? y.texte : `« ${y.texte} »`);

async function extractData(missionId) {
  const [pieces, events, extraits, acteurs] = await Promise.all(['piece', 'evenement', 'extrait', 'acteur'].map((t) => call('data:list', t, missionId)));
  const pieceName = (id) => {
    const p = pieces.find((y) => y.id === id);
    return p ? [p.cote, p.titre].filter(Boolean).join(' – ') : '';
  };
  const eventName = (e) => `${jour(e.date)}${e.heure ? ` à ${e.heure}` : ''} – ${e.description.slice(0, 80)}`;
  const sourceOf = (y) => [pieceName(y.piece_id), y.page && `page ${y.page}`].filter(Boolean).join(', ') || 'sans pièce';
  return { pieces, events, extraits, acteurs, pieceName, eventName, sourceOf };
}

async function extractFields(missionId) {
  const d = await extractData(missionId);
  // « Qui le dit » : d'abord ce que désigne la pièce choisie, puis les personnes du dossier.
  const speakers = ({ piece_id: pieceId }) => {
    const piece = d.pieces.find((p) => String(p.id) === String(pieceId));
    const here = d.extraits.filter((y) => piece && y.piece_id === piece.id).map((y) => y.auteur);
    // Le début de l'intitulé nomme le plus souvent la source : « Le Journal, 4 février 1933 ».
    const source = piece?.titre.split(/,| «/)[0].trim();
    const people = [d.personne, ...d.acteurs.map((a) => a.nom)];
    return [...new Set([...here, source, ...people, ...d.extraits.map((y) => y.auteur)].filter(Boolean))];
  };
  const fields = [
    ['texte', 'Passage relevé, mot pour mot', 'textarea', 'required'],
    ['auteur', 'Qui le dit ou l’écrit (choisissez une proposition ou saisissez)', 'suggest', speakers],
    ['statut', 'Statut de l’information', 'select', window.Missions.STATUTS_EXTRAIT],
    ['verification', 'Si « Fait établi » : comment a-t-il été vérifié ?', 'textarea'],
    ['evenement_id', 'Événement concerné', 'select', [['', 'Aucun'], ...d.events.map((e) => [e.id, d.eventName(e)])]],
    ['piece_id', 'Pièce source', 'select', [['', 'Aucune'], ...d.pieces.map((p) => [p.id, d.pieceName(p.id)])]],
    ['page', 'Page', 'number'],
    ['commentaire', 'Commentaire', 'textarea'],
    ['retenu', 'Reprendre dans le rapport', 'select', ['oui', 'non']],
  ];
  const describe = (y) => [h('strong', {}, `${y.auteur || 'Auteur non précisé'} · ${y.statut}`), h('div', { class: 'texte' }, quoted(y)), h('div', { class: 'muted' }, d.sourceOf(y))];
  return { fields, describe };
}

// Un événement par ligne, une personne (ou une pièce) par colonne. La matrice ne départage personne.
async function matrixView(missionId) {
  const d = await extractData(missionId);
  // La matrice ne se saisit pas : elle se déduit des extraits.
  // La matrice ne se saisit pas : elle se déduit des extraits.
  const how = h('p', {}, 'La matrice se remplit toute seule à partir de l’onglet « Extraits » : « Événement concerné » donne la ligne (les événements viennent de la « Chronologie »), « Qui le dit ou l’écrit » donne la colonne.');
  if (!d.extraits.length) return h('div', {}, how, h('p', { class: 'vide' }, 'Aucun extrait pour le moment.'));
  const column = (y) => (y.auteur || '').trim() || d.pieceName(y.piece_id) || 'Source non précisée';
  const count = (name) => d.extraits.filter((y) => column(y) === name).length;
  // Les sources qui en disent le plus d'abord : les cases vides se regroupent à droite.
  const columns = [...new Set(d.extraits.map(column))].sort((a, b) => count(b) - count(a) || a.localeCompare(b, 'fr'));
  const rows = d.events.filter((e) => d.extraits.some((y) => y.evenement_id === e.id)).map((e) => [d.eventName(e), d.extraits.filter((y) => y.evenement_id === e.id)]);
  const loose = d.extraits.filter((y) => !y.evenement_id);
  if (loose.length) rows.push(['Sans événement', loose]);

  const statusClass = (statut) => `puce ${statut === 'Fait établi' ? 'fait' : statut === 'Hypothèse de travail' ? 'actif' : 'type'}`;
  const extract = (y, withSource) => h('div', { class: 'extrait' },
    withSource && h('strong', {}, column(y)),
    h('div', {}, h('span', { class: statusClass(y.statut) }, y.statut)),
    h('div', { class: 'texte' }, quoted(y)),
    y.piece_id ? h('button', { type: 'button', class: 'link', onclick: guard(() => showPieceText(missionId, y.piece_id, y.page)) }, d.sourceOf(y)) : h('div', { class: 'muted' }, 'sans pièce'));

  let view = localStorage.getItem('matrice-vue') === 'faits' ? 'faits' : 'tableau';
  const hidden = new Set();
  const body = h('div');
  const draw = () => {
    const shown = columns.filter((c) => !hidden.has(c));
    if (!shown.length) {
      body.replaceChildren(h('p', { class: 'vide' }, 'Toutes les sources sont masquées.'));
      return;
    }
    if (view === 'faits') {
      // Un fait après l'autre, seules les sources qui en parlent : pas de case vide à parcourir.
      body.replaceChildren(...rows.map(([label, list]) => {
        const said = shown.flatMap((c) => list.filter((y) => column(y) === c));
        return h('section', { class: 'card fait' }, h('h2', {}, label),
          said.length ? h('div', { class: 'versions' }, said.map((y) => extract(y, true))) : h('p', { class: 'muted' }, 'Rien de relevé dans les sources affichées.'));
      }));
      return;
    }
    body.replaceChildren(h('div', { class: 'defile cadre-matrice', tabindex: '0', role: 'region', 'aria-label': 'Matrice des faits' },
      h('table', { class: 'matrice' },
        h('caption', {}, `${rows.length} ligne(s), ${shown.length} source(s)`),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Fait'), shown.map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, rows.map(([label, list]) => h('tr', {}, h('th', { scope: 'row' }, label), shown.map((c) => {
          const found = list.filter((y) => column(y) === c);
          return h('td', { class: found.length ? '' : 'neant' }, found.length ? found.map((y) => extract(y)) : h('span', { class: 'muted' }, 'Rien de relevé'));
        })))))));
  };
  const views = Object.entries({ tableau: 'Tableau', faits: 'Fait par fait' }).map(([key, text]) => {
    const b = button(text, async () => {
      view = key;
      localStorage.setItem('matrice-vue', key);
      for (const other of views) other.setAttribute('aria-pressed', String(other === b));
      draw();
    }, 'choix');
    b.setAttribute('aria-pressed', String(view === key));
    return b;
  });
  const sources = columns.map((c) => {
    const box = h('input', { type: 'checkbox', checked: true, 'data-outil': 'oui' });
    box.addEventListener('change', () => { if (box.checked) hidden.delete(c); else hidden.add(c); draw(); });
    return h('label', { class: 'check' }, box, ` ${c} (${count(c)})`);
  });
  draw();
  return h('div', {},
    h('details', { class: 'aide' }, h('summary', {}, 'Comment lire la matrice'), how,
      h('p', {}, 'La matrice met les versions côte à côte avec leurs sources. Elle ne dit pas qui dit vrai, et une case vide signifie seulement qu’aucun passage n’a été relevé.')),
    h('div', { class: 'row barre-matrice' },
      h('div', { class: 'grow row', role: 'group', 'aria-label': 'Présentation' }, views)),
    h('details', { class: 'card filtre' }, h('summary', {}, `Sources affichées (${columns.length})`), h('div', { class: 'grille-sources' }, sources)),
    body);
}
