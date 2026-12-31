'use strict';

const root = document.getElementById('app');
const call = (...args) => window.api.call(...args);
const IDLE_MS = 15 * 60 * 1000;

// ── Outils ─────────────────────────────────────────────
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

let toastTimer;
function toast(message, error = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = error ? 'error' : '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ''; }, 4000);
}

const guard = (fn) => async (event) => {
  if (event) event.preventDefault();
  try { await fn(event); } catch (err) { toast(err.message, true); }
};

const button = (text, fn, cls = '') => h('button', { type: 'button', class: cls, onclick: guard(fn) }, text);
const today = () => new Date().toLocaleDateString('sv-SE');
const frDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

// ── Formulaires ────────────────────────────────────────
// Un champ : [colonne, libellé, type, options]
function input([name, label, type = 'text', options], value) {
  let el;
  if (type === 'textarea' || type === 'large') {
    el = h('textarea', { name, class: type });
    el.value = value ?? '';
  } else if (type === 'select') {
    el = h('select', { name }, options.map((o) => {
      const [v, text] = Array.isArray(o) ? o : [o, o];
      return h('option', { value: v }, text);
    }));
    el.value = value ?? el.options[0]?.value ?? '';
  } else {
    el = h('input', { name, type, min: type === 'number' ? 0 : null });
    el.value = value ?? '';
  }
  if (options === 'required') el.required = true;
  return h('label', {}, label, el);
}

// Brouillons modifiés et non enregistrés : on prévient avant de les perdre.
// Chaque formulaire est suivi séparément : en enregistrer un ne fait pas oublier les autres.
const edited = new Set();
const unsaved = () => [...edited].some((f) => f.isConnected);
const leave = () => {
  if (unsaved() && !window.confirm('Des modifications ne sont pas enregistrées. Les abandonner ?')) return false;
  edited.clear();
  return true;
};

function form(fields, row, onSave, extra = []) {
  const el = h('form', { class: 'card', oninput: () => { edited.add(el); } },
    fields.map((f) => input(f, row[f[0]])),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, 'Enregistrer'), extra));
  for (const [name, , , , onChange] of fields) {
    if (onChange) el.elements[name].addEventListener('change', (e) => onChange(e.target.value, el));
  }
  el.addEventListener('submit', guard(async () => {
    const data = Object.fromEntries(new FormData(el));
    for (const [name, , type] of fields) if (type === 'number' && data[name] !== '') data[name] = Number(data[name]);
    await onSave(data);
    edited.delete(el);
    toast('Enregistré.');
  }));
  return el;
}

// Liste d'éléments avec ajout, modification et suppression.
function collection({ table, parent, fields, title, line, empty, extra, changed, canAdd = true, canRemove = true }) {
  const box = h('div');
  const parentData = parent ? { [parent[0]]: parent[1] } : {};
  async function refresh() {
    const rows = await call('data:list', table, parent?.[1]);
    if (changed) await changed();
    box.replaceChildren(
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), canAdd && button('Ajouter', () => edit({}), 'primary')),
      rows.length ? h('div', {}, rows.map((r) => h('div', { class: 'card row' },
        h('div', { class: 'grow' }, line(r)),
        extra ? extra(r, refresh) : null,
        button('Modifier', () => edit(r)),
        canRemove && button('Supprimer', async () => {
          if (!window.confirm('Supprimer définitivement cet élément ?')) return;
          await call('data:remove', table, r.id);
          await refresh();
        }, 'danger')))) : h('p', { class: 'muted' }, empty),
    );
  }
  async function edit(row) {
    if (!leave()) return;
    const resolved = typeof fields === 'function' ? await fields(row) : fields;
    box.replaceChildren(h('h2', {}, title), form(resolved, row, async (data) => {
      await call('data:save', table, { ...data, ...parentData, id: row.id });
      await refresh();
    }, [button('Annuler', async () => { if (leave()) await refresh(); })]));
  }
  refresh().catch((err) => toast(err.message, true));
  return box;
}

// ── Verrouillage ───────────────────────────────────────
async function showLock() {
  edited.clear();
  const state = await call('session:state');
  const password = h('input', { type: 'password', name: 'password', required: true, autocomplete: 'off' });
  const confirmation = h('input', { type: 'password', name: 'confirmation', required: true, autocomplete: 'off' });
  const el = h('form', { class: 'card lock' },
    h('h1', {}, 'Criminologie Expert'),
    h('p', { class: 'muted' }, state.exists
      ? 'Saisissez votre mot de passe.'
      : `Choisissez un mot de passe d'au moins ${state.minPassword} caractères. Il chiffre vos dossiers : s'il est perdu, ils sont irrécupérables.`),
    h('label', {}, 'Mot de passe', password),
    !state.exists && h('label', {}, 'Confirmation', confirmation),
    h('div', { class: 'row' },
      h('button', { type: 'submit', class: 'primary' }, state.exists ? 'Ouvrir' : 'Créer ma base'),
      button('Restaurer une sauvegarde', async () => {
        if (!password.value) throw new Error('Saisissez d’abord le mot de passe de la sauvegarde.');
        if (state.exists && !window.confirm('Les dossiers actuels seront remplacés (une copie est conservée). Continuer ?')) return;
        if (await call('session:restore', password.value)) {
          await showLock();
          toast('Sauvegarde restaurée.');
        }
      })));
  el.addEventListener('submit', guard(async () => {
    if (!state.exists && password.value !== confirmation.value) throw new Error('Les deux mots de passe diffèrent.');
    await call(state.exists ? 'session:open' : 'session:create', password.value);
    await showHome();
  }));
  root.replaceChildren(el);
  password.focus();
}

// ── Mise en page ───────────────────────────────────────
function layout(active, ...content) {
  const nav = (id, text, fn) => button(text, async () => { if (leave()) await fn(); }, active === id ? 'active' : '');
  root.replaceChildren(
    h('header', {},
      h('strong', {}, 'Criminologie Expert'),
      nav('missions', 'Missions', showHome),
      nav('modeles', 'Grilles et trames', showModels),
      nav('reglages', 'Sécurité', showSettings),
      button('Verrouiller', async () => { if (leave()) await lockNow(); })),
    h('main', {}, content));
  window.scrollTo(0, 0);
}

async function lockNow() {
  await call('session:lock');
  await showLock();
}

// ── Missions ───────────────────────────────────────────
const STATUTS = ['En cours', 'En attente', 'Rendue', 'Archivée'];
const MISSION_FIELDS = [
  ['reference', 'Référence', 'text', 'required'],
  ['titre', 'Objet de la mission', 'text', 'required'],
  ['type', 'Type', 'select', ['Expertise', 'Évaluation', 'Consultation', 'Contre-expertise']],
  ['commanditaire', 'Commanditaire'],
  ['statut', 'Statut', 'select', STATUTS],
  ['date_mission', 'Date de la mission', 'date'],
  ['echeance', 'Échéance', 'date'],
  ['questions', 'Questions posées', 'textarea'],
];

async function showHome() {
  const missions = await call('data:list', 'mission');
  layout('missions',
    h('div', { class: 'row' },
      h('h1', { class: 'grow' }, 'Missions'),
      !missions.length && button('Charger un exemple fictif', async () => { await call('data:demo'); await showHome(); }),
      button('Nouvelle mission', () => layout('missions', h('h1', {}, 'Nouvelle mission'), form(MISSION_FIELDS, {}, async (data) => {
        const m = await call('data:save', 'mission', data);
        await showMission(m.id);
      }, [button('Annuler', async () => { if (leave()) await showHome(); })])), 'primary')),
    missions.length ? missions.map((m) => h('div', { class: 'card row' },
      h('div', { class: 'grow' },
        h('strong', {}, `${m.reference} · ${m.titre}`),
        h('div', { class: 'muted' }, [m.commanditaire, m.statut].filter(Boolean).join(' · ')),
        m.echeance && h('div', { class: m.echeance < today() && m.statut === 'En cours' ? 'late' : 'muted' }, `Échéance : ${frDate(m.echeance)}`)),
      button('Ouvrir', () => showMission(m.id), 'primary'))) : h('p', { class: 'muted' }, 'Aucune mission pour le moment.'));
}

const TABS = [['mission', 'Mission'], ['personne', 'Personne'], ['pieces', 'Pièces'], ['chrono', 'Chronologie'], ['entretiens', 'Entretiens'], ['acte', 'Passage à l’acte'], ['evaluations', 'Évaluation'], ['rapport', 'Rapport'], ['temps', 'Temps passé']];

async function showMission(id, tab = 'mission') {
  const m = await call('data:get', 'mission', id);
  const parent = ['mission_id', id];
  const missionForm = (fields, extra) => form(fields, m, async (data) => {
    await call('data:save', 'mission', { ...data, id });
    Object.assign(m, data);
  }, extra);

  const views = {
    mission: () => missionForm(MISSION_FIELDS, [button('Supprimer la mission', async () => {
      if (!window.confirm('Supprimer définitivement la mission et tout son dossier ?')) return;
      edited.clear();
      await call('data:remove', 'mission', id);
      await showHome();
    }, 'danger')]),

    personne: () => missionForm([
      ['personne_nom', 'Nom et prénom'],
      ['personne_naissance', 'Date de naissance', 'date'],
      ['personne_infos', 'Renseignements utiles', 'large'],
    ]),

    pieces: () => collection({
      table: 'piece', parent, title: 'Pièces reçues', empty: 'Aucune pièce enregistrée.',
      fields: [['cote', 'Cote'], ['titre', 'Intitulé', 'text', 'required'], ['origine', 'Transmise par'], ['date_reception', 'Date de réception', 'date'], ['note', 'Notes de lecture', 'textarea']],
      line: (r) => [h('strong', {}, [r.cote, r.titre].filter(Boolean).join(' – ')), h('div', { class: 'muted' }, [r.origine, frDate(r.date_reception), r.fichier_nom].filter(Boolean).join(' · '))],
      extra: (r, refresh) => [
        button(r.fichier_nom ? 'Remplacer le fichier' : 'Joindre un fichier', async () => { if (await call('piece:attach', r.id)) await refresh(); }),
        r.fichier_nom && button('Exporter', async () => {
          if (await call('piece:export', r.id)) toast('Fichier exporté. La copie n’est pas chiffrée.');
        }),
      ],
    }),

    chrono: () => collection({
      table: 'evenement', parent, title: 'Chronologie des faits', empty: 'Aucun événement enregistré.',
      fields: async () => {
        const pieces = await call('data:list', 'piece', id);
        return [['date', 'Date', 'date', 'required'], ['description', 'Événement', 'textarea'], ['piece_id', 'Pièce source', 'select', [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]]];
      },
      line: (r) => [h('strong', {}, frDate(r.date)), h('div', {}, r.description)],
    }),

    entretiens: () => collection({
      table: 'entretien', parent, title: 'Entretiens', empty: 'Aucun entretien enregistré.',
      fields: async (row) => {
        const trames = row.id ? [] : await call('data:list', 'trame');
        const fields = [['date', 'Date', 'date'], ['personne', 'Personne rencontrée', 'text', 'required'], ['lieu', 'Lieu'], ['duree_min', 'Durée (minutes)', 'number'], ['compte_rendu', 'Compte rendu', 'large']];
        if (trames.length) {
          // Le choix d'une trame remplit le compte rendu s'il est encore vide.
          const fill = (value, el) => {
            const area = el.elements.compte_rendu;
            if (!area.value) area.value = trames.find((t) => String(t.id) === value)?.contenu ?? '';
          };
          fields.splice(4, 0, ['trame', 'Partir d’une trame', 'select', [['', 'Aucune'], ...trames.map((t) => [t.id, t.nom])], fill]);
        }
        return fields;
      },
      line: (r) => [h('strong', {}, r.personne), h('div', { class: 'muted' }, [frDate(r.date), r.lieu, r.duree_min && `${r.duree_min} min`].filter(Boolean).join(' · '))],
    }),

    acte: () => {
      const summary = h('div', { class: 'dimensions' });
      let dimensions = [];
      const update = async () => {
        const [dims, facteurs] = await Promise.all([call('data:list', 'dimension'), call('data:list', 'facteur', id)]);
        dimensions = dims;
        summary.replaceChildren(...dims.map((d) => {
          const group = facteurs.filter((f) => f.dimension_id === d.id);
          return h('section', { class: 'card' },
            h('h2', {}, d.nom),
            h('p', { class: 'muted' }, d.aide || ''),
            group.length ? h('ul', {}, group.map((f) => h('li', {}, `${f.description} (${f.role.toLowerCase()})`))) : h('p', { class: 'muted' }, 'Rien pour le moment.'));
        }));
      };
      const list = collection({
        table: 'facteur', parent, title: 'Éléments ayant permis le passage à l’acte', empty: 'Aucun élément.',
        changed: update,
        fields: async () => {
          const [dims, pieces, entretiens] = await Promise.all([call('data:list', 'dimension'), call('data:list', 'piece', id), call('data:list', 'entretien', id)]);
          return [
            ['dimension_id', 'Dimension', 'select', dims.map((d) => [d.id, d.nom])],
            ['description', 'Élément', 'text', 'required'],
            ['role', 'Rôle', 'select', ['Prédisposant', 'Précipitant', 'Déclenchant', 'Facilitant']],
            ['analyse', 'En quoi il a permis le passage à l’acte', 'textarea'],
            ['piece_id', 'Pièce source', 'select', [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]],
            ['entretien_id', 'Entretien source', 'select', [['', 'Aucun'], ...entretiens.map((e) => [e.id, [e.personne, frDate(e.date)].filter(Boolean).join(' – ')])]],
          ];
        },
        line: (r) => [h('strong', {}, r.description), h('div', { class: 'muted' }, `${dimensions.find((d) => d.id === r.dimension_id)?.nom ?? ''} · ${r.role}`)],
      });
      return h('div', {}, summary, list,
        h('h2', {}, 'Articulation des dimensions'),
        missionForm([['passage_acte', 'Comment les dimensions se combinent', 'large']]));
    },

    evaluations: () => evaluationsView(id),

    rapport: () => h('div', {},
      h('p', { class: 'muted' }, 'Le document Word reprend le dossier, les entretiens (comptes rendus complets) et les évaluations. Relisez-le avant envoi.'),
      missionForm([['contexte', 'Contexte', 'textarea'], ['methodologie', 'Méthodologie', 'textarea'], ['discussion', 'Discussion', 'large'], ['conclusions', 'Conclusions', 'large']]),
      button('Exporter le rapport Word', async () => {
        if (unsaved()) throw new Error('Enregistrez vos modifications avant d’exporter.');
        if (await call('report:export', id)) toast('Rapport exporté. Le fichier Word n’est pas chiffré.');
      }, 'primary')),

    temps: () => {
      const total = h('p', {});
      const update = async () => {
        const min = (await call('data:list', 'temps', id)).reduce((s, r) => s + r.minutes, 0);
        total.textContent = `Total : ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
      };
      const list = collection({
        table: 'temps', parent, title: 'Temps passé', empty: 'Aucun temps saisi.',
        fields: [['date', 'Date', 'date'], ['activite', 'Activité', 'text', 'required'], ['minutes', 'Durée (minutes)', 'number', 'required']],
        line: (r) => { update(); return `${frDate(r.date)} · ${r.activite} · ${r.minutes} min`; },
      });
      update();
      return h('div', {}, list, total);
    },
  };

  layout('missions',
    h('h1', {}, `${m.reference} · ${m.titre}`),
    h('nav', { class: 'tabs', 'aria-label': 'Dossier' }, TABS.map(([key, text]) =>
      button(text, async () => { if (leave()) await showMission(id, key); }, key === tab ? 'active' : ''))),
    views[tab]());
}

// ── Évaluation ─────────────────────────────────────────
function evaluationsView(missionId) {
  const box = h('div');
  async function refresh() {
    const [rows, grilles] = await Promise.all([call('data:list', 'evaluation', missionId), call('data:list', 'grille')]);
    const choice = h('select', { 'aria-label': 'Grille' }, grilles.map((g) => h('option', { value: g.id }, g.nom)));
    box.replaceChildren(
      h('h2', {}, 'Évaluations'),
      grilles.length
        ? h('div', { class: 'card row' }, h('div', { class: 'grow' }, choice), button('Nouvelle évaluation', async () => {
          const ev = await call('data:evaluate', missionId, Number(choice.value), today());
          await open(ev.id);
        }, 'primary'))
        : h('p', { class: 'muted' }, 'Créez d’abord une grille dans « Grilles et trames ».'),
      h('div', {}, rows.map((r) => h('div', { class: 'card row' },
        h('div', { class: 'grow' }, h('strong', {}, r.grille_nom), h('div', { class: 'muted' }, frDate(r.date))),
        button('Ouvrir', () => open(r.id)),
        button('Supprimer', async () => {
          if (!window.confirm('Supprimer définitivement cette évaluation ?')) return;
          await call('data:remove', 'evaluation', r.id);
          await refresh();
        }, 'danger')))));
  }
  async function open(evaluationId) {
    const [ev, cotations, pieces, entretiens] = await Promise.all([
      call('data:get', 'evaluation', evaluationId), call('data:list', 'cotation', evaluationId),
      call('data:list', 'piece', missionId), call('data:list', 'entretien', missionId),
    ]);
    const pieceOptions = [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])];
    const talkOptions = [['', 'Aucun'], ...entretiens.map((e) => [e.id, [e.personne, frDate(e.date)].filter(Boolean).join(' – ')])];
    box.replaceChildren(
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, ev.grille_nom), button('Retour', async () => { if (leave()) await refresh(); })),
      h('p', { class: 'muted' }, 'Aucun score n’est calculé : le jugement reste celui de l’expert. Chaque fiche s’enregistre séparément.'),
      ...cotations.map((c) => h('section', {},
        h('h2', {}, `${c.nature === 'Risque' ? 'Risque' : 'Protection'} : ${c.libelle}`),
        c.aide && h('p', { class: 'muted' }, c.aide),
        form([
          ['niveau', 'Cotation', 'select', ['Non coté', 'Absent', 'Partiellement présent', 'Présent']],
          ['commentaire', 'Éléments observés', 'textarea'],
          ['piece_id', 'Pièce source', 'select', pieceOptions],
          ['entretien_id', 'Entretien source', 'select', talkOptions],
        ], c, (data) => call('data:save', 'cotation', { ...data, id: c.id })))),
      h('h2', {}, 'Synthèse et suivi'),
      form([['date', 'Date', 'date'], ['synthese', 'Synthèse clinique', 'large'], ['plan_suivi', 'Plan de suivi', 'large']], ev,
        (data) => call('data:save', 'evaluation', { ...data, id: ev.id })));
  }
  refresh().catch((err) => toast(err.message, true));
  return box;
}

// ── Grilles et trames ──────────────────────────────────
function showModels() {
  const items = h('div');
  layout('modeles',
    h('h1', {}, 'Grilles et trames'),
    h('p', { class: 'muted' }, 'Ne recopiez pas un outil protégé (HCR-20, LS/CMI…) sans en détenir la licence.'),
    collection({
      table: 'grille', title: 'Grilles d’évaluation', empty: 'Aucune grille.',
      fields: [['nom', 'Nom', 'text', 'required'], ['description', 'Description', 'textarea']],
      line: (r) => [h('strong', {}, r.nom), h('div', { class: 'muted' }, r.description || '')],
      extra: (g) => button('Items', () => items.replaceChildren(collection({
        table: 'item', parent: ['grille_id', g.id], title: `Items de « ${g.nom} »`, empty: 'Aucun item.',
        fields: [['libelle', 'Libellé', 'text', 'required'], ['nature', 'Nature', 'select', ['Risque', 'Protection']], ['aide', 'Aide à la cotation', 'textarea']],
        line: (r) => `${r.nature} · ${r.libelle}`,
      }))),
    }),
    items,
    collection({
      table: 'dimension', title: 'Dimensions du passage à l’acte', empty: '', canAdd: false, canRemove: false,
      fields: [['nom', 'Nom', 'text', 'required'], ['aide', 'Ce qu’elle recouvre', 'textarea']],
      line: (r) => [h('strong', {}, r.nom), h('div', { class: 'muted' }, r.aide || '')],
    }),
    collection({
      table: 'trame', title: 'Trames d’entretien', empty: 'Aucune trame.',
      fields: [['nom', 'Nom', 'text', 'required'], ['contenu', 'Contenu', 'large']],
      line: (r) => h('strong', {}, r.nom),
    }));
}

// ── Sécurité ───────────────────────────────────────────
function showSettings() {
  const field = (name, label) => h('label', {}, label, h('input', { type: 'password', name, required: true }));
  const el = h('form', { class: 'card' },
    field('current', 'Mot de passe actuel'), field('next', 'Nouveau mot de passe'), field('confirmation', 'Confirmation'),
    h('button', { type: 'submit', class: 'primary' }, 'Changer le mot de passe'));
  el.addEventListener('submit', guard(async () => {
    const d = Object.fromEntries(new FormData(el));
    if (d.next !== d.confirmation) throw new Error('Les deux mots de passe diffèrent.');
    await call('session:password', d.current, d.next);
    el.reset();
    toast('Mot de passe changé. Les anciennes sauvegardes gardent l’ancien.');
  }));
  layout('reglages',
    h('h1', {}, 'Sécurité'),
    h('h2', {}, 'Sauvegarde'),
    h('div', { class: 'card' },
      h('p', {}, 'La sauvegarde est chiffrée avec votre mot de passe. Conservez-la sur un autre support.'),
      button('Créer une sauvegarde', async () => { if (await call('session:backup')) toast('Sauvegarde créée.'); }, 'primary')),
    h('h2', {}, 'Mot de passe'), el,
    h('p', { class: 'muted' }, 'Le logiciel se verrouille après 15 minutes sans activité.'));
}

// Verrouillage automatique : les saisies non enregistrées sont abandonnées.
let idle;
function resetIdle() {
  clearTimeout(idle);
  idle = setTimeout(async () => {
    if ((await call('session:state')).open) await lockNow();
  }, IDLE_MS);
}
for (const type of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(type, resetIdle, { passive: true });
resetIdle();
showLock().catch((err) => toast(err.message, true));
