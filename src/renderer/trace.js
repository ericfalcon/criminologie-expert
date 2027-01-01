'use strict';

// Onglet « Transmissions » : pièces attendues, convocations, qui a reçu quoi, bordereau et traçabilité.
function transmissions(m) {
  const id = m.id;
  const parent = ['mission_id', id];
  const table = h('div');
  const composer = h('div');

  const draw = async () => {
    const s = await call('trace:state', id);
    table.replaceChildren(...[
      s.doublons.length > 0 && h('p', { class: 'late' }, `Fichiers identiques dans ce dossier : ${s.doublons.map((g) => g.join(' = ')).join(' ; ')}.`),
      !s.parties.length || !s.pieces.length ? h('p', { class: 'muted' }, 'Rien à montrer : ajoutez des pièces, puis notez une transmission ou ajoutez les parties dans l’onglet « Mission ».')
        : h('div', { class: 'defile', tabindex: '0', role: 'region', 'aria-label': 'Transmissions par pièce et par partie' },
          h('table', { class: 'matrice' },
            h('caption', {}, 'Une case « rien de noté » ne prouve pas que la pièce n’a pas été reçue.'),
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Pièce'), s.parties.map((p) => h('th', { scope: 'col' }, p)))),
            h('tbody', {}, s.pieces.map((p) => h('tr', {}, h('th', { scope: 'row' }, p.libelle),
              p.envois.map((sent) => h('td', {}, sent.length ? sent.map((e) => h('div', {}, `${frDate(e.date)}${e.ancienne ? ' (ancien fichier)' : ''}`)) : h('span', { class: 'muted' }, 'rien de noté')))))))),
    ].filter(Boolean));
  };

  const closed = () => composer.replaceChildren(button('Noter une transmission', compose, 'primary'));
  async function compose() {
    const [pieces, acteurs] = await Promise.all([call('data:list', 'piece', id), call('data:list', 'acteur', id)]);
    const to = h('input', { type: 'text', required: true, list: 'parties' });
    const date = h('input', { type: 'date', required: true });
    date.value = today();
    const means = h('select', {}, MOYENS.map((x) => h('option', {}, x)));
    means.value = 'Courrier';
    const subject = h('input', { type: 'text' });
    const receipt = h('input', { type: 'text' });
    const boxes = pieces.map(() => h('input', { type: 'checkbox' }));
    const el = h('form', { class: 'card', oninput: () => edited.add(el) },
      h('h3', {}, 'Noter une transmission'),
      h('label', {}, 'Destinataires (séparés par des points-virgules)', to),
      h('datalist', { id: 'parties' }, acteurs.map((a) => h('option', { value: a.nom }))),
      h('label', {}, 'Date', date),
      h('label', {}, 'Moyen', means),
      h('label', {}, 'Objet', subject),
      h('fieldset', {}, h('legend', {}, 'Pièces transmises'), pieces.map((p, i) => h('label', { class: 'check' }, boxes[i], ` ${[p.cote, p.titre].filter(Boolean).join(' – ')}`))),
      h('label', {}, 'Accusé de réception (date, référence)', receipt),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, 'Enregistrer la transmission'),
        button('Annuler', async () => { if (leave()) closed(); })));
    el.addEventListener('submit', guard(async () => {
      await call('trace:transmit', id, { destinataires: to.value, date: date.value, moyen: means.value, objet: subject.value, accuse: receipt.value, pieces: pieces.filter((p, i) => boxes[i].checked).map((p) => p.id) });
      edited.delete(el);
      closed();
      await draw();
      toast('Transmission notée au registre des échanges.');
    }));
    composer.replaceChildren(el);
    focusStart(el);
  }

  const exporter = (text, kind, format) => button(text, async () => { if (await call('trace:export', id, kind, format)) toast('Document exporté. Il n’est pas chiffré.'); });
  const awaited = () => collection({
    table: 'attendue', parent, title: 'Pièces demandées et attendues', empty: 'Aucune pièce attendue.',
    fields: async () => {
      const pieces = await call('data:list', 'piece', id);
      return [['libelle', 'Pièce attendue', 'text', 'required'], ['demandee_a', 'Demandée à'], ['date_demande', 'Demandée le', 'date'], ['relance', 'Relancer le', 'date'],
        ['etat', 'État', 'select', ['Attendue', 'Reçue', 'Abandonnée']], ['piece_id', 'Pièce reçue', 'select', [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]], ['note', 'Notes', 'textarea']];
    },
    line: (r) => [h('strong', {}, r.libelle), h('div', { class: r.etat === 'Attendue' && r.relance && r.relance <= today() ? 'late' : 'muted' },
      [r.etat, r.demandee_a && `à ${r.demandee_a}`, r.date_demande && `demandée le ${frDate(r.date_demande)}`, r.etat === 'Attendue' && r.relance && `relance le ${frDate(r.relance)}`].filter(Boolean).join(' · '))],
  });
  const meetings = () => collection({
    table: 'convocation', parent, title: 'Convocations et présences', empty: 'Aucune convocation.',
    fields: [['date', 'Date', 'date', 'required'], ['heure', 'Heure', 'time'], ['personne', 'Personne convoquée', 'text', 'required'], ['qualite', 'Qualité'], ['lieu', 'Lieu'], ['objet', 'Objet'],
      ['envoyee_le', 'Convocation envoyée le', 'date'], ['moyen', 'Moyen d’envoi', 'select', MOYENS], ['presence', 'Présence', 'select', ['À venir', 'Présent', 'Absent', 'Excusé', 'Représenté']], ['note', 'Notes', 'textarea']],
    line: (r) => [h('strong', {}, `${frDate(r.date)}${r.heure ? ` à ${r.heure}` : ''} · ${r.personne}`), h('div', { class: 'muted' }, [r.presence, r.qualite, r.objet, r.lieu, r.envoyee_le && `envoyée le ${frDate(r.envoyee_le)}`].filter(Boolean).join(' · '))],
  });

  closed();
  draw().catch((err) => toast(err.message, true));
  return h('div', {},
    h('h2', {}, 'Qui a reçu quoi'), table, composer,
    h('h2', {}, 'Bordereau et traçabilité'),
    h('div', { class: 'card row' }, exporter('Bordereau (Word)', 'bordereau', 'docx'), exporter('Bordereau (ODT)', 'bordereau', 'odt'), exporter('Bordereau (PDF)', 'bordereau', 'pdf'), exporter('Traçabilité (PDF)', 'tracabilite', 'pdf')),
    awaited(), meetings());
}
