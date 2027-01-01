'use strict';

// Pilotage du cabinet et suivi d'un dossier. Utilise les outils de app.js.
const PRIORITES = ['Moyenne', 'Haute', 'Basse'];
const ETATS = ['À faire', 'En attente de réponse', 'Faite'];

const taskFields = [['titre', 'Tâche', 'text', 'required'], ['personne', 'Confiée à'], ['echeance', 'Échéance', 'date'], ['priorite', 'Priorité', 'select', PRIORITES], ['etat', 'État', 'select', ETATS], ['relance', 'Relancer le (si en attente)', 'date'], ['note', 'Notes', 'textarea']];

const taskDetail = (t) => [t.etat, `priorité ${t.priorite.toLowerCase()}`, t.personne, t.echeance && `échéance ${frDate(t.echeance)}`, t.relance && t.etat === 'En attente de réponse' && `relance ${frDate(t.relance)}`, t.faite_le && t.etat === 'Faite' && `faite le ${frDate(t.faite_le)}`].filter(Boolean).join(' · ');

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
    tone: (r) => (r.fait ? 'fait-oui' : 'fait-non'),
    // L'avancement d'un coup d'œil.
    summary: (rows) => {
      const done = rows.filter((r) => r.fait).length;
      return h('div', { class: 'avancement' }, h('progress', { max: rows.length, value: done, 'aria-label': 'Points faits' }), h('span', {}, `${done} sur ${rows.length}`));
    },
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
