'use strict';

// Registre des échanges, import de courriels et brouillons. Utilise les outils de app.js.
const SENS = ['Reçu', 'Envoyé', 'Brouillon'];
const MOYENS = ['Courriel', 'Courrier', 'Recommandé', 'Recommandé électronique', 'Plateforme de la juridiction', 'Appel', 'Réunion', 'Remise en main propre'];

const size = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`);

function exchanges(m) {
  const id = m.id;
  const imports = h('div');
  const register = h('div');
  const composer = h('div');

  let all = [];
  const answers = (sent) => all.filter((e) => e.repond_a === sent.id).map((e) => [frDate(e.date), e.objet].filter(Boolean).join(' – '));

  const drawRegister = () => register.replaceChildren(collection({
    table: 'echange', parent: ['mission_id', id], title: 'Registre des échanges', empty: 'Aucun échange noté.',
    fields: async (row) => {
      const others = (await call('data:list', 'echange', id)).filter((e) => e.sens === 'Envoyé' && e.id !== row.id);
      return [['date', 'Date', 'date'], ['sens', 'Sens', 'select', SENS], ['moyen', 'Moyen', 'select', MOYENS], ['expediteur', 'De'], ['destinataires', 'À'], ['objet', 'Objet', 'text', 'required'], ['resume', 'Contenu ou compte rendu', 'textarea'], ['accuse', 'Accusé de réception (date, référence)'],
        ['repond_a', 'En réponse à l’envoi', 'select', [['', 'Aucun'], ...others.map((e) => [e.id, `${frDate(e.date)} – ${e.objet || '(sans objet)'}`])]]];
    },
    changed: async () => { all = await call('data:list', 'echange', id); },
    tone: (r) => (r.sens === 'Envoyé' ? 'parti' : 'recu'),
    line: (r) => [
      h('strong', {}, [r.sens, frDate(r.date)].filter(Boolean).join(' · '), ` · ${r.objet || '(sans objet)'}`),
      h('div', { class: 'muted' }, [r.moyen, r.expediteur && `de ${r.expediteur}`, r.destinataires && `à ${r.destinataires}`].filter(Boolean).join(' · ')),
      r.sens === 'Envoyé' && h('div', { class: 'muted' }, r.accuse ? `Accusé : ${r.accuse}` : 'Aucun accusé de réception noté.'),
      r.sens === 'Envoyé' && h('div', { class: 'muted' }, answers(r).length ? `Réponse : ${answers(r).join(' ; ')}` : 'Aucune réponse rattachée.'),
      r.repond_a && h('div', { class: 'muted' }, `En réponse à : ${all.find((e) => e.id === r.repond_a)?.objet || 'un envoi supprimé'}`),
      r.jointes && h('details', {}, h('summary', {}, 'Pièces jointes et empreintes'), h('pre', {}, r.jointes)),
      r.resume && h('details', {}, h('summary', {}, 'Contenu'), h('pre', {}, r.resume)),
    ],
    extra: (r, refresh) => r.sens === 'Brouillon' && button('Marquer envoyé', async () => {
      if (!window.confirm('Confirmez-vous avoir envoyé ce message depuis votre messagerie ?')) return;
      await call('mail:sent', r.id);
      await refresh();
      toast(r.relance ? 'Envoi noté. Une tâche de relance a été créée dans « Suivi ».' : 'Envoi noté.');
    }),
  }));

  // Chaque message est montré avant d'être importé.
  const review = (res) => {
    if (!res) return;
    const cards = res.messages.map((msg) => {
      const sens = h('select', {}, ['Reçu', 'Envoyé'].map((s) => h('option', {}, s)));
      const boxes = msg.jointes.map((a) => {
        const box = h('input', { type: 'checkbox' });
        box.checked = !a.incorporee && !a.deja;
        return box;
      });
      const card = h('section', { class: 'card' },
        h('h2', {}, msg.objet || msg.nom),
        h('p', {}, [`De ${msg.expediteur || 'inconnu'}`, `à ${msg.destinataires || 'inconnu'}`, msg.date && frDate(msg.date)].filter(Boolean).join(' · ')),
        msg.extrait && h('details', {}, h('summary', {}, 'Début du message'), h('pre', {}, msg.extrait)),
        msg.jointes.length > 0 && h('fieldset', {}, h('legend', {}, 'Pièces jointes à verser au dossier'),
          msg.jointes.map((a, i) => h('label', { class: 'check' }, boxes[i], ` ${a.nom} (${size(a.taille)})${a.incorporee ? ', image du message' : ''}${a.deja ? `, déjà au dossier : ${a.deja}` : ''}`))),
        msg.deja ? h('p', { class: 'late' }, `Ce message est déjà au dossier : ${msg.deja}.`) : [
          h('label', {}, 'Ce message a été', sens),
          button('Importer ce message', async () => {
            await call('mail:import', id, msg.token, { sens: sens.value, keep: boxes.flatMap((b, i) => (b.checked ? [i] : [])) });
            card.replaceChildren(h('p', {}, `« ${msg.objet || msg.nom} » importé.`));
            drawRegister();
            toast('Message importé.');
          }, 'primary')]);
      return card;
    });
    imports.replaceChildren(...cards, ...res.errors.map((e) => h('p', { class: 'late' }, e)));
    focusStart(imports);
  };

  const zone = h('div', { class: 'card drop' },
    h('p', {}, 'Dans votre messagerie, enregistrez le message (fichier .eml ou .msg), puis glissez-le ici. Rien n’est importé sans votre accord.'),
    button('Importer un courriel', async () => review(await call('mail:choose', id))));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', guard(async (e) => {
    zone.classList.remove('over');
    if (e.dataTransfer.files.length) review(await window.api.mailDropped(id, Array.from(e.dataTransfer.files)));
  }));

  const closed = () => composer.replaceChildren(button('Préparer un courriel', compose, 'primary'));
  async function compose() {
    const pieces = (await call('data:list', 'piece', id)).filter((p) => p.fichier_nom);
    const field = (attrs) => h(attrs.rows ? 'textarea' : 'input', attrs);
    const to = field({ type: 'text', required: true });
    const cc = field({ type: 'text' });
    const subject = field({ type: 'text', required: true });
    const body = field({ rows: '8' });
    const follow = field({ type: 'date' });
    const boxes = pieces.map(() => h('input', { type: 'checkbox' }));
    subject.value = `${m.reference} – `;
    const el = h('form', { class: 'card', oninput: () => edited.add(el) },
      h('h2', {}, 'Préparer un courriel'),
      h('p', { class: 'muted' }, 'Un courriel ordinaire ne prouve pas la réception et circule sans protection de bout en bout. Pour une pièce sensible, préférez un recommandé électronique, un transfert chiffré ou la plateforme de la juridiction.'),
      h('label', {}, 'À (adresses séparées par des virgules)', to),
      h('label', {}, 'Copie', cc),
      h('label', {}, 'Objet', subject),
      h('label', {}, 'Message', body),
      pieces.length > 0 && h('fieldset', {}, h('legend', {}, 'Pièces à joindre, avec bordereau d’empreintes'),
        pieces.map((p, i) => h('label', { class: 'check' }, boxes[i], ` ${[p.cote, p.titre].filter(Boolean).join(' – ')}`))),
      h('label', {}, 'Attendre une réponse jusqu’au (crée une relance à l’envoi)', follow),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, 'Créer le brouillon'),
        button('Annuler', async () => { if (leave()) closed(); })));
    el.addEventListener('submit', guard(async () => {
      const res = await call('mail:draft', id, { destinataires: to.value, copie: cc.value, objet: subject.value, texte: body.value, relance: follow.value, pieces: pieces.filter((p, i) => boxes[i].checked).map((p) => p.id) });
      if (!res) return;
      edited.delete(el);
      closed();
      drawRegister();
      toast(res.opened ? 'Brouillon ouvert. Vérifiez-le, envoyez-le, puis marquez-le « envoyé ».' : `Brouillon enregistré : ${res.file}. Ouvrez-le avec votre messagerie.`);
    }));
    composer.replaceChildren(el);
    focusStart(el);
  }

  closed();
  drawRegister();
  return h('div', {}, zone, imports, composer, register);
}
