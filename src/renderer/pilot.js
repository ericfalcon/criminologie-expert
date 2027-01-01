'use strict';

// Pilotage du cabinet et suivi d'un dossier. Utilise les outils de app.js.
const PRIORITES = ['Moyenne', 'Haute', 'Basse'];
const ETATS = ['À faire', 'En attente de réponse', 'Faite'];

const taskFields = [['titre', 'Tâche', 'text', 'required'], ['personne', 'Confiée à'], ['echeance', 'Échéance', 'date'], ['priorite', 'Priorité', 'select', PRIORITES], ['etat', 'État', 'select', ETATS], ['relance', 'Relancer le (si en attente)', 'date'], ['note', 'Notes', 'textarea']];

const taskDetail = (t) => [t.etat, `priorité ${t.priorite.toLowerCase()}`, t.personne, t.echeance && `échéance ${frDate(t.echeance)}`, t.relance && t.etat === 'En attente de réponse' && `relance ${frDate(t.relance)}`, t.faite_le && t.etat === 'Faite' && `faite le ${frDate(t.faite_le)}`].filter(Boolean).join(' · ');

async function showPilot(personne = '') {
  const data = await call('pilot:overview');
  const people = [...new Set(data.tasks.map((t) => t.personne).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const tasks = data.tasks.filter((t) => !personne || t.personne === personne);
  const who = h('select', {}, h('option', { value: '' }, 'Tout le monde'), people.map((p) => h('option', { value: p }, p)));
  who.value = personne;
  who.addEventListener('change', guard(() => showPilot(who.value)));

  const card = (t) => describeCard(h('div', { class: 'card row' },
    h('div', { class: 'grow' },
      h('strong', {}, t.titre),
      h('div', { class: t.retard || t.aRelancer ? 'late' : 'muted' }, [t.retard && 'En retard', t.aRelancer && 'À relancer'].filter(Boolean).join(' · ')),
      h('div', { class: 'muted' }, `${t.reference} · ${taskDetail(t)}`)),
    button('Marquer faite', async () => {
      await call('data:save', 'tache', { id: t.id, etat: 'Faite' });
      await showPilot(personne);
      toast('Tâche faite.');
    }),
    button('Ouvrir le dossier', () => showMission(t.mission_id, 'suivi'))));

  const late = tasks.filter((t) => t.retard || t.aRelancer);
  const next = tasks.filter((t) => !t.retard && !t.aRelancer);
  const stages = [...data.etapes, { id: null, nom: 'Étape non renseignée' }]
    .map((e) => ({ ...e, missions: data.missions.filter((m) => m.etape_id === e.id) }));

  layout('pilotage',
    h('h1', {}, 'Pilotage'),
    people.length > 0 && h('label', { class: 'card' }, 'Tâches confiées à', who),
    h('h2', {}, `En retard ou à relancer (${late.length})`),
    late.length ? late.map(card) : h('p', { class: 'muted' }, 'Rien en retard.'),
    h('h2', {}, `À venir (${next.length})`),
    next.length ? next.map(card) : h('p', { class: 'muted' }, 'Aucune autre tâche ouverte. Les tâches s’ajoutent dans l’onglet « Suivi » d’un dossier.'),
    h('h2', {}, `Pièces à relancer (${data.chase.length})`),
    data.chase.length ? data.chase.map((a) => h('div', {}, button(`${a.reference} · ${a.libelle}${a.demandee_a ? ` (demandée à ${a.demandee_a})` : ''}`, () => showMission(a.mission_id, 'transmissions'), 'link'), ` relance du ${frDate(a.relance)}`))
      : h('p', { class: 'muted' }, 'Aucune pièce à relancer.'),
    h('h2', {}, `Convocations à venir (${data.meetings.length})`),
    data.meetings.length ? data.meetings.map((c) => h('div', {}, button(`${c.reference} · ${c.personne}`, () => showMission(c.mission_id, 'transmissions'), 'link'), ` le ${frDate(c.date)}${c.heure ? ` à ${c.heure}` : ''}`))
      : h('p', { class: 'muted' }, 'Aucune convocation à venir.'),
    h('h2', {}, 'Dossiers par étape'),
    h('p', { class: 'muted' }, stages.filter((s) => s.missions.length || s.id).map((s) => `${s.nom} : ${s.missions.length}`).join(' · ')),
    stages.filter((s) => s.missions.length).map((s) => h('section', { class: 'card' },
      h('h3', {}, s.nom),
      s.missions.map((m) => h('div', {}, button(`${m.reference} · ${m.titre}`, () => showMission(m.id, 'suivi'), 'link'), m.echeance ? ` (échéance ${frDate(m.echeance)})` : '')))));
}

function followUp(m) {
  const id = m.id;
  const parent = ['mission_id', id];
  const stage = h('div');
  const list = h('div');
  const drawStage = async () => {
    const etapes = await call('data:list', 'etape');
    const select = h('select', {}, h('option', { value: '' }, 'Non renseignée'), etapes.map((e) => h('option', { value: e.id }, e.nom)));
    select.value = m.etape_id ?? '';
    select.addEventListener('change', guard(async () => {
      await call('pilot:stage', id, Number(select.value) || null);
      m.etape_id = Number(select.value) || null;
      toast('Étape enregistrée.');
    }));
    stage.replaceChildren(h('label', { class: 'card' }, 'Étape du dossier', select));
  };
  const checklist = () => collection({
    table: 'controle', parent, title: 'Liste de contrôle', empty: 'Aucun point. Reprenez la liste type, puis adaptez-la.',
    fields: [['libelle', 'Point à vérifier', 'text', 'required'], ['note', 'Notes', 'textarea']],
    line: (r) => [h('strong', {}, r.libelle), h('div', { class: 'muted' }, [r.fait ? `Fait le ${frDate(r.fait_le)}` : 'À faire', r.note].filter(Boolean).join(' · '))],
    extra: (r, refresh) => button(r.fait ? 'Annuler « fait »' : 'Marquer fait', async () => {
      await call('data:save', 'controle', { id: r.id, fait: r.fait ? 0 : 1 });
      await refresh();
      toast(r.fait ? 'Point rouvert.' : 'Point fait.');
    }),
  });
  const drawChecklist = () => list.replaceChildren(
    checklist(),
    button('Reprendre la liste type', async () => {
      if (!leave()) return;
      const added = await call('pilot:checklist', id);
      drawChecklist();
      toast(added ? `${added} point(s) ajouté(s).` : 'Rien à ajouter.');
    }));
  drawStage().catch((err) => toast(err.message, true));
  drawChecklist();
  return h('div', {},
    stage,
    collection({
      table: 'tache', parent, title: 'Tâches', empty: 'Aucune tâche.',
      fields: taskFields,
      line: (r) => [h('strong', {}, r.titre), h('div', { class: r.etat !== 'Faite' && r.echeance && r.echeance < today() ? 'late' : 'muted' }, taskDetail(r))],
    }),
    list,
    collection({
      table: 'decision', parent, title: 'Décisions prises', empty: 'Aucune décision notée.',
      fields: (row) => [['date', 'Date', 'date'], ['decision', 'Décision', 'textarea', 'required'], ['raison', 'Pourquoi', 'textarea']].map((f) => (f[0] === 'date' && !row.id ? ['date', 'Date (aujourd’hui si vide)', 'date'] : f)),
      line: (r) => [h('strong', {}, frDate(r.date)), h('div', {}, r.decision), r.raison && h('div', { class: 'muted' }, `Pourquoi : ${r.raison}`)],
    }));
}

// Réglages des étapes et des listes types, avec les grilles et trames.
const pilotModels = () => [
  collection({
    table: 'etape', title: 'Étapes d’un dossier', empty: 'Aucune étape.',
    fields: [['nom', 'Nom', 'text', 'required'], ['ordre', 'Rang (10, 20, 30…)', 'number']],
    line: (r) => h('strong', {}, r.nom),
  }),
  collection({
    table: 'modele_controle', title: 'Listes de contrôle types', empty: 'Aucun point.',
    fields: [['libelle', 'Point à vérifier', 'text', 'required'], ['type', 'Type de mission', 'select', [['', 'Tous les types'], ...TYPES.map((t) => t.nom)]], ['ordre', 'Rang', 'number']],
    line: (r) => [h('strong', {}, r.libelle), h('div', { class: 'muted' }, r.type || 'Tous les types')],
  }),
];
