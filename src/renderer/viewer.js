'use strict';

// Lecture d'un PDF page par page : surlignage par lignes ou par zone, commentaires, signets.
async function showViewer(missionId, piece, number = 1) {
  const name = [piece.cote, piece.titre].filter(Boolean).join(' – ');
  const back = () => showMission(missionId, 'pieces');
  layout('missions', h('h1', {}, name), h('p', { role: 'status' }, `Affichage de la page ${number}…`));
  let page;
  let notes;
  try {
    [page, notes] = await Promise.all([call('note:page', piece.id, number), call('note:list', piece.id)]);
  } catch (err) {
    layout('missions', h('h1', {}, name), h('p', {}, button('Retour aux pièces', back)), h('p', { class: 'late' }, err.message));
    return;
  }
  const chosen = new Set();
  let area = null;
  const place = (el, [x, y, w, hh]) => {
    Object.assign(el.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${hh * 100}%` });
    return el;
  };

  const status = h('p', { class: 'muted', role: 'status' }, 'Aucune ligne choisie.');
  const describe = () => { status.textContent = area ? 'Une zone est tracée.' : chosen.size ? `${chosen.size} ligne(s) choisie(s).` : 'Aucune ligne choisie.'; };

  // Un seul arrêt de tabulation pour la page : les flèches passent d'une ligne à l'autre.
  const lines = page.lignes.map((line, i) => {
    const b = place(h('button', { type: 'button', class: 'ligne', 'aria-pressed': 'false', 'aria-label': line.texte, tabindex: i ? '-1' : '0' }), line.zone);
    b.addEventListener('click', () => {
      if (chosen.has(i)) chosen.delete(i);
      else chosen.add(i);
      b.setAttribute('aria-pressed', String(chosen.has(i)));
      describe();
    });
    b.addEventListener('keydown', (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = lines[i + step];
      if (!next) return;
      b.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    });
    return b;
  });

  const image = h('img', { src: `data:image/png;base64,${page.image}`, alt: `Page ${page.number} de ${name}`, draggable: 'false' });
  const marks = notes.filter((n) => !n.ancienne && n.page === page.number)
    .flatMap((n) => n.zones.map((z) => place(h('div', { class: 'marque', 'aria-hidden': 'true' }), z)));
  const drawn = h('div', { class: 'trace', 'aria-hidden': 'true' });
  drawn.hidden = true;
  const sheet = h('div', { class: 'feuille' }, image, marks, h('div', { role: 'group', 'aria-label': 'Lignes de la page : flèches pour passer d’une ligne à l’autre, Entrée pour choisir' }, lines), drawn);

  // Tracé d'une zone à la souris, pour les pages numérisées.
  let start = null;
  const drawing = () => sheet.classList.contains('dessin');
  const point = (e) => {
    const r = image.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  sheet.addEventListener('pointerdown', (e) => {
    if (!drawing()) return;
    e.preventDefault();
    start = point(e);
    sheet.setPointerCapture(e.pointerId);
  });
  sheet.addEventListener('pointermove', (e) => {
    if (!start) return;
    const [x, y] = point(e);
    area = [Math.min(x, start[0]), Math.min(y, start[1]), Math.abs(x - start[0]), Math.abs(y - start[1])];
    drawn.hidden = false;
    place(drawn, area);
  });
  sheet.addEventListener('pointerup', () => {
    start = null;
    if (area && (area[2] < 0.01 || area[3] < 0.005)) {
      area = null;
      drawn.hidden = true;
    }
    describe();
  });
  const draw = button('Tracer une zone à la souris', async () => {
    const on = sheet.classList.toggle('dessin');
    draw.setAttribute('aria-pressed', String(on));
    if (!on) {
      area = null;
      drawn.hidden = true;
      describe();
    }
  });
  draw.setAttribute('aria-pressed', 'false');

  const comment = h('textarea', {});
  const passage = () => [...chosen].sort((a, b) => a - b).map((i) => page.lignes[i].texte).join(' ');
  const zones = () => (area ? [area] : [...chosen].sort((a, b) => a - b).map((i) => page.lignes[i].zone));
  const save = (genre) => async () => {
    await call('note:add', piece.id, { page: page.number, genre, zones: zones(), texte: area ? '' : passage(), commentaire: comment.value });
    await showViewer(missionId, piece, page.number);
    toast(`${genre} enregistré.`);
  };
  const slot = h('div');
  const go = (n) => async () => showViewer(missionId, piece, n);
  const jump = h('input', { type: 'number', min: '1', max: String(page.total), value: String(page.number) });
  const pager = h('form', { class: 'row' },
    page.number > 1 && button('Page précédente', go(page.number - 1)),
    h('label', {}, `Page (sur ${page.total})`, jump),
    h('button', { type: 'submit' }, 'Aller'),
    page.number < page.total && button('Page suivante', go(page.number + 1)));
  pager.addEventListener('submit', guard(async (e) => { e.preventDefault(); await go(Number(jump.value))(); }));

  const exporter = (text, format) => button(text, async () => { if (await call('note:export', piece.id, format)) toast('Relevé exporté. Il n’est pas chiffré.'); });

  ecranDossier(missionId, 'Lecture des pièces', h('h1', {}, name),
    h('p', {}, button('Retour aux pièces', back)),
    pager,
    h('p', { class: 'muted' }, page.lignes.length ? 'Cliquez les lignes à surligner. Le fichier n’est pas modifié : les annotations sont rangées à part.'
      : 'Cette page n’a pas de couche texte (document numérisé) : tracez une zone, ou commentez la page.'),
    h('div', { class: 'visionneuse' }, sheet,
      h('div', { class: 'outils' },
        h('div', { class: 'card' }, status,
          h('label', {}, 'Commentaire', comment),
          h('div', { class: 'row' },
            button('Surligner', save('Surlignage'), 'primary'),
            button('Commenter', save('Commentaire')),
            button('Ajouter un signet', save('Signet')),
            draw,
            button('Relever un extrait', async () => {
              const { fields } = await extractFields(missionId);
              const editor = form(fields, { piece_id: piece.id, page: page.number, texte: passage() }, async (data) => {
                await call('data:save', 'extrait', { ...data, mission_id: missionId });
                slot.replaceChildren();
              });
              slot.replaceChildren(editor);
              editor.querySelector('[name=texte]').focus();
            })),
          slot),
        h('h2', {}, `Annotations de la pièce (${notes.length})`),
        notes.length ? notes.map((n) => h('div', { class: 'card' },
          h('strong', {}, `Page ${n.page} · ${n.genre}`),
          n.ancienne && h('div', { class: 'late' }, 'Faite sur un fichier remplacé depuis : non affichée sur la page.'),
          n.texte && h('div', {}, `« ${n.texte} »`),
          n.commentaire && h('div', { class: 'muted' }, n.commentaire),
          h('div', { class: 'row' },
            button(`Aller à la page ${n.page}`, go(n.page)),
            button('Supprimer', async () => {
              if (!window.confirm('Supprimer cette annotation ?')) return;
              await call('note:remove', n.id);
              await showViewer(missionId, piece, page.number);
            }))))
          : h('p', { class: 'muted' }, 'Aucune annotation.'),
        h('div', { class: 'row' }, exporter('Relevé (Word)', 'docx'), exporter('Relevé (ODT)', 'odt'), exporter('Relevé (PDF)', 'pdf')))));
}

// Étiquettes proposées pour les pièces qui n'en ont pas : rien n'est appliqué sans validation.
function classification(missionId, done) {
  const box = h('div');
  const propose = async () => {
    const found = await call('classer:list', missionId);
    if (!found.length) {
      box.replaceChildren(button('Proposer un classement', propose));
      toast('Aucune proposition : les pièces ont une étiquette, ou rien ne permet de la deviner.');
      return;
    }
    const boxes = found.map(() => h('input', { type: 'checkbox' }));
    box.replaceChildren(h('div', { class: 'card' },
      h('h2', {}, 'Classement proposé'),
      h('p', { class: 'muted' }, 'D’après des mots repérés : vérifiez, puis cochez ce que vous retenez.'),
      h('fieldset', {}, h('legend', {}, `${found.length} proposition(s)`),
        found.map((p, i) => h('label', { class: 'check' }, boxes[i], ` ${p.titre} : ${p.etiquette}, d’après ${p.indice}`))),
      h('div', { class: 'row' },
        button('Appliquer les propositions cochées', async () => {
          const n = await call('classer:apply', missionId, found.filter((p, i) => boxes[i].checked));
          box.replaceChildren(button('Proposer un classement', propose));
          done();
          toast(`${n} pièce(s) classée(s).`);
        }, 'primary'),
        button('Annuler', async () => box.replaceChildren(button('Proposer un classement', propose))))));
    focusStart(box);
  };
  box.replaceChildren(button('Proposer un classement', propose));
  return box;
}
