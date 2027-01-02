'use strict';

// Lecture d'un PDF page par page : surlignage par lignes ou par zone, commentaires, signets.
async function showViewer(missionId, piece, number = 1) {
  const name = [piece.cote, piece.titre].filter(Boolean).join(' – ');
  const back = () => showMission(missionId, 'pieces');
  layout('missions', h('h1', {}, name), h('p', { role: 'status' }, `Affichage de la page ${number}…`));
  let page;
  let notes;
  let subjects;
  try {
    [page, notes, subjects] = await Promise.all([call('note:page', piece.id, number), call('note:list', piece.id), call('note:colors')]);
  } catch (err) {
    layout('missions', h('h1', {}, name), h('p', {}, button('Retour aux pièces', back)), h('p', { class: 'late' }, err.message));
    return;
  }
  // Lignes choisies : chacune garde la couleur prise au moment du clic.
  const chosen = new Map();
  let area = null;
  const place = (el, [x, y, w, hh]) => {
    Object.assign(el.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${hh * 100}%` });
    return el;
  };

  const status = h('p', { class: 'muted', role: 'status' }, 'Aucune ligne choisie.');
  let color = localStorage.getItem('surligneur') || 'jaune';
  if (!subjects[color]) color = 'jaune';
  const describe = () => { status.textContent = area ? 'Une zone est tracée.' : chosen.size ? `${chosen.size} ligne(s) choisie(s).` : 'Aucune ligne choisie.'; };
  // Le texte de ce qui est choisi est relevé aussitôt, et reste modifiable avant d'être enregistré.
  const quote = h('textarea', { rows: '6' });
  const picked = (only) => [...chosen.keys()].filter((i) => !only || chosen.get(i) === only).sort((a, b) => a - b);
  const passage = (only) => picked(only).map((i) => page.lignes[i].texte).join(' ');
  const zones = (only) => (area ? [area] : picked(only).map((i) => page.lignes[i].zone));
  // Les lignes voisines d'une même colonne sont relues d'un seul tenant.
  const blocks = (indices) => indices.map((i) => page.lignes[i].zone).sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .reduce((found, [x, y, w, hh]) => {
      const block = found.find((k) => Math.min(x + w, k[2]) - Math.max(x, k[0]) > Math.min(w, k[2] - k[0]) / 2 && y - k[3] < hh && k[1] - (y + hh) < hh);
      if (block) block.splice(0, 4, Math.min(block[0], x), Math.min(block[1], y), Math.max(block[2], x + w), Math.max(block[3], y + hh));
      else found.push([x, y, x + w, y + hh]);
      return found;
    }, [])
    .map(([x, y, r, b]) => [Math.max(0, x - 0.004), Math.max(0, y - 0.002), Math.min(1, r + 0.004) - Math.max(0, x - 0.004), Math.min(1, b + 0.002) - Math.max(0, y - 0.002)]);
  const recognize = async (list) => {
    const texts = [];
    for (const zone of list) texts.push(await call('note:zone-text', piece.id, page.number, zone));
    // Les mots coupés en fin de ligne sont recollés.
    return texts.join('\n').replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2').replace(/\s*\n\s*/g, ' ').trim();
  };
  // Sur un document numérisé, la couche texte du fichier vient d'une reconnaissance faite ailleurs :
  // le passage choisi est relu sur l'image. Un PDF d'origine numérique garde son texte, exact.
  let reading = 0;
  let pending = Promise.resolve();
  let timer = null;
  const collect = () => {
    const turn = ++reading;
    clearTimeout(timer);
    // Les lignes du fichier dont le milieu est dans la zone tracée.
    let within = [];
    if (area) {
      const [x, y, w, hh] = area;
      within = page.lignes.filter(({ zone: [a, b, c, d] }) => a + c / 2 >= x && a + c / 2 <= x + w && b + d / 2 >= y && b + d / 2 <= y + hh);
    }
    const layer = area ? within.map((l) => l.texte).join(' ') : passage();
    const list = area ? [area] : blocks(picked());
    quote.value = page.scan || !layer ? '' : layer;
    if (!list.length || (!page.scan && layer)) {
      pending = Promise.resolve();
      return;
    }
    status.textContent = 'Lecture du passage…';
    // Un court délai : plusieurs lignes cliquées à la suite ne font qu'une lecture.
    pending = new Promise((done) => {
      timer = setTimeout(async () => {
        try {
          const found = await recognize(list);
          if (turn === reading) {
            if (!quote.value) quote.value = found || layer;
            status.textContent = found ? 'Texte relevé sur l’image : relisez-le avant de vous en servir.' : 'Aucun texte reconnu.';
          }
        } catch (err) {
          if (turn === reading) {
            quote.value ||= layer;
            status.textContent = err.message;
          }
        }
        done();
      }, area ? 0 : 900);
    });
  };

  // Un seul arrêt de tabulation pour la page : les flèches passent d'une ligne à l'autre.
  const lines = page.lignes.map((line, i) => {
    const b = place(h('button', { type: 'button', class: 'ligne', 'aria-pressed': 'false', 'aria-label': line.texte, tabindex: i ? '-1' : '0' }), line.zone);
    b.addEventListener('click', () => {
      if (dragged) return;
      // Un second clic retire la ligne ; avec un autre surligneur, il change sa couleur.
      if (chosen.get(i) === color) chosen.delete(i);
      else {
        chosen.set(i, color);
        b.dataset.couleur = color;
      }
      b.setAttribute('aria-pressed', String(chosen.has(i)));
      describe();
      collect();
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

  const image = h('img', { src: `data:image/jpeg;base64,${page.image}`, alt: `Page ${page.number} de ${name}`, draggable: 'false' });
  const marks = notes.filter((n) => !n.ancienne && n.page === page.number)
    .flatMap((n) => n.zones.map((z) => place(h('div', { class: `marque ${n.couleur || 'jaune'}`, 'aria-hidden': 'true' }), z)));
  const drawn = h('div', { class: 'trace', 'aria-hidden': 'true' });
  drawn.hidden = true;
  const sheet = h('div', { class: 'feuille' }, image, marks, h('div', { role: 'group', 'aria-label': 'Lignes de la page : flèches pour passer d’une ligne à l’autre, Entrée pour choisir' }, lines), drawn);

  // Glisser sur l'image trace une zone ; un simple clic choisit une ligne.
  let start = null;
  let dragged = false;
  const point = (e) => {
    const r = image.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  sheet.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    start = { at: point(e), x: e.clientX, y: e.clientY };
    dragged = false;
  });
  sheet.addEventListener('pointermove', (e) => {
    if (!start) return;
    if (!dragged) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
      dragged = true;
      sheet.setPointerCapture(e.pointerId);
    }
    const [x, y] = point(e);
    area = [Math.min(x, start.at[0]), Math.min(y, start.at[1]), Math.abs(x - start.at[0]), Math.abs(y - start.at[1])];
    drawn.hidden = false;
    place(drawn, area);
  });
  sheet.addEventListener('pointerup', () => {
    const traced = start && dragged;
    if (start && !dragged) {
      // Un clic efface la zone précédente.
      area = null;
      drawn.hidden = true;
    }
    start = null;
    describe();
    if (traced) collect();
  });

  const { frame, bar: zoomBar } = zoomable(sheet);
  // Choix du surligneur ; les sujets se renomment pour classer les passages.
  const recolor = (value) => {
    color = value;
    localStorage.setItem('surligneur', value);
    sheet.dataset.couleur = value;
  };
  sheet.dataset.couleur = color;
  const palette = h('fieldset', { class: 'palette' }, h('legend', {}, 'Surligneur (sujet)'), Object.entries(subjects).map(([key, label]) => {
    const radio = h('input', { type: 'radio', name: 'couleur', value: key, checked: key === color, 'data-outil': 'oui' });
    radio.addEventListener('change', () => recolor(key));
    return h('label', { class: 'check' }, radio, h('span', { class: `pastille ${key}` }, label));
  }));
  const renamer = h('details', {}, h('summary', {}, 'Renommer les sujets'),
    form(Object.entries(subjects).map(([key, label]) => [key, `Sujet du surligneur ${key}`, 'text']), subjects, async (data) => {
      await call('note:set-colors', data);
      await showViewer(missionId, piece, page.number);
    }));

  const comment = h('textarea', {});
  
  const save = (genre) => async () => {
    // Des lignes de couleurs différentes font une annotation par couleur.
    await pending;
    const colours = genre === 'Surlignage' && !area ? [...new Set(chosen.values())] : [];
    if (colours.length > 1) {
      for (const [n, own] of colours.entries()) {
        await call('note:add', piece.id, { page: page.number, genre, zones: zones(own), texte: page.scan ? await recognize(blocks(picked(own))) : passage(own), commentaire: n ? '' : comment.value, couleur: own });
      }
    } else await call('note:add', piece.id, { page: page.number, genre, zones: zones(), texte: quote.value, commentaire: comment.value, couleur: colours[0] || color });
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

  // Le document à gauche ; à droite, ce qu'on en fait, toujours à portée.
  ecranDossier(missionId, 'Lecture des pièces', h('div', { class: 'lecture' },
    h('div', { class: 'titre-lecture' }, button('Retour aux pièces', back, 'retour'), h('h1', {}, name)),
    h('p', { class: 'conseil' }, page.lignes.length ? 'Choisissez un surligneur, puis cliquez des lignes ou glissez la souris pour tracer une zone, et « Surligner ». Le fichier n’est pas modifié : les annotations sont rangées à part.'
      : 'Page numérisée : glissez la souris sur l’image pour tracer une zone, son texte est relevé. Tracez une seule colonne à la fois.'),
    h('div', { class: 'barre-doc', role: 'group', 'aria-label': 'Se déplacer dans le document' }, pager, zoomBar),
    h('div', { class: 'visionneuse' }, frame,
      h('div', { class: 'outils' },
        h('div', { class: 'card actions-doc' }, h('h2', {}, 'Agir sur le document'), status, palette, renamer,
          h('div', { class: 'gestes' },
            button('Surligner', save('Surlignage'), 'primary'),
            button('Relever un extrait', async () => {
              await pending;
              const { fields } = await extractFields(missionId);
              const editor = form(fields, { piece_id: piece.id, page: page.number, texte: quote.value }, async (data) => {
                await call('data:save', 'extrait', { ...data, mission_id: missionId });
                slot.replaceChildren();
              }, [button('Annuler', async () => { if (leave()) slot.replaceChildren(); })]);
              slot.replaceChildren(editor);
              editor.querySelector('[name=texte]').focus();
              editor.scrollIntoView({ block: 'nearest' });
            }, 'primary'),
            button('Commenter', save('Commentaire')),
            button('Ajouter un signet', save('Signet'))),
          h('label', {}, 'Texte relevé', quote),
          h('label', {}, 'Commentaire', comment),
          slot),
        h('h2', {}, `Annotations de la pièce (${notes.length})`),
        notes.length ? notes.map((n) => h('div', { class: `card annotation ${n.genre === 'Surlignage' ? n.couleur || 'jaune' : ''}` },
          h('strong', {}, `Page ${n.page} · ${n.genre}`),
          n.genre === 'Surlignage' && h('div', {}, h('span', { class: `pastille ${n.couleur || 'jaune'}` }, subjects[n.couleur || 'jaune'])),
          n.ancienne && h('div', { class: 'late' }, 'Faite sur un fichier remplacé depuis : non affichée sur la page.'),
          n.texte && h('blockquote', {}, `« ${n.texte} »`),
          n.commentaire && h('div', { class: 'muted' }, n.commentaire),
          h('div', { class: 'row' },
            button(`Aller à la page ${n.page}`, go(n.page)),
            button('Supprimer', async () => {
              if (!window.confirm('Supprimer cette annotation ?')) return;
              await call('note:remove', n.id);
              await showViewer(missionId, piece, page.number);
            }, 'danger'))))
          : h('p', { class: 'vide' }, 'Aucune annotation.'),
        h('div', { class: 'row', role: 'group', 'aria-label': 'Exporter le relevé' }, exporter('Relevé (Word)', 'docx'), exporter('Relevé (ODT)', 'odt'), exporter('Relevé (PDF)', 'pdf'))))));
}

// Zoom : l'image s'agrandit dans son cadre, qui défile.
function zoomable(sheet, label = 'Image de la page') {
  const frame = h('div', { class: 'cadre', tabindex: '0', role: 'region', 'aria-label': label }, sheet);
  let zoom = 100;
  const level = h('span', { role: 'status' }, '100 %');
  const setZoom = (value) => {
    const next = Math.min(400, Math.max(50, value));
    const ratio = next / zoom;
    zoom = next;
    sheet.style.width = `${zoom}%`;
    level.textContent = `${zoom} %`;
    frame.scrollLeft = (frame.scrollLeft + frame.clientWidth / 2) * ratio - frame.clientWidth / 2;
    frame.scrollTop = (frame.scrollTop + frame.clientHeight / 2) * ratio - frame.clientHeight / 2;
  };
  frame.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom + (e.deltaY < 0 ? 25 : -25));
  }, { passive: false });
  const bar = h('div', { class: 'row zoom' },
    button('Zoom −', () => setZoom(zoom - 25)), level, button('Zoom +', () => setZoom(zoom + 25)),
    button('Ajuster à la largeur', () => setZoom(100)));
  return { frame, bar };
}

// La page numérisée à côté de son texte, dessinée quand elle arrive à l'écran. On la déplace à la souris.
function pageImage(pieceId, number) {
  const sheet = h('div', { class: 'feuille' }, h('p', { class: 'muted' }, 'Image en préparation…'));
  const { frame, bar } = zoomable(sheet, `Image de la page ${number}`);
  let from = null;
  frame.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target === frame) return;
    e.preventDefault();
    frame.setPointerCapture(e.pointerId);
    from = [e.clientX + frame.scrollLeft, e.clientY + frame.scrollTop];
  });
  frame.addEventListener('pointermove', (e) => {
    if (!from) return;
    frame.scrollLeft = from[0] - e.clientX;
    frame.scrollTop = from[1] - e.clientY;
  });
  frame.addEventListener('pointerup', () => { from = null; });
  const box = h('div', { class: 'image-page' }, bar, frame);
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    seen.disconnect();
    call('note:page', pieceId, number)
      .then((shown) => sheet.replaceChildren(h('img', { src: `data:image/jpeg;base64,${shown.image}`, alt: `Page ${number} numérisée`, draggable: 'false' })))
      .catch(() => sheet.replaceChildren(h('p', { class: 'muted' }, 'Image indisponible.')));
  }, { rootMargin: '300px' });
  seen.observe(box);
  return box;
}

// Étiquettes proposées pour les pièces qui n'en ont pas : rien n'est appliqué sans validation.
function classification(missionId, done) {
  const box = h('div');
  const propose = async () => {
    const found = await call('classer:list', missionId);
    if (!found.length) {
      box.replaceChildren(button('Proposer des étiquettes', propose));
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
          box.replaceChildren(button('Proposer des étiquettes', propose));
          done();
          toast(`${n} pièce(s) classée(s).`);
        }, 'primary'),
        button('Annuler', async () => box.replaceChildren(button('Proposer des étiquettes', propose))))));
    focusStart(box);
  };
  box.replaceChildren(button('Proposer des étiquettes', propose));
  return box;
}
