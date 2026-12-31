'use strict';

const root = document.getElementById('app');
const call = (...args) => window.api.call(...args);
const { TYPES, typeDe } = window.Missions;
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
  el.setAttribute('role', error ? 'alert' : 'status');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ''; }, error ? 15000 : 6000);
}

const guard = (fn) => async (event) => {
  if (event) event.preventDefault();
  try { await fn(event); } catch (err) { toast(err.message, true); }
};

const button = (text, fn, cls = '') => h('button', { type: 'button', class: cls, onclick: guard(fn) }, text);
const today = () => new Date().toLocaleDateString('sv-SE');
const frDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

function focusStart(container) {
  const target = container.querySelector('input, select, textarea') || container.querySelector('h1, h2');
  if (!target) return;
  if (/^H/.test(target.tagName)) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

let described = 0;
// Relie les boutons d'une fiche à son intitulé : « Supprimer » est annoncé avec ce qu'il supprime.
function describeCard(card) {
  const text = card.querySelector('.grow');
  if (!text) return card;
  text.id = `fiche-${++described}`;
  for (const b of card.querySelectorAll('button')) b.setAttribute('aria-describedby', text.id);
  return card;
}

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
    el = h('input', { name, type, min: type === 'number' ? 0 : null, step: type === 'number' ? 'any' : null });
    el.value = value ?? '';
  }
  if (options === 'required') el.required = true;
  return h('label', {}, label, el.required && h('span', { 'aria-hidden': 'true' }, ' (obligatoire)'), el);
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
  const el = h('form', { class: 'card', oninput: (e) => { if (!e.target.dataset.outil) edited.add(el); } },
    fields.map((f) => [input(f, row[f[0]]), (f[2] === 'textarea' || f[2] === 'large') && snippetPicker(f)]),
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
      rows.length ? h('div', {}, rows.map((r) => describeCard(h('div', { class: 'card row' },
        h('div', { class: 'grow' }, line(r)),
        extra ? extra(r, refresh) : null,
        button('Modifier', () => edit(r)),
        canRemove && button('Supprimer', async () => {
          if (!window.confirm('Supprimer définitivement cet élément ?')) return;
          await call('data:remove', table, r.id);
          await refresh();
          focusStart(box);
        }, 'danger'))))) : h('p', { class: 'muted' }, empty),
    );
  }
  async function edit(row) {
    if (!leave()) return;
    const resolved = typeof fields === 'function' ? await fields(row) : fields;
    box.replaceChildren(h('h2', {}, title), form(resolved, row, async (data) => {
      await call('data:save', table, { ...data, ...parentData, id: row.id });
      await refresh();
      focusStart(box);
    }, [button('Annuler', async () => { if (leave()) { await refresh(); focusStart(box); } })]));
    focusStart(box.querySelector('form'));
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
  document.title = 'Verrouillé – Criminologie Expert';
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
  root.replaceChildren(h('main', {}, el));
  password.focus();
}

// ── Mise en page ───────────────────────────────────────
function layout(active, ...content) {
  const nav = (id, text, fn) => {
    const b = button(text, async () => { if (leave()) await fn(); }, active === id ? 'active' : '');
    if (active === id) b.setAttribute('aria-current', 'page');
    return b;
  };
  const main = h('main', { id: 'contenu', tabindex: '-1' }, content);
  root.replaceChildren(
    h('button', { type: 'button', class: 'skip', onclick: () => main.focus() }, 'Aller au contenu'),
    h('header', {},
      h('strong', {}, 'Criminologie Expert'),
      h('nav', { 'aria-label': 'Menu principal' },
      nav('missions', 'Missions', () => showHome()),
      nav('recherche', 'Recherche', showSearch),
      nav('contacts', 'Commanditaires', showContacts),
      nav('modeles', 'Grilles et trames', showModels),
      nav('rapports', 'Modèles de rapport', showReportModels),
      nav('reglages', 'Sécurité', showSettings),
      button('Verrouiller', async () => { if (leave()) await lockNow(); }))),
    main);
  window.scrollTo(0, 0);
  const heading = main.querySelector('h1');
  if (heading) {
    document.title = `${heading.textContent} – Criminologie Expert`;
    heading.tabIndex = -1;
    heading.focus();
  }
}

async function lockNow() {
  const warning = await call('session:lock');
  await showLock();
  if (warning) toast(warning, true);
}

// ── Missions ───────────────────────────────────────────
const STATUTS = ['En cours', 'En attente', 'Rendue', 'Archivée'];
async function missionFields() {
  const contacts = await call('data:list', 'contact');
  return [
    ['reference', 'Référence', 'text', 'required'],
    ['titre', 'Objet de la mission', 'text', 'required'],
    ['type', 'Type de mission', 'select', TYPES.map((t) => [t.nom, `${t.nom} : ${t.description}`])],
    ['contact_id', 'Commanditaire (annuaire)', 'select', [['', 'Aucun'], ...contacts.map((c) => [c.id, [c.nom, c.qualite].filter(Boolean).join(', ')])]],
    ['commanditaire', 'Commanditaire hors annuaire'],
    ['statut', 'Statut', 'select', STATUTS],
    ['date_mission', 'Date de la mission', 'date'],
    ['echeance', 'Échéance', 'date'],
    ['taux_horaire', 'Taux horaire (€)', 'number'],
    ['questions', 'Demande et questions posées', 'textarea'],
  ];
}

async function showHome(filter = '') {
  const [missions, contacts, fields, reviews, backup] = await Promise.all([call('data:list', 'mission'), call('data:list', 'contact'), missionFields(), call('data:reviews'), call('backup:state')]);
  const who = (m) => contacts.find((c) => c.id === m.contact_id)?.nom || m.commanditaire;
  const closed = (m) => m.statut === 'Rendue' || m.statut === 'Archivée';
  const upcoming = missions.filter((m) => m.echeance && !closed(m)).slice(0, 3);
  const shown = missions.filter((m) => !filter || typeDe(m.type).nom === filter);
  const select = h('select', { 'aria-label': 'Filtrer par type' }, h('option', { value: '' }, 'Tous les types'), TYPES.map((t) => h('option', { value: t.nom }, t.nom)));
  select.value = filter;
  select.addEventListener('change', guard(() => showHome(select.value)));

  layout('missions',
    h('div', { class: 'row' },
      h('h1', { class: 'grow' }, 'Missions'),
      !missions.length && button('Charger l’exemple (affaire Papin, 1933)', async () => { await call('data:demo'); await showHome(); }),
      button('Nouvelle mission', () => layout('missions', h('h1', {}, 'Nouvelle mission'), form(fields, {}, async (data) => {
        const m = await call('data:save', 'mission', data);
        await showMission(m.id);
      }, [button('Annuler', async () => { if (leave()) await showHome(); })])), 'primary')),
    (!backup.folder || backup.missing) && h('div', { class: 'card row' },
      h('span', { class: 'grow late' }, backup.missing ? 'Le dossier de sauvegarde est introuvable.' : 'La sauvegarde automatique n’est pas activée.'),
      button('Régler la sauvegarde', showSettings)),
    upcoming.length > 0 && h('div', { class: 'card' },
      h('strong', {}, 'Prochaines échéances'),
      upcoming.map((m) => h('div', { class: m.echeance < today() ? 'late' : '' }, `${frDate(m.echeance)} · ${m.reference} · ${m.titre}`))),
    reviews.length > 0 && h('div', { class: 'card' },
      h('strong', {}, 'Réévaluations à prévoir'),
      reviews.slice(0, 5).map((r) => h('div', { class: 'row' },
        h('span', { class: r.prochaine <= today() ? 'grow late' : 'grow' }, `${frDate(r.prochaine)}${r.prochaine <= today() ? ' (à faire)' : ''} · ${r.reference} · ${r.grille_nom}`),
        button('Voir', () => showMission(r.mission_id, 'evaluations'))))),
    missions.length > 0 && h('div', { class: 'filter' }, select),
    shown.length ? shown.map((m) => describeCard(h('div', { class: 'card row' },
      h('div', { class: 'grow' },
        h('strong', {}, `${m.reference} · ${m.titre}`),
        h('div', { class: 'muted' }, [typeDe(m.type).nom, who(m), m.statut].filter(Boolean).join(' · ')),
        m.echeance && h('div', { class: m.echeance < today() && !closed(m) ? 'late' : 'muted' }, `Échéance : ${frDate(m.echeance)}`)),
      button('Ouvrir', () => showMission(m.id), 'primary')))) : h('p', { class: 'muted' }, 'Aucune mission pour le moment.'));
}

// ── Commanditaires ─────────────────────────────────────
function showContacts() {
  layout('contacts',
    h('h1', {}, 'Commanditaires'),
    collection({
      table: 'contact', title: 'Annuaire', empty: 'Aucun commanditaire.',
      fields: [['nom', 'Nom ou raison sociale', 'text', 'required'], ['qualite', 'Qualité', 'select', ['Avocat', 'Particulier', 'Entreprise', 'Association', 'Collectivité', 'Juridiction', 'Autre']], ['email', 'Courriel', 'email'], ['telephone', 'Téléphone', 'tel'], ['adresse', 'Adresse', 'textarea'], ['note', 'Notes', 'textarea']],
      line: (r) => [h('strong', {}, r.nom), h('div', { class: 'muted' }, [r.qualite, r.email, r.telephone].filter(Boolean).join(' · '))],
    }));
}

const TABS = { relations: 'Relations', mission: 'Mission', personne: 'Personne', pieces: 'Pièces', chrono: 'Chronologie', entretiens: 'Entretiens', acte: 'Passage à l’acte', evaluations: 'Évaluation', constats: 'Constats', seances: 'Séances', rapport: 'Rapport', temps: 'Temps et honoraires' };
const CATEGORIES = ['Incohérence', 'Lacune ou acte non réalisé', 'Piste à explorer', 'Remarque de méthode', 'Vulnérabilité ou risque', 'Besoin de protection', 'Objectif de suivi', 'Résultat d’étude'];

async function showMission(id, tab = 'mission') {
  const m = await call('data:get', 'mission', id);
  const parent = ['mission_id', id];
  const tabs = ['mission', ...typeDe(m.type).onglets, 'rapport', 'temps'];
  if (!tabs.includes(tab)) tab = 'mission';
  const fields = await missionFields();
  const missionForm = (list, extra) => form(list, m, async (data) => {
    const typeChanged = data.type !== undefined && data.type !== m.type;
    await call('data:save', 'mission', { ...data, id });
    Object.assign(m, data);
    if (typeChanged) await showMission(id); // les onglets dépendent du type
  }, extra);

  const views = {
    mission: () => missionForm(fields, [button('Supprimer la mission', async () => {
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

    chrono: () => {
      const frise = h('div');
      const list = collection({
      changed: async () => frise.replaceChildren(...timeline(await call('data:list', 'evenement', id))),
      table: 'evenement', parent, title: 'Chronologie des faits', empty: 'Aucun événement enregistré.',
      fields: async () => {
        const pieces = await call('data:list', 'piece', id);
        return [['date', 'Date', 'date', 'required'], ['heure', 'Heure (si connue)', 'time'], ['description', 'Événement', 'textarea', 'required'], ['piece_id', 'Pièce source', 'select', [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]]];
      },
      line: (r) => [h('strong', {}, [frDate(r.date), r.heure].filter(Boolean).join(' à ')), h('div', {}, r.description)],
      });
      return h('div', {}, frise, list);
    },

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

    constats: () => collection({
      table: 'constat', parent, title: 'Constats et recommandations', empty: 'Aucun constat.',
      fields: async () => {
        const pieces = await call('data:list', 'piece', id);
        return [['categorie', 'Catégorie', 'select', CATEGORIES], ['description', 'Constat', 'textarea'], ['priorite', 'Priorité', 'select', ['Haute', 'Moyenne', 'Basse']], ['recommandation', 'Recommandation ou suite à donner', 'textarea'], ['piece_id', 'Pièce source', 'select', [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]]];
      },
      line: (r) => [h('strong', {}, `${r.categorie} · ${r.priorite}`), h('div', {}, r.description)],
    }),

    seances: () => collection({
      table: 'seance', parent, title: 'Séances', empty: 'Aucune séance.',
      fields: [['intitule', 'Intitulé', 'text', 'required'], ['date', 'Date', 'date'], ['public', 'Public'], ['participants', 'Nombre de participants', 'number'], ['duree_min', 'Durée (minutes)', 'number'], ['objectifs', 'Objectifs', 'textarea'], ['contenu', 'Contenu', 'large'], ['bilan', 'Bilan', 'textarea']],
      line: (r) => [h('strong', {}, r.intitule), h('div', { class: 'muted' }, [frDate(r.date), r.public, r.duree_min && `${r.duree_min} min`].filter(Boolean).join(' · '))],
    }),

    relations: () => relationsView(id),

    evaluations: () => evaluationsView(id),

    rapport: () => h('div', {},
      h('p', { class: 'muted' }, `Plan adapté au type « ${typeDe(m.type).nom} ». Le document Word reprend le contenu du dossier, comptes rendus d’entretien complets compris. Relisez-le avant envoi.`),
      missionForm([['contexte', 'Contexte', 'textarea'], ['methodologie', 'Méthodologie', 'textarea'], ['discussion', 'Discussion', 'large'], ['conclusions', 'Conclusions', 'large']]),
      button('Exporter le rapport Word', async () => {
        if (unsaved()) throw new Error('Enregistrez vos modifications avant d’exporter.');
        if (await call('report:export', id)) toast('Rapport exporté. Le fichier Word n’est pas chiffré.');
      }, 'primary'),
      h('div', { class: 'card' },
        h('label', {}, 'Filigrane du PDF (laisser vide pour aucun)', h('input', { type: 'text', id: 'filigrane', value: 'Confidentiel' })),
        button('Exporter le rapport PDF', async () => {
          if (unsaved()) throw new Error('Enregistrez vos modifications avant d’exporter.');
          if (await call('report:pdf', id, document.getElementById('filigrane').value)) toast('PDF exporté. Il n’est ni chiffré ni protégé par mot de passe.');
        }, 'primary'))),

    temps: () => {
      const total = h('p', {});
      const update = async () => {
        const min = (await call('data:list', 'temps', id)).reduce((s, r) => s + r.minutes, 0);
        const amount = m.taux_horaire ? ` · honoraires indicatifs : ${(min / 60 * m.taux_horaire).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })}` : '';
        total.textContent = `Total : ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}${amount}`;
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

  // Le focus reste sur l'onglet choisi, pour parcourir le dossier au clavier.
  queueMicrotask(() => root.querySelector('.tabs [aria-current]')?.focus());
  layout('missions',
    h('h1', {}, `${m.reference} · ${m.titre}`),
    h('p', { class: 'muted' }, typeDe(m.type).nom),
    h('nav', { class: 'tabs', 'aria-label': 'Dossier' }, tabs.map((key) => {
      const b = button(TABS[key], async () => { if (leave()) await showMission(id, key); }, key === tab ? 'active' : '');
      if (key === tab) b.setAttribute('aria-current', 'page');
      return b;
    })),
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
      h('div', {}, rows.map((r) => describeCard(h('div', { class: 'card row' },
        h('div', { class: 'grow' }, h('strong', {}, r.grille_nom), h('div', { class: 'muted' }, frDate(r.date))),
        button('Ouvrir', () => open(r.id)),
        button('Supprimer', async () => {
          if (!window.confirm('Supprimer définitivement cette évaluation ?')) return;
          await call('data:remove', 'evaluation', r.id);
          await refresh();
          focusStart(box);
        }, 'danger'))))),
      rows.length > 1 && comparison(rows));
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
      form([['date', 'Date', 'date'], ['synthese', 'Synthèse clinique', 'large'], ['plan_suivi', 'Plan de suivi', 'large'], ['prochaine', 'Réévaluer le', 'date']], ev,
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
async function showSettings() {
  const backup = await call('backup:state');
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
    h('h2', {}, 'Sauvegarde automatique'),
    h('div', { class: 'card' },
      h('p', {}, 'À chaque verrouillage ou fermeture, après une modification, une copie chiffrée est écrite dans le dossier choisi. Les 10 dernières sont gardées. Choisissez de préférence un autre support : clé USB, disque externe.'),
      backup.folder
        ? h('p', { class: backup.missing ? 'late' : '' }, backup.missing ? `Dossier introuvable : ${backup.folder}` : `Dossier : ${backup.folder}. Dernière copie : ${backup.last || 'aucune'}.`)
        : h('p', { class: 'late' }, 'Non activée.'),
      h('div', { class: 'row' },
        button(backup.folder ? 'Changer de dossier' : 'Choisir un dossier', async () => {
          if (await call('backup:choose')) { await showSettings(); toast('Sauvegarde automatique activée.'); }
        }, 'primary'),
        backup.folder && button('Désactiver', async () => {
          await call('backup:disable');
          await showSettings();
          toast('Sauvegarde automatique désactivée.');
        }))),
    h('h2', {}, 'Sauvegarde manuelle'),
    h('div', { class: 'card' },
      h('p', {}, 'La sauvegarde est chiffrée avec votre mot de passe. Conservez-la sur un autre support.'),
      button('Créer une sauvegarde', async () => { if (await call('session:backup')) toast('Sauvegarde créée.'); }, 'primary')),
    h('h2', {}, 'Mot de passe'), el,
    h('p', { class: 'muted' }, 'Le logiciel se verrouille après 15 minutes sans activité.'));
}

// Verrouillage automatique, annoncé une minute avant : toute action le repousse.
let idle;
let warning;
function resetIdle() {
  clearTimeout(idle);
  clearTimeout(warning);
  warning = setTimeout(async () => {
    if ((await call('session:state')).open) toast('Verrouillage dans une minute. Appuyez sur une touche pour rester connecté.', true);
  }, IDLE_MS - 60000);
  idle = setTimeout(async () => {
    if ((await call('session:state')).open) await lockNow();
  }, IDLE_MS);
}
for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'input']) window.addEventListener(type, resetIdle, { passive: true });
resetIdle();
showLock().catch((err) => toast(err.message, true));
