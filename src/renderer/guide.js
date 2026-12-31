'use strict';
/* global window, document */

(async () => {
  const root = document.getElementById('guide');
  const status = document.getElementById('status');
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  try {
    const data = await window.api.call('guide:data');
    root.append(el('h1', `Saisie sur le portail – ${data.reference}`),
      el('p', 'Sur Chorus Pro : Facturation, Frais de justice, onglet « Saisir mémoire ». Les champs suivent l’ordre du formulaire.', 'muted'));
    if (data.warnings.length) {
      const list = el('ul');
      list.append(...data.warnings.map((w) => el('li', w)));
      root.append(el('h2', 'À vérifier'), list);
    }
    data.sections.forEach((section, s) => {
      root.append(el('h2', section.titre));
      section.champs.forEach((champ, i) => {
        const row = el('div', '', 'champ');
        const text = el('div');
        text.append(el('div', champ.portail ? `${champ.label} (${champ.portail})` : champ.label, 'nom'), el('div', champ.value || 'non renseigné', 'valeur'));
        row.append(text);
        if (champ.value) {
          const button = el('button', 'Copier');
          button.type = 'button';
          button.setAttribute('aria-label', `Copier : ${champ.label}, ${section.titre}`);
          button.addEventListener('click', async () => {
            try {
              await window.api.call('guide:copy', s, i);
              row.classList.add('copie');
              button.textContent = 'Copié';
              status.textContent = `${champ.label} copié.`;
            } catch (err) { status.textContent = err.message; }
          });
          row.append(button);
        }
        root.append(row);
      });
    });
    const pieces = el('ul');
    pieces.append(...data.pieces.map((p) => el('li', p)));
    root.append(el('h2', 'Pièces à joindre'), pieces);
  } catch (err) {
    status.textContent = err.message;
  }
})();
