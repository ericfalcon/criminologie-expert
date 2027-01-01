'use strict';

// Anciennes versions d'une pièce, rapports figés, et comparaison ligne à ligne.
function textDiff(missionId, title, result, back, notes = []) {
  const sign = { '+': 'Ajouté : ', '-': 'Retiré : ' };
  ecranDossier(missionId, 'Analyse', h('h1', {}, title),
    h('div', { class: 'row' }, button('Retour', back)),
    h('p', {}, `${result.ajoutees} ligne(s) ajoutée(s), ${result.retirees} ligne(s) retirée(s).`),
    [...notes, result.approximate && 'Le texte est trop long pour un alignement exact : seules les lignes disparues ou apparues sont listées.',
      result.tronque && 'La liste des différences est coupée : il y en a davantage.'].filter(Boolean).map((n) => h('p', { class: 'late' }, n)),
    result.lignes.length ? h('div', { class: 'diff' }, result.lignes.map((l) => (l.type === '+' ? h('ins', {}, sign['+'], l.texte)
      : l.type === '-' ? h('del', {}, sign['-'], l.texte)
        : h('p', { class: l.type === '…' ? 'muted' : '' }, l.texte))))
      : h('p', { class: 'muted' }, 'Aucune différence de texte.'));
}

async function showVersions(missionId, piece) {
  const rows = await call('version:list', piece.id);
  const name = [piece.cote, piece.titre].filter(Boolean).join(' – ');
  const back = () => showMission(missionId, 'pieces');
  const again = () => showVersions(missionId, { ...piece });
  const compare = async (v) => {
    const r = await call('version:compare', v.id, null);
    textDiff(missionId, `Version ${v.numero} comparée au fichier actuel – ${name}`, r, again, [
      r.memeFichier && 'Les deux fichiers sont identiques.',
      !r.lisible && 'Le texte d’au moins un des deux fichiers n’a pas été lu : la comparaison n’a pas de sens.',
      r.lisible && !r.complet && 'Le texte d’au moins un des deux fichiers est incomplet : des différences peuvent manquer ou être trompeuses.',
    ]);
  };
  ecranDossier(missionId, 'Lecture des pièces', h('div', { class: 'titre-lecture' }, button('Retour aux pièces', back, 'retour'), h('h1', {}, `Versions précédentes – ${name}`)),
    h('p', { class: 'muted' }, 'Quand vous remplacez le fichier d’une pièce, l’ancien est gardé ici, chiffré comme le reste.'),
    rows.length ? rows.map((v) => h('div', { class: 'card' },
      h('strong', {}, `Version ${v.numero} : ${v.fichier_nom}`),
      h('div', { class: 'muted' }, `Remplacée le ${new Date(v.remplacee_le).toLocaleString('fr-FR')}`),
      h('code', {}, `SHA-256 : ${v.empreinte}`),
      h('div', { class: 'row' },
        button('Comparer au fichier actuel', () => compare(v), 'tonal'),
        button('Exporter cette version', async () => { if (await call('version:export', v.id)) toast('Fichier exporté. La copie n’est pas chiffrée.'); }),
        button('Supprimer cette version', async () => {
          if (!window.confirm('Supprimer définitivement cette ancienne version ?')) return;
          await call('version:forget', v.id);
          await again();
        }, 'danger'))))
      : h('p', { class: 'muted' }, 'Aucune version précédente.'));
}

function frozenReports(missionId) {
  const box = h('div');
  const draw = async () => {
    const rows = await call('frozen:list', missionId);
    const name = h('input', { type: 'text', list: 'noms-version' });
    const label = (v) => `${v.nom} (${new Date(v.date).toLocaleString('fr-FR')})`;
    const compare = async (v, other) => {
      if (unsaved()) throw new Error('Enregistrez vos modifications avant de comparer.');
      const r = await call('frozen:compare', v.id, other?.id ?? null);
      textDiff(missionId, `${label(v)} comparé à ${other ? label(other) : 'l’état actuel du rapport'}`, r, () => showMission(missionId, 'rapport'));
    };
    box.replaceChildren(h('div', { class: 'card' },
      h('h2', {}, 'Versions figées du rapport'),
      h('p', { class: 'muted' }, 'Figer garde le rapport tel qu’il est aujourd’hui : il reste exportable et comparable, même si le dossier change ensuite.'),
      h('label', {}, 'Nom de la version', name),
      h('datalist', { id: 'noms-version' }, ['Prérapport', 'Note de synthèse', 'Rapport définitif'].map((n) => h('option', { value: n }))),
      button('Figer le rapport actuel', async () => {
        if (unsaved()) throw new Error('Enregistrez vos modifications avant de figer.');
        await call('frozen:create', missionId, name.value);
        await draw();
        toast('Version figée.');
      }),
      rows.map((v, i) => h('div', { class: 'card' },
        h('h3', {}, label(v)),
        h('div', { class: 'row' },
          button('Comparer à l’état actuel', () => compare(v)),
          rows[i + 1] && button('Comparer à la précédente', () => compare(rows[i + 1], v)),
          button('Word', async () => { if (await call('frozen:export', v.id, 'docx')) toast('Version exportée. Le fichier n’est pas chiffré.'); }),
          button('ODT', async () => { if (await call('frozen:export', v.id, 'odt')) toast('Version exportée. Le fichier n’est pas chiffré.'); }),
          button('PDF', async () => { if (await call('frozen:export', v.id, 'pdf')) toast('Version exportée. Le fichier n’est pas chiffré.'); }),
          button('Supprimer', async () => {
            if (!window.confirm('Supprimer définitivement cette version figée ?')) return;
            await call('frozen:forget', v.id);
            await draw();
          }))))));
  };
  draw().catch((err) => toast(err.message, true));
  return box;
}
