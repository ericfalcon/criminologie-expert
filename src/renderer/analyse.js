'use strict';

// Onglet « Analyse » : signalements, rapprochements, hypothèses, manques, synthèse.
const DEGRES = ['Non vérifiée', 'Partiellement étayée', 'Étayée', 'Affaiblie', 'Écartée'];

const TON_ELEMENT = { Favorable: 'pour', 'Défavorable': 'contre' };

function analysis(m) {
  const id = m.id;
  const parent = ['mission_id', id];
  const flags = h('div');
  const pending = h('div');
  const results = h('div');
  let extraits = [];
  let pieces = [];
  let elements = [];
  let hypotheses = [];

  const source = (x) => {
    const p = pieces.find((y) => y.id === x?.piece_id);
    return p ? [p.cote || p.titre, x.page && `page ${x.page}`].filter(Boolean).join(', ') : 'sans pièce';
  };
  const label = (x) => `${x.auteur || 'Auteur non précisé'} : ${x.texte.slice(0, 70)}${x.texte.length > 70 ? '…' : ''}`;
  const quote = (x) => x && h('div', { class: 'extrait' },
    h('div', { class: 'muted' }, `${x.auteur || 'Auteur non précisé'} · ${x.statut}`),
    h('div', { class: 'texte' }, x.commentaire?.startsWith('Reformulation') ? x.texte : `« ${x.texte} »`),
    x.piece_id ? button(source(x), async () => { if (leave()) await showPieceText(id, x.piece_id, x.page); }, 'link') : h('div', { class: 'muted' }, 'sans pièce'));
  const load = async () => {
    [extraits, pieces, elements, hypotheses] = await Promise.all(['extrait', 'piece', 'element', 'hypothese'].map((t) => call('data:list', t, id)));
  };
  const drawFlags = async () => {
    const res = await call('analyse:signals', id);
    flags.replaceChildren(res.signals.length
      ? h('ul', { class: 'card checks' }, res.signals.map((s) => h('li', {}, h('strong', {}, `${s.nature} : `), s.texte)))
      : h('p', { class: 'muted' }, 'Rien à signaler.'));
    pending.replaceChildren(res.open.length
      ? h('ul', { class: 'card checks' }, res.open.map((s) => h('li', {}, h('strong', {}, `${s.nature} : `), s.texte)))
      : h('p', { class: 'muted' }, 'Aucune contradiction, question posée ou hypothèse en attente.'));
  };
  const refreshed = async () => { await load(); await drawFlags(); };

  const options = (rows, text) => [['', 'Choisir…'], ...rows.map((r) => [r.id, text(r)])];
  const links = () => collection({
    table: 'rapprochement', parent, title: 'Contradictions et corroborations', empty: 'Aucun rapprochement. Relevez d’abord des extraits, puis mettez-en deux en regard.',
    changed: refreshed,
    fields: async () => {
      await load();
      return [['objet', 'Sur quoi porte le rapprochement', 'text', 'required'], ['relation', 'Le second extrait…', 'select', ['Contredit', 'Corrobore', 'Nuance']],
        ['extrait_a', 'Premier extrait', 'select', options(extraits, label)], ['extrait_b', 'Second extrait', 'select', options(extraits, label)],
        ['etat', 'État', 'select', ['À éclaircir', 'Éclairci', 'Maintenu']], ['note', 'Commentaire', 'textarea'], ['retenu', 'Reprendre dans le rapport', 'select', ['oui', 'non']]];
    },
    line: (r) => [h('strong', {}, `${r.relation === 'Contredit' ? 'Contradiction' : r.relation === 'Corrobore' ? 'Corroboration' : 'Nuance'} · ${r.objet}`),
      h('div', { class: 'muted' }, `${r.etat}${r.retenu === 'non' ? ' · hors rapport' : ''}`),
      h('div', { class: 'face' }, quote(extraits.find((x) => x.id === r.extrait_a)), quote(extraits.find((x) => x.id === r.extrait_b))),
      r.note && h('p', {}, r.note)],
  });

  const theories = h('div');
  const evidence = h('div');
  const drawTheories = () => theories.replaceChildren(collection({
    table: 'hypothese', parent, title: 'Registre des hypothèses', empty: 'Aucune hypothèse.',
    changed: async () => { await refreshed(); drawEvidence(); },
    fields: [['enonce', 'Hypothèse', 'textarea', 'required'], ['degre', 'Degré de vérification', 'select', DEGRES], ['motif', 'Motif du changement de degré', 'textarea'], ['retenu', 'Reprendre dans le rapport', 'select', ['oui', 'non']]],
    line: (r) => {
      const own = elements.filter((x) => x.hypothese_id === r.id);
      const side = (sens, title) => h('div', { class: `sens ${TON_ELEMENT[sens]}` }, h('h3', {}, `${title} (${own.filter((x) => x.sens === sens).length})`),
        h('ul', {}, own.filter((x) => x.sens === sens).map((x) => h('li', {}, x.texte, x.extrait_id && quote(extraits.find((y) => y.id === x.extrait_id))))));
      return [h('strong', {}, r.enonce), h('div', { class: 'muted' }, `${r.degre}${r.retenu === 'non' ? ' · hors rapport' : ''}`),
        h('div', { class: 'face' }, side('Favorable', 'Éléments favorables'), side('Défavorable', 'Éléments défavorables')),
        r.historique && h('details', {}, h('summary', {}, 'Évolution'), h('pre', {}, r.historique))];
    },
  }));
  function drawEvidence() {
    if (evidence.firstChild) return;
    evidence.replaceChildren(collection({
      table: 'element', parent, title: 'Éléments pour et contre', empty: 'Aucun élément.',
      changed: async () => { await refreshed(); drawTheories(); },
      fields: async () => {
        await load();
        if (!hypotheses.length) throw new Error('Notez d’abord une hypothèse.');
        return [['hypothese_id', 'Hypothèse concernée', 'select', options(hypotheses, (x) => x.enonce.slice(0, 80))], ['sens', 'Sens', 'select', ['Favorable', 'Défavorable']],
          ['texte', 'Élément', 'textarea', 'required'], ['extrait_id', 'Extrait à l’appui', 'select', [['', 'Aucun'], ...extraits.map((x) => [x.id, label(x)])]]];
      },
      line: (r) => [h('strong', { class: `etiquette-sens ${TON_ELEMENT[r.sens]}` }, r.sens), h('div', {}, r.texte), h('div', { class: 'muted' }, hypotheses.find((x) => x.id === r.hypothese_id)?.enonce.slice(0, 90))],
    }));
  }

  const gaps = () => collection({
    table: 'lacune', parent, title: 'Ce qui manque pour conclure', empty: 'Aucune question notée.',
    changed: drawFlags,
    fields: [['question', 'Question sans réponse', 'textarea', 'required'], ['manque', 'Élément manquant', 'textarea'], ['demarche', 'Démarche envisagée', 'textarea'], ['etat', 'État', 'select', ['Ouverte', 'Résolue']]],
    line: (r) => [h('strong', {}, r.question), h('div', { class: 'muted' }, [r.etat, r.manque && `Manque : ${r.manque}`, r.demarche && `Démarche : ${r.demarche}`].filter(Boolean).join(' · '))],
  });

  // Synthèse : tout ce qui, dans le dossier, concerne un sujet.
  const subject = h('input', { type: 'search' });
  const known = suggestions(subject, 'Personne, organisation, lieu ou mot');
  const event = h('select', {}, h('option', { value: '' }, 'Aucun'));
  const search = h('form', { class: 'card', role: 'search', 'aria-label': 'Synthèse' },
    h('div', { class: 'propose' }, h('label', {}, 'Personne, organisation, lieu ou mot', subject), known),
    h('label', {}, 'Ou un événement de la chronologie', event),
    h('button', { type: 'submit', class: 'primary' }, 'Rassembler'));
  search.addEventListener('submit', guard(async () => {
    const found = await call('analyse:synthesis', id, { sujet: subject.value, evenement: Number(event.value) || null });
    results.replaceChildren(h('p', { role: 'status' }, `${found.length} élément(s) trouvé(s).`),
      ...found.map((r) => h('div', { class: 'card' }, h('strong', {}, r.libelle), h('div', { class: 'texte' }, r.texte),
        r.piece_id && button(r.libelle === 'Texte d’une pièce' || r.page ? 'Ouvrir la page' : 'Voir la pièce', async () => showPieceText(id, r.piece_id, r.page), 'link'))));
  }));
  Promise.all(['acteur', 'noeud', 'evenement'].map((t) => call('data:list', t, id))).then(([acteurs, noeuds, events]) => {
    known.fill([...new Set([...acteurs, ...noeuds].map((x) => x.nom).concat(events.map((e) => e.lieu)).filter(Boolean))]);
    event.append(...events.map((e) => h('option', { value: e.id }, `${frDate(e.date)} – ${e.description.slice(0, 80)}`)));
  }).catch((err) => toast(err.message, true));

  const box = h('div', {}, h('p', {}, 'Chargement…'));
  load().then(() => {
    box.replaceChildren(
      h('p', { class: 'muted' }, 'Ces outils rapprochent et signalent. Ils ne disent pas qui dit vrai et ne concluent pas à votre place.'),
      h('h2', {}, 'À vérifier'), flags,
      h('h2', {}, 'Avant de conclure'), pending,
      links(), theories, evidence, gaps(),
      h('h2', {}, 'Synthèse sur un sujet'), search, results);
    drawTheories();
  }).catch((err) => toast(err.message, true));
  return box;
}
