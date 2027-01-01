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
  // Les marques de mise en forme de l'éditeur (gras, couleur…) ne s'affichent jamais telles quelles.
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false).map((c) => (typeof c === 'string' ? Markup.strip(c) : c)));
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
const duration = (min) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
const euros = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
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
let champs = 0;
// Saisie libre doublée d'une liste déroulante : les propositions « au fil de la frappe » du
// navigateur ne s'affichent pas dans le logiciel.
function suggestions(field, label) {
  const list = h('select', { 'data-outil': 'oui', 'aria-label': `Liste pour « ${label} »` });
  list.addEventListener('change', () => {
    if (!list.value) return;
    field.value = list.value;
    list.value = '';
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
    field.focus();
  });
  list.fill = (values) => {
    list.replaceChildren(h('option', { value: '' }, values.length ? 'Choisir dans la liste…' : 'Aucune proposition pour le moment'),
      ...values.map((v) => h('option', { value: v }, v)));
    list.disabled = !values.length;
  };
  list.fill([]);
  return list;
}

function input([name, label, type = 'text', options], value) {
  // Un intertitre range les champs qui le suivent.
  if (type === 'groupe') return h('h3', { class: 'groupe' }, label);
  let el;
  // Tout texte long se rédige dans l'éditeur ; une adresse reste un simple cadre.
  const riche = type === 'large' || (type === 'textarea' && name !== 'adresse');
  if (riche || type === 'textarea') {
    el = h('textarea', { name, class: type === 'large' ? 'large' : riche ? 'large court' : 'textarea' });
    el.value = value ?? '';
  } else if (type === 'select') {
    el = h('select', { name }, options.map((o) => {
      const [v, text] = Array.isArray(o) ? o : [o, o];
      return h('option', { value: v }, text);
    }));
    el.value = value ?? el.options[0]?.value ?? '';
  } else if (type === 'suggest') {
    el = h('input', { name, type: 'text', autocomplete: 'off' });
    el.value = value ?? '';
    el.liste = suggestions(el, label);
    return h('div', { class: 'propose' }, h('label', {}, label, el), el.liste);
  } else {
    el = h('input', { name, type, min: type === 'number' ? 0 : null, step: type === 'number' ? 'any' : null });
    el.value = value ?? '';
  }
  if (options === 'required') el.required = true;
  if (riche) {
    el.id = `champ-${++champs}`;
    // Le navigateur ne peut pas signaler un champ masqué par l'éditeur : le logiciel vérifie.
    el.required = false;
    if (options === 'required') el.dataset.obligatoire = label;
    return h('div', { class: 'champ' }, h('label', { for: el.id }, label, options === 'required' && ' (obligatoire)'), el);
  }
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
  for (const [name, , type, suggest] of fields) {
    if (type !== 'suggest') continue;
    const fill = () => el.elements[name].liste.fill(suggest(Object.fromEntries(new FormData(el))));
    el.addEventListener('change', (e) => { if (e.target.name !== name) fill(); });
    fill();
  }
  for (const [name, , , , onChange] of fields) {
    if (onChange) el.elements[name].addEventListener('change', (e) => onChange(e.target.value, el));
  }
  el.addEventListener('submit', guard(async () => {
    const missing = el.querySelector('[data-obligatoire]');
    if (missing && !missing.value.trim()) throw new Error(`Remplissez « ${missing.dataset.obligatoire} ».`);
    const data = Object.fromEntries(new FormData(el));
    for (const [name, , type] of fields) if (type === 'number' && data[name] !== '') data[name] = Number(data[name]);
    await onSave(data);
    edited.delete(el);
    toast('Enregistré.');
  }));
  return el;
}

// Menu d'une fiche : les actions rangées par thème, chacune nommée par son effet.
function actionMenu(groups, remove) {
  const shown = [...groups, ['Supprimer', [remove]]].map(([title, actions]) => [title, actions.filter(Boolean)]).filter(([, actions]) => actions.length);
  const menu = h('details', { class: 'menu' }, h('summary', {}, 'Menu'),
    h('div', { class: 'panneau' }, shown.map(([title, actions]) => h('div', { role: 'group', 'aria-label': title }, h('p', { class: 'rubrique', 'aria-hidden': 'true' }, title), actions))));
  const close = () => { menu.open = false; };
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    close();
    menu.querySelector('summary').focus();
  });
  menu.addEventListener('focusout', (e) => { if (e.relatedTarget && !menu.contains(e.relatedTarget)) close(); });
  menu.addEventListener('click', (e) => { if (e.target.closest('button')) close(); });
  return menu;
}
// Un clic ailleurs referme les menus ouverts.
document.addEventListener('click', (e) => {
  for (const m of document.querySelectorAll('details.menu[open]')) if (!m.contains(e.target)) m.open = false;
});

// Liste d'éléments avec ajout, modification et suppression.
// La fiche d'une pièce : les renseignements à saisir, le document sous les yeux.
function pieceSheet(missionId, editor, r) {
  const name = [r.cote, r.titre].filter(Boolean).join(' – ');
  const heading = h('h2', {}, r.id ? `Modifier la pièce : ${name}` : 'Nouvelle pièce');
  const file = r.fichier_nom || '';
  const image = /\.(pdf|jpe?g|png|webp)$/i.test(file);
  const preview = image && h('div', { class: 'apercu', tabindex: '0', role: 'region', 'aria-label': 'Aperçu de la première page' }, h('p', { class: 'muted' }, 'Aperçu en préparation…'));
  if (preview) {
    call('note:page', r.id, 1)
      .then((page) => preview.replaceChildren(h('img', { src: `data:image/jpeg;base64,${page.image}`, alt: `Première page de ${name}` })))
      .catch(() => preview.replaceChildren(h('p', { class: 'muted' }, 'Aperçu indisponible.')));
  }
  const open = (label, show) => button(label, async () => { if (leave()) await show(); });
  const side = h('aside', { class: 'card fiche-fichier', 'aria-label': 'Fichier de la pièce' },
    h('h3', {}, 'Le fichier'),
    file ? [
      h('p', {}, h('span', { class: 'format', 'aria-hidden': 'true' }, (/\.([a-z0-9]{1,4})$/i.exec(file)?.[1] || '?').toUpperCase()), ' ', file),
      h('p', { class: 'muted', 'data-texte': r.id }, textState(r)),
      h('div', { class: 'row' },
        image && open(/\.pdf$/i.test(file) ? 'Lire et annoter' : 'Voir l’image', () => showViewer(missionId, r)),
        open('Voir le texte', () => showPieceText(missionId, r.id))),
      preview,
      r.empreinte && h('details', { class: 'muted' }, h('summary', {}, `Empreinte calculée le ${new Date(r.empreinte_le).toLocaleString('fr-FR')}`), h('code', {}, `SHA-256 : ${r.empreinte}`)),
    ] : h('p', { class: 'muted' }, r.id ? 'Aucun fichier joint. Le bouton « Joindre un fichier » est dans la liste des pièces.' : 'Enregistrez la fiche : le fichier se joint ensuite depuis la liste.'));
  return [heading, h('div', { class: 'fiche-piece' }, editor, side)];
}

function collection({ table, parent, fields, title, line, empty, extra, more, changed, save, view, add = 'Ajouter', canAdd = true, canRemove = true, sort, tone, summary, sheet }) {
  const box = h('div');
  const parentData = parent ? { [parent[0]]: parent[1] } : {};
  async function refresh() {
    const listed = await call('data:list', table, parent?.[1]);
    const rows = sort ? sort(listed) : listed;
    if (changed) await changed();
    box.replaceChildren(
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), canAdd && button(add, () => edit({}), 'primary')),
      ...(summary && rows.length ? [summary(rows)] : []),
      rows.length ? h('div', { class: `liste liste-${table}` }, rows.map((r) => {
        const remove = canRemove && button('Supprimer', async () => {
          if (!window.confirm('Supprimer définitivement cet élément ?')) return;
          await call('data:remove', table, r.id);
          await refresh();
          focusStart(box);
        }, 'danger');
        return describeCard(h('div', { class: `card row ${tone ? tone(r) : ''}` },
          h('div', { class: 'grow' }, line(r)),
          extra ? extra(r, refresh) : null,
          view && button('Voir la fiche', () => consult(r)),
          button('Modifier', () => edit(r)),
          more ? actionMenu(more(r, refresh), remove) : remove));
      })) : h('p', { class: 'vide' }, empty),
    );
  }
  // Lecture seule d'une fiche, avec le passage à la modification.
  async function consult(row) {
    if (!leave()) return;
    const heading = h('h2', { tabindex: '-1' }, row.nom);
    box.replaceChildren(heading, await view(row), h('div', { class: 'row' },
      button('Modifier', () => edit(row), 'primary'),
      button('Retour à la liste', async () => { await refresh(); focusStart(box); })));
    heading.focus();
  }
  async function edit(row) {
    if (!leave()) return;
    const resolved = typeof fields === 'function' ? await fields(row) : fields;
    const back = async () => { await refresh(); focusStart(box); };
    const editor = form(resolved, row, async (data) => {
      const record = { ...data, ...parentData, id: row.id };
      await (save ? save(record) : call('data:save', table, record));
      await back();
    }, [button('Annuler', async () => { if (leave()) await back(); })]);
    // Une nature de fiche peut présenter son propre habillage autour du formulaire.
    box.replaceChildren(...(sheet ? sheet(editor, row) : [h('h2', {}, title), editor]));
    focusStart(box.querySelector('form'));
  }
  refresh().catch((err) => toast(err.message, true));
  box.ouvrir = edit; // ouvre une fiche (ou une fiche vide) depuis ailleurs dans la page
  box.voir = consult;
  return box;
}

// ── Verrouillage ───────────────────────────────────────
async function showLock() {
  minuteur.hors();
  minuteur.restes.clear();
  removeMask();
  edited.clear();
  const state = await call('session:state');
  const password = h('input', { type: 'password', name: 'password', required: true, autocomplete: 'off' });
  const confirmation = h('input', { type: 'password', name: 'confirmation', required: true, autocomplete: 'off' });
  document.title = 'Verrouillé – Syndesinoema';
  const el = h('form', { class: 'card lock' },
    h('h1', {}, h('img', { class: 'logo', src: '../assets/marque/logo.png', alt: 'Syndesinoema. Relier pour donner du sens.' })),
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
      }),
      state.secours && button('Mot de passe oublié', showRecovery)));
  el.addEventListener('submit', guard(async () => {
    if (!state.exists && password.value !== confirmation.value) throw new Error('Les deux mots de passe diffèrent.');
    await call(state.exists ? 'session:open' : 'session:create', password.value);
    minuteur.delai = (await call('suivi:state')).delai * 60000;
    await showHome();
  }));
  root.replaceChildren(h('main', {}, el));
  password.focus();
}

// Avec la clé de secours, on choisit un nouveau mot de passe.
function showRecovery() {
  const key = h('input', { type: 'text', required: true, autocomplete: 'off', spellcheck: 'false' });
  const next = h('input', { type: 'password', required: true, autocomplete: 'off' });
  const confirmation = h('input', { type: 'password', required: true, autocomplete: 'off' });
  const el = h('form', { class: 'card lock' },
    h('h1', {}, 'Mot de passe oublié'),
    h('label', {}, 'Clé de secours', key),
    h('label', {}, 'Nouveau mot de passe', next),
    h('label', {}, 'Confirmation', confirmation),
    h('div', { class: 'row' },
      h('button', { type: 'submit', class: 'primary' }, 'Changer le mot de passe'),
      button('Retour', showLock)));
  el.addEventListener('submit', guard(async () => {
    if (next.value !== confirmation.value) throw new Error('Les deux mots de passe diffèrent.');
    await call('session:recover', key.value, next.value);
    await showLock();
    toast('Mot de passe changé. Ouvrez avec le nouveau.');
  }));
  root.replaceChildren(h('main', {}, el));
  key.focus();
}

// ── Mise en page ───────────────────────────────────────
// Les rubriques du menu principal qui regroupent plusieurs écrans, avec leur menu latéral.
const GROUPES = {
  Missions: { liste: ['Liste des missions', () => showMissions()], contacts: ['Commanditaires', () => showContacts()] },
  Paramètres: {
    modeles: ['Grilles et trames', () => showModels()],
    rapports: ['Modèles de rapport', () => showReportModels()],
    comptage: ['Comptage du temps', () => showTimeSettings()],
    reglages: ['Sécurité', () => showSettings()],
  },
};

function layout(active, ...content) {
  minuteur.hors();
  const nav = (id, text, fn) => {
    const here = active === id || active in (GROUPES[text] || {});
    const b = button(text, async () => { if (leave()) await fn(); }, here ? 'active' : '');
    b.dataset.icone = id;
    if (here) b.setAttribute('aria-current', active === id ? 'page' : 'true');
    return b;
  };
  const [title, screens] = Object.entries(GROUPES).find(([, list]) => active in list) || [];
  const menu = screens && h('nav', { class: 'rubriques', 'aria-label': title }, h('ul', {}, Object.entries(screens).map(([key, [text, fn]]) => {
    const b = button(text, async () => { if (leave()) await fn(); }, key === active ? 'active' : '');
    if (key === active) b.setAttribute('aria-current', 'page');
    return h('li', {}, b);
  })));
  const main = h('main', { id: 'contenu', tabindex: '-1' }, menu ? h('div', { class: 'dossier' }, menu, h('div', { class: 'contenu-dossier' }, content)) : content);
  root.replaceChildren(
    h('button', { type: 'button', class: 'skip', onclick: () => main.focus() }, 'Aller au contenu'),
    h('header', {},
      h('strong', { class: 'marque-nom' }, h('img', { src: '../assets/marque/icone.png', alt: '' }), 'Syndesinoema'),
      h('nav', { 'aria-label': 'Menu principal' },
      nav('accueil', 'Accueil', () => showHome()),
      nav('missions', 'Missions', () => showMissions()),
      nav('recherche', 'Recherche', showSearch),
      nav('parametres', 'Paramètres', showModels),
      Object.assign(button('Verrouiller', async () => { if (leave()) await lockNow(); }), { id: 'verrouiller' }))),
    main);
  window.scrollTo(0, 0);
  const heading = main.querySelector('h1');
  if (heading) {
    document.title = `${heading.textContent} – Syndesinoema`;
    heading.tabIndex = -1;
    heading.focus();
  }
}

let mask = null;
function removeMask() {
  mask?.remove();
  mask = null;
  root.hidden = false;
}

// Ctrl+L : cache tout immédiatement. Le mot de passe rend l'écran tel qu'il était, saisies comprises.
async function quickLock() {
  if (mask || !(await call('session:state')).open) return;
  const title = document.title;
  const password = h('input', { type: 'password', required: true, autocomplete: 'off' });
  root.hidden = true;
  document.getElementById('toast').textContent = '';
  document.title = 'Verrouillé – Syndesinoema';
  const el = h('form', { class: 'card lock' }, h('h1', {}, 'Écran verrouillé'), h('label', {}, 'Mot de passe', password),
    h('button', { type: 'submit', class: 'primary' }, 'Reprendre'));
  el.addEventListener('submit', guard(async () => {
    await call('session:verify', password.value);
    removeMask();
    document.title = title;
  }));
  mask = h('main', {}, el);
  call('guide:close').catch(() => {});
  document.body.append(mask);
  password.focus();
}

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
    e.preventDefault();
    quickLock().catch((err) => toast(err.message, true));
  }
});
// Un fichier lâché à côté de la zone prévue ne doit rien faire.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => e.preventDefault());

async function lockNow() {
  await minuteur.solder().catch(() => {});
  const warning = await call('session:lock');
  await showLock();
  if (warning) toast(warning, true);
}

// ── Texte des pièces ───────────────────────────────────
window.api.onImport(({ name, percent }) => toast(`Chiffrement de « ${name} » : ${percent} %`));

function textState(p) {
  if (p.texte_etat === 'lu') return `Texte lu : ${p.texte_pages || 1} page(s)`;
  if (p.texte_etat) return `Texte : ${p.texte_etat}`;
  return p.texte_pages ? `Lecture en cours : page ${p.texte_lues} sur ${p.texte_pages}` : 'Texte en attente de lecture';
}

window.api.onText((piece) => {
  for (const el of document.querySelectorAll(`[data-texte="${piece.id}"]`)) el.textContent = textState(piece);
});

// ── Missions ───────────────────────────────────────────
const STATUTS = ['En cours', 'En attente de pièces', 'Rapport rendu', 'Archivée'];
const ROLES = ['Sujet surveillé', 'Mandant', 'Demandeur', 'Défendeur', 'Avocat du demandeur', 'Avocat du défendeur', 'Mis en cause', 'Victime', 'Partie civile', 'Avocat de la défense', 'Avocat de la partie civile', 'Magistrat', 'Témoin', 'Expert', 'Autre'];
// Les personnes se rangent par rôle, dans l'ordre de la liste, puis par nom de famille.
const surname = (name) => String(name || '').replace(/\(.*?\)/g, '').trim().split(/\s+/).pop();
const byRole = (rows) => [...rows].sort((a, b) => (ROLES.indexOf(a.role) - ROLES.indexOf(b.role))
  || surname(a.nom).localeCompare(surname(b.nom), 'fr') || String(a.nom).localeCompare(String(b.nom), 'fr'));
// La pastille d'une personne : ses initiales, la couleur de sa place dans l'affaire.
const initials = (name) => String(name || '').replace(/\(.*?\)/g, '').split(/\s+/)
  .filter((w) => w && !/^(m|mme|me|dr|docteur|maître|commissaire|juge)\.?$/i.test(w)).slice(-2).map((w) => w[0].toUpperCase()).join('');
const personTone = (r) => (r.concernee === 'oui' || /mis en cause|sujet/i.test(r.role) ? 'role-cause' : /victime/i.test(r.role) ? 'role-victime' : 'role-autre');
const ETIQUETTES = ['Audition', 'Procès-verbal', 'Expertise psychiatrique ou psychologique', 'Rapport médical', 'Scellé', 'Photographie', 'Enregistrement audio', 'Courrier', 'Autre'];
async function missionFields() {
  const contacts = await call('data:list', 'contact');
  return [
    ['reference', 'Référence', 'text', 'required'],
    ['titre', 'Objet de la mission', 'text', 'required'],
    ['type', 'Type de mission', 'select', TYPES.map((t) => [t.nom, `${t.nom} : ${t.description}`])],
    ['contact_id', 'Commanditaire (annuaire)', 'select', [['', 'Aucun'], ...contacts.map((c) => [c.id, [c.nom, c.qualite].filter(Boolean).join(', ')])]],
    ['commanditaire', 'Commanditaire hors annuaire'],
    ['statut', 'Statut', 'select', STATUTS],
    ['numero', 'Numéro de parquet, d’instruction ou RG'],
    ['juridiction', 'Juridiction'],
    ['magistrat', 'Magistrat mandant'],
    ['date_mission', 'Date de la mission', 'date'],
    ['date_audience', 'Date d’audience', 'date'],
    ['echeance', 'Échéance', 'date'],
    ['taux_horaire', 'Taux horaire (€)', 'number'],
    ['bandeau', 'Bandeau de confidentialité', 'select', ['', 'CONFIDENTIEL — SECRET DE L’INSTRUCTION', 'CONFIDENTIEL — SECRET PROFESSIONNEL'].map((v) => [v, v || 'Aucun'])],
    ['resume', 'Résumé des faits', 'textarea'],
    ['questions', 'Mission confiée et questions posées', 'textarea'],
  ];
}

async function newMission() {
  const fields = await missionFields();
  layout('missions', h('h1', {}, 'Nouvelle mission'), form(fields, {}, async (data) => {
    const m = await call('data:save', 'mission', data);
    await showMission(m.id);
  }, [button('Annuler', async () => { if (leave()) await showHome(); })]));
}

const exampleButton = (missions) => !missions.some((x) => x.reference === 'DEMO-PAPIN')
  && button('Charger l’exemple (affaire Papin, 1933)', async () => { await call('data:demo'); await showMissions(); });

// L'accueil : ce qui presse, ce qui vient, et où reprendre, tous dossiers confondus.
async function showHome(personne = '') {
  const [missions, reviews, backup, board, safety, data] = await Promise.all([call('data:list', 'mission'), call('data:reviews'), call('backup:state'), call('data:dashboard'), call('safety:state'), call('pilot:overview')]);
  const old = (date, days) => !date || Date.now() - new Date(date) > days * 86400000;
  const alerts = [
    !backup.folder && 'La sauvegarde automatique n’est pas activée.',
    backup.missing && 'Le dossier de sauvegarde est introuvable.',
    backup.age > 7 && `La dernière sauvegarde date de ${backup.age} jours.`,
    !safety.secours && 'Aucune clé de secours : un mot de passe oublié rendrait les dossiers irrécupérables.',
    missions.length > 0 && backup.last && old(safety.restauration, 90) && 'Aucune sauvegarde n’a été testée depuis 90 jours.',
    missions.length > 0 && old(safety.verification, 30) && 'Les fichiers n’ont pas été vérifiés depuis 30 jours.',
    safety.verification && !safety.verificationOk && 'La dernière vérification a trouvé une anomalie.',
  ].filter(Boolean);
  const closed = (m) => m.statut === 'Rapport rendu' || m.statut === 'Archivée';
  const dates = missions.filter((m) => !closed(m)).flatMap((m) => [['Rapport à rendre', m.echeance], ['Audience', m.date_audience]]
    .filter(([, date]) => date).map(([label, date]) => ({ label, date, m }))).sort((a, b) => a.date.localeCompare(b.date));
  const link = (text, fn) => button(text, fn, 'link');
  const dateLine = (u, late) => h('div', { class: late ? 'late' : '' }, `${frDate(u.date)}${late ? ' (dépassée)' : ''} · ${u.label} · `, link(u.m.reference, () => showMission(u.m.id)));
  const review = (r) => h('div', {}, `${frDate(r.prochaine)} · Réévaluation (${r.grille_nom}) · `, link(r.reference, () => showMission(r.mission_id, 'evaluations')));

  const people = [...new Set(data.tasks.map((t) => t.personne).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const tasks = data.tasks.filter((t) => !personne || t.personne === personne);
  const who = h('select', {}, h('option', { value: '' }, 'Tout le monde'), people.map((p) => h('option', { value: p }, p)));
  who.value = personne;
  who.addEventListener('change', guard(() => showHome(who.value)));
  const card = (t) => describeCard(h('div', { class: 'card row' },
    h('div', { class: 'grow' },
      h('strong', {}, t.titre),
      h('div', { class: t.retard || t.aRelancer ? 'late' : 'muted' }, [t.retard && 'En retard', t.aRelancer && 'À relancer'].filter(Boolean).join(' · ')),
      h('div', { class: 'muted' }, `${t.reference} · ${taskDetail(t)}`)),
    button('Marquer faite', async () => {
      await call('data:save', 'tache', { id: t.id, etat: 'Faite' });
      await showHome(personne);
      toast('Tâche faite.');
    }),
    button('Ouvrir le dossier', () => showMission(t.mission_id, 'suivi'))));

  const urgent = [
    ...tasks.filter((t) => t.retard || t.aRelancer).map(card),
    ...dates.filter((u) => u.label === 'Rapport à rendre' && u.date < today()).map((u) => dateLine(u, true)),
    ...data.chase.map((a) => h('div', {}, 'Pièce à relancer : ', link(`${a.reference} · ${a.libelle}${a.demandee_a ? ` (demandée à ${a.demandee_a})` : ''}`, () => showMission(a.mission_id, 'transmissions')), ` · relance du ${frDate(a.relance)}`)),
    ...reviews.filter((r) => r.prochaine <= today()).map(review),
  ];
  const coming = [
    ...dates.filter((u) => u.date >= today()).slice(0, 8).map((u) => dateLine(u, false)),
    ...data.meetings.map((c) => h('div', {}, `${frDate(c.date)}${c.heure ? ` à ${c.heure}` : ''} · Convocation · `, link(`${c.reference} · ${c.personne}`, () => showMission(c.mission_id, 'transmissions')))),
    ...reviews.filter((r) => r.prochaine > today()).slice(0, 5).map(review),
  ];
  const next = tasks.filter((t) => !t.retard && !t.aRelancer);

  const open = missions.filter((m) => !closed(m)).length;
  const tile = (value, label, tone, go) => {
    const b = button('', go, `tuile ${tone}`);
    b.replaceChildren(h('span', { class: 'chiffre' }, String(value)), h('span', {}, label));
    return b;
  };
  const reveal = (id) => async () => document.getElementById(id).scrollIntoView({ behavior: 'smooth' });
  const day = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  layout('accueil',
    h('div', { class: 'row bandeau-accueil' },
      h('div', { class: 'grow' }, h('h1', {}, 'Accueil'), h('p', {}, (day.charAt(0).toUpperCase() + day.slice(1)).replace(/ 1 /, ' 1er '))),
      exampleButton(missions),
      button('Nouvelle mission', newMission, 'primary')),
    h('div', { class: 'tuiles' },
      tile(open, open > 1 ? 'missions en cours' : 'mission en cours', '', () => showMissions()),
      tile(urgent.length, 'à traiter maintenant', urgent.length ? 'urgent' : 'calme', reveal('a-faire')),
      tile(coming.length + next.length, 'à venir', '', reveal('a-venir')),
      tile(duration(board.unbilled.minutes), `non facturé · ${euros(board.unbilled.amount)} indicatif`, 'or', reveal('reprendre'))),
    alerts.length > 0 && h('div', { class: 'card row alerte' },
      h('div', { class: 'grow late' }, alerts.map((t) => h('div', {}, t))),
      button('Ouvrir la sécurité', showSettings)),
    safety.expires.length > 0 && h('div', { class: 'card alerte' },
      h('strong', {}, 'Durée de conservation dépassée'),
      safety.expires.map((x) => h('div', {}, link(`${x.reference} · ${x.titre} (jusqu’au ${frDate(x.conservation_jusqu)})`, () => showMission(x.id, 'cloture'))))),
    h('div', { class: 'colonnes' },
      h('div', {},
        people.length > 0 && h('label', { class: 'card' }, 'Tâches confiées à', who),
        h('h2', { id: 'a-faire' }, 'À faire'),
        urgent.length ? urgent : h('p', { class: 'vide' }, 'Rien en retard.'),
        h('h2', { id: 'a-venir' }, 'À venir'),
        coming.length > 0 && h('div', { class: 'card liste' }, coming),
        next.map(card),
        !coming.length && !next.length && h('p', { class: 'vide' }, 'Rien de prévu.')),
      h('div', {},
        h('h2', { id: 'reprendre' }, 'Reprendre'),
        board.recent.length ? board.recent.map((r) => {
          const b = button(`${r.reference} · ${r.titre}`, () => showMission(r.id), 'reprise');
          return b;
        }) : h('p', { class: 'vide' }, missions.length ? 'Aucun dossier consulté pour le moment.' : 'Aucune mission. Créez-en une, ou chargez l’exemple.'),
        board.chrono && h('p', {}, link(`Chronomètre en cours : ${board.chrono.reference}`, () => showMission(board.chrono.mission_id, 'temps'))))));
}

const isClosed = (m) => m.statut === 'Rapport rendu' || m.statut === 'Archivée';
const badge = (statut) => statut && h('span', { class: `puce ${statut === 'En cours' ? 'actif' : statut === 'Rapport rendu' ? 'fait' : ''}` }, statut);

async function showMissions(filter = '', statut = '', etape = '') {
  const [missions, contacts, etapes] = await Promise.all([call('data:list', 'mission'), call('data:list', 'contact'), call('data:list', 'etape')]);
  const who = (m) => contacts.find((c) => c.id === m.contact_id)?.nom || m.commanditaire;
  const closed = (m) => m.statut === 'Rapport rendu' || m.statut === 'Archivée';
  const shown = missions.filter((m) => (!filter || typeDe(m.type).nom === filter) && (!statut || m.statut === statut) && (!etape || String(m.etape_id) === etape));
  const pick = (label, value, options, change) => {
    const select = h('select', { 'aria-label': label }, options.map(([v, text]) => h('option', { value: v }, text)));
    select.value = value;
    select.addEventListener('change', guard(() => change(select.value)));
    return h('div', { class: 'grow' }, select);
  };
  layout('liste',
    h('div', { class: 'row' },
      h('h1', { class: 'grow' }, 'Missions'),
      exampleButton(missions),
      button('Nouvelle mission', newMission, 'primary')),
    missions.length > 0 && h('div', { class: 'row filter' },
      pick('Filtrer par type', filter, [['', 'Tous les types'], ...TYPES.map((t) => [t.nom, t.nom])], (v) => showMissions(v, statut, etape)),
      pick('Filtrer par statut', statut, [['', 'Tous les statuts'], ...STATUTS.map((s) => [s, s])], (v) => showMissions(filter, v, etape)),
      pick('Filtrer par étape', etape, [['', 'Toutes les étapes'], ...etapes.map((e) => [String(e.id), `${e.nom} (${missions.filter((m) => m.etape_id === e.id && !closed(m)).length})`])], (v) => showMissions(filter, statut, v))),
    shown.length ? shown.map((m) => describeCard(h('div', { class: 'card row mission' },
      h('div', { class: 'grow' },
        h('strong', {}, `${m.reference} · ${m.titre}`),
        h('div', { class: 'puces' }, h('span', { class: 'puce type' }, typeDe(m.type).nom), badge(m.statut), etapes.find((e) => e.id === m.etape_id) && h('span', { class: 'puce' }, etapes.find((e) => e.id === m.etape_id).nom)),
        who(m) && h('div', { class: 'muted' }, who(m)),
        m.echeance && h('div', { class: m.echeance < today() && !closed(m) ? 'late' : 'muted' }, `Échéance : ${frDate(m.echeance)}`)),
      button('Ouvrir', () => showMission(m.id), 'primary')))) : h('p', { class: 'muted' }, missions.length ? 'Aucune mission ne correspond.' : 'Aucune mission pour le moment.'));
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

const TABS = { analyse: 'Analyse', extraits: 'Extraits', matrice: 'Matrice des faits', enquete: 'Enquête', contradictoire: 'Contradictoire', conseil: 'Conseil', memoire: 'Mémoire de frais', relations: 'Relations', suivi: 'Suivi', echanges: 'Échanges', transmissions: 'Transmissions', cloture: 'Clôture et export', journal: 'Journal', mission: 'Mission', personne: 'Personnes', pieces: 'Pièces', chrono: 'Chronologie', entretiens: 'Entretiens', acte: 'Passage à l’acte', evaluations: 'Évaluation', constats: 'Constats', seances: 'Séances', rapport: 'Rapport', temps: 'Temps et honoraires' };
const CATEGORIES = ['Incohérence', 'Lacune ou acte non réalisé', 'Piste à explorer', 'Remarque de méthode', 'Vulnérabilité ou risque', 'Besoin de protection', 'Objectif de suivi', 'Résultat d’étude'];

// Le menu d'un dossier suit le travail : on reçoit, on lit, on analyse, on échange, on rend.
const RUBRIQUES = [
  ['Le dossier', ['mission', 'personne', 'suivi']],
  ['La matière', ['pieces', 'chrono', 'entretiens', 'seances', 'enquete']],
  ['L’analyse', ['extraits', 'matrice', 'analyse', 'constats', 'acte', 'evaluations', 'relations', 'contradictoire', 'conseil']],
  ['Les échanges', ['echanges', 'transmissions']],
  ['Les livrables', ['rapport', 'temps', 'memoire', 'cloture', 'journal']],
];

function dossierMenu(tabs, active, open) {
  const known = RUBRIQUES.flatMap(([, keys]) => keys);
  // Un onglet oublié ci-dessus reste accessible.
  const groups = [...RUBRIQUES, ['Autres', tabs.filter((k) => !known.includes(k))]];
  // Seule la rubrique de l'écran affiché est dépliée : le menu reste plus court que la page.
  return h('nav', { class: 'rubriques', 'aria-label': 'Dossier' }, groups.map(([title, keys]) => {
    const shown = keys.filter((k) => tabs.includes(k));
    return shown.length > 0 && h('details', { open: shown.includes(active) ? 'open' : null },
      h('summary', { class: 'rubrique' }, title),
      h('ul', {}, shown.map((key) => {
        const b = button(TABS[key], () => open(key), key === active ? 'active' : '');
        b.dataset.icone = key;
        if (key === active) b.setAttribute('aria-current', 'page');
        return h('li', {}, b);
      })));
  }));
}

async function showMission(id, tab = 'mission') {
  const m = await call('data:get', 'mission', id);
  await call('data:touch', id);
  const parent = ['mission_id', id];
  const tabs = ['mission', 'suivi', 'echanges', 'transmissions', ...typeDe(m.type).onglets, 'rapport', 'temps', 'cloture', 'journal'];
  if (!tabs.includes(tab)) tab = 'mission';
  const fields = await missionFields();
  const missionForm = (list, extra) => form(list, m, async (data) => {
    const typeChanged = data.type !== undefined && data.type !== m.type;
    await call('data:save', 'mission', { ...data, id });
    Object.assign(m, data);
    if (typeChanged) await showMission(id); // les onglets dépendent du type
  }, extra);

  // Une fiche par personne, sur l'onglet « Personne » ou, à défaut, sur celui de la mission.
  const peopleList = (changed) => collection({
    changed,
    view: (r) => personSheet(id, r),
    sort: byRole,
    tone: personTone,
    table: 'acteur', parent, title: 'Fiches des personnes et intervenants', empty: 'Aucune fiche enregistrée.',
    fields: [['role', 'Rôle', 'select', ROLES], ['nom', 'Nom', 'text', 'required'], ['concernee', 'Personne concernée par la mission', 'select', ['non', 'oui']], ['naissance', 'Date de naissance', 'date'], ['lieu_naissance', 'Lieu de naissance'], ['profession', 'Profession ou fonction'], ['coordonnees', 'Coordonnées ou adresses connues'], ['note', 'Renseignements, parcours, signalement', 'textarea'], ['vehicules', 'Véhicules (sujet surveillé)'], ['parcours', 'Parcours de vie et éléments d’analyse (personne concernée)', 'large']],
    line: (r) => [h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(r.nom)), h('strong', {}, r.nom), h('div', { class: 'muted' }, [r.role, r.profession, r.naissance && `né(e) le ${frDate(r.naissance)}`, r.lieu_naissance, r.coordonnees].filter(Boolean).join(' · ')), r.note && h('div', {}, r.note)],
  });

  // En tête de page : les personnes concernées (il peut y en avoir plusieurs), puis les intervenants.
  const people = (main) => {
    const bar = h('div', { class: 'card personnes' });
    let chosen = main ? 'principale' : '';
    const show = async (key) => {
      if (!leave()) return;
      chosen = key;
      if (main) main.hidden = key !== 'principale';
      await fill();
      if (key === 'principale') return;
      const row = key === 'nouvelle' ? { concernee: 'oui', role: 'Mis en cause' } : (await call('data:list', 'acteur', id)).find((r) => String(r.id) === key);
      await (key === 'nouvelle' ? list.ouvrir(row) : list.voir(row));
      list.scrollIntoView({ block: 'start' });
    };
    const choice = (key, text) => {
      const b = button(text, () => show(key));
      b.setAttribute('aria-pressed', String(chosen === key));
      return b;
    };
    const fill = async () => {
      const rows = await call('data:list', 'acteur', id);
      const sorted = byRole(rows);
      const concerned = sorted.filter((r) => r.concernee === 'oui');
      // La liste est complète : les personnes concernées y figurent aussi.
      const others = h('select', { 'data-outil': 'oui' }, h('option', { value: '' }, 'Choisir…'),
        [...new Set(sorted.map((r) => r.role || 'Autre'))].map((role) => h('optgroup', { label: role },
          sorted.filter((r) => (r.role || 'Autre') === role).map((r) => h('option', { value: String(r.id) }, r.concernee === 'oui' ? `${r.nom} (personne concernée)` : r.nom)))));
      others.addEventListener('change', guard(async () => { if (others.value) await show(others.value); }));
      bar.replaceChildren(
        h('h2', {}, concerned.length + (main ? 1 : 0) > 1 ? 'Personnes concernées' : 'Personne concernée'),
        h('div', { class: 'row', role: 'group', 'aria-label': 'Personnes concernées' },
          main && choice('principale', m.personne_nom || 'Personne principale (à renseigner)'),
          concerned.map((r) => choice(String(r.id), r.nom)),
          button('+ Ajouter une personne concernée', () => show('nouvelle'))),
        h('label', {}, 'Toutes les personnes du dossier, par rôle', others));
    };
    const list = peopleList(fill);
    return { picker: bar, list };
  };

  const views = {
    suivi: () => followUp(m),
    transmissions: () => transmissions(m),
    analyse: () => analysis(m),
    echanges: () => exchanges(m),

    cloture: () => {
      const box = h('div');
      const draw = async () => {
        const [current, checks] = await Promise.all([call('data:get', 'mission', id), call('dossier:checks', id)]);
        Object.assign(m, current);
        const until = h('input', { type: 'date', required: true });
        const note = h('textarea', {});
        const reason = h('textarea', { required: true });
        box.replaceChildren(
          h('h2', {}, 'Exporter le dossier en entier'),
          h('div', { class: 'card' },
            h('p', {}, 'Écrit les pièces, leur texte, le rapport, une page à ouvrir dans un navigateur, les données au format JSON et les empreintes. Tout reste lisible sans le logiciel.'),
            h('p', { class: 'late' }, 'Cet export n’est pas chiffré : placez-le sur un support chiffré ou sous clé.'),
            button('Exporter le dossier', async () => {
              const res = await call('dossier:export', id);
              if (!res) return;
              await draw();
              toast(res.warnings.length ? `Dossier exporté avec des alertes : ${res.warnings.join(' ')}` : `Dossier exporté : ${res.folder}`, res.warnings.length > 0);
            }, 'primary')),
          h('h2', {}, 'Avant de clore'),
          h('ul', { class: 'card checks controles' }, checks.map((c) => h('li', { class: c.ok ? 'ok' : 'late' }, `${c.ok ? 'Fait' : 'À voir'} : ${c.texte}`))),
          h('h2', {}, current.cloture_le ? 'Dossier clos' : 'Clore le dossier'),
          current.cloture_le
            ? h('div', { class: 'card' },
              h('p', {}, `Clos le ${frDate(current.cloture_le)}. Conservation prévue jusqu’au ${frDate(current.conservation_jusqu)}.`),
              current.cloture_note && h('p', {}, current.cloture_note),
              h('label', {}, 'Motif de la réouverture', reason),
              button('Rouvrir le dossier', async () => {
                await call('dossier:reopen', id, reason.value);
                await showMission(id, 'cloture');
                toast('Dossier rouvert.');
              }))
            : h('div', { class: 'card' },
              h('p', { class: 'muted' }, 'La durée de conservation dépend de la nature du dossier et des données : faites-la valider. Rien n’est supprimé automatiquement.'),
              h('label', {}, 'Conserver jusqu’au', until),
              h('label', {}, 'Note de clôture (pièces définitives, règlements, suites)', note),
              button('Clore le dossier', async () => {
                if (checks.some((c) => !c.ok) && !window.confirm('Des points restent à voir. Clore quand même ?')) return;
                if (until.value && until.value < today() && !window.confirm('La date de conservation est déjà passée. Clore quand même ?')) return;
                await call('dossier:close', id, { conservation: until.value, note: note.value });
                await showMission(id, 'cloture');
                toast('Dossier clos.');
              }, 'primary')),
        );
      };
      draw().catch((err) => toast(err.message, true));
      return box;
    },

    mission: () => h('div', {}, missionForm(fields, [button('Supprimer la mission', async () => {
      if (!window.confirm('Supprimer définitivement la mission et tout son dossier ?')) return;
      edited.clear();
      await call('data:remove', 'mission', id);
      await showMissions();
    }, 'danger')]),
      !tabs.includes('personne') && (() => { const p = people(); return h('div', {}, p.picker, p.list); })()),

    personne: () => {
      const main = h('div', {}, h('h2', {}, 'Personne concernée par la mission'), missionForm([
      ['personne_nom', 'Nom et prénom'],
      ['personne_statut', 'Qualité', 'select', [['', 'Personne examinée'], 'Mis en cause', 'Victime', 'Partie civile']],
      ['personne_naissance', 'Date de naissance', 'date'],
      ['personne_infos', 'Renseignements utiles', 'textarea'],
      ['anamnese', 'Anamnèse et parcours de vie (histoire personnelle, familiale, sociale, professionnelle, antécédents)', 'large'],
      ['retentissement', 'Retentissement traumatique (victime)', 'large'],
      ['parcours', 'Parcours scolaire, professionnel et antécédents', 'large'],
      ['observations', 'Éléments cliniques observés', 'large'],
      ['evaluation_risque', 'Évaluation du risque de récidive et de la dangerosité', 'large'],
    ]));
      const { picker, list } = people(main);
      return h('div', {}, picker, main, list);
    },

    pieces: () => {
      call('text:start').catch(() => {});
      const holder = h('div');
      // Les pièces du dossier d'un côté, ce qui est arrivé par les échanges de l'autre.
      const RANGEMENTS = { dossier: 'Pièces du dossier', echange: 'Reçues par les échanges' };
      let vue = 'dossier';
      const vues = Object.fromEntries(Object.entries(RANGEMENTS).map(([key, text]) => [key, button(text, async () => {
        if (!leave()) return;
        vue = key;
        holder.replaceChildren(list());
      })]));
      const list = () => collection({
      table: 'piece', parent, title: vue === 'dossier' ? 'Pièces du dossier' : 'Reçues par les échanges', empty: vue === 'dossier' ? 'Aucune pièce au dossier.' : 'Rien n’est arrivé par les échanges.',
      sort: (rows) => {
        for (const [key, b] of Object.entries(vues)) {
          b.textContent = `${RANGEMENTS[key]} (${rows.filter((r) => r.rangement === key).length})`;
          b.setAttribute('aria-pressed', String(key === vue));
          b.className = 'choix';
        }
        return rows.filter((r) => r.rangement === vue);
      },
      fields: [['', 'Identifier la pièce', 'groupe'], ['titre', 'Intitulé', 'text', 'required'], ['cote', 'Cote'], ['etiquette', 'Étiquette', 'select', [['', 'Aucune'], ...ETIQUETTES]],
        ['', 'D’où elle vient', 'groupe'], ['origine', 'Transmise par'], ['date_reception', 'Date de réception', 'date'], ['lien', 'Lien vers la source en ligne (https)'],
        ['', 'Classer et annoter', 'groupe'], ['rangement', 'Rangement', 'select', [['dossier', 'Pièce du dossier'], ['echange', 'Reçue par les échanges']]], ['note', 'Notes de lecture', 'textarea']],
      sheet: (editor, r) => pieceSheet(id, editor, r),
      summary: () => {
        const field = h('input', { type: 'search', 'data-outil': 'oui', placeholder: 'Intitulé, cote, étiquette, nom du fichier…' });
        const found = h('p', { class: 'muted', role: 'status' });
        field.addEventListener('input', () => {
          const words = field.value.trim().toLocaleLowerCase('fr');
          const cards = [...field.closest('.filtre-pieces').parentElement.querySelectorAll('.liste-piece > .card')];
          for (const card of cards) card.hidden = !card.querySelector('.grow').textContent.toLocaleLowerCase('fr').includes(words);
          found.textContent = words ? `${cards.filter((c) => !c.hidden).length} pièce(s) affichée(s)` : '';
        });
        return h('div', { class: 'filtre-pieces' }, h('label', {}, 'Filtrer les pièces', field), found);
      },
      line: (r) => [
        h('span', { class: `format ${r.fichier_nom ? '' : 'sans'}`, 'aria-hidden': 'true' }, r.fichier_nom ? (/\.([a-z0-9]{1,4})$/i.exec(r.fichier_nom)?.[1] || '?').toUpperCase() : '—'),
        h('strong', {}, [r.cote, r.titre].filter(Boolean).join(' – ')),
        h('div', { class: 'reperes' },
          r.etiquette && h('span', { class: 'puce type' }, r.etiquette),
          h('span', {}, [r.origine, frDate(r.date_reception)].filter(Boolean).join(' · ')),
          r.fichier_nom ? h('span', { class: 'etat-texte', 'data-texte': r.id }, textState(r)) : h('span', {}, 'Sans fichier')),
        h('div', { class: 'muted reference' }, [r.uid, r.fichier_nom].filter(Boolean).join(' · '))],
      extra: (r) => {
        const actions = [
          ENREGISTREMENT.test(r.fichier_nom || '') && button(VIDEO.test(r.fichier_nom) ? 'Regarder' : 'Écouter', async () => { if (leave()) await showPlayer(id, r.id); }),
          /\.(pdf|jpe?g|png|webp)$/i.test(r.fichier_nom || '') && button(/\.pdf$/i.test(r.fichier_nom) ? 'Lire et annoter' : 'Voir l’image', async () => { if (leave()) await showViewer(id, r); }),
          r.fichier_nom ? button('Voir le texte', async () => { if (leave()) await showPieceText(id, r.id); })
            : button('Joindre un fichier', async () => { if (await call('piece:attach', r.id)) holder.replaceChildren(list()); }),
        ].filter(Boolean);
        // La première action est celle qu'on attend pour ce fichier.
        actions[0].classList.add('tonal');
        return actions;
      },
      more: (r, refresh) => [
        ['Fichier', [
          r.fichier_nom && button('Enregistrer une copie sur l’ordinateur', async () => {
            if (await call('piece:export', r.id)) toast('Fichier exporté. La copie n’est pas chiffrée.');
          }),
          r.fichier_nom && button('Remplacer par un autre fichier', async () => { if (await call('piece:attach', r.id)) await refresh(); }),
          r.versions > 0 && button(`Voir les anciens fichiers (${r.versions})`, async () => { if (leave()) await showVersions(id, r); }),
        ]],
        ['Texte utilisé par la recherche', [
          r.fichier_nom && button('Relire le fichier', async () => { await call('text:retry', r.id); await refresh(); }),
          /\.pdf$/i.test(r.fichier_nom || '') && button('Relire l’image des pages (OCR)', async () => { await call('text:retry', r.id, true); await refresh(); }),
        ]],
        ['Rangement', [
          button(r.rangement === 'echange' ? 'Verser aux pièces du dossier' : 'Ranger avec les échanges', async () => {
            await call('data:save', 'piece', { ...r, rangement: r.rangement === 'echange' ? 'dossier' : 'echange' });
            await refresh();
            toast(r.rangement === 'echange' ? 'Versée aux pièces du dossier.' : 'Rangée avec les échanges.');
          }),
        ]],
        ['Source', [
          r.lien && button('Ouvrir la page d’origine sur Internet', async () => { await call('source:open', r.id); toast('Page ouverte dans votre navigateur.'); }),
        ]],
      ],
      });
      const done = (res) => {
        if (!res) return;
        holder.replaceChildren(list());
        const notes = [...res.errors, ...(res.doublons || [])];
        toast(notes.length ? `${res.added} importé(s). ${notes.join(' ; ')}` : `${res.added} fichier(s) importé(s).`, notes.length > 0);
      };
      const zone = h('div', { class: 'card drop' },
        h('p', {}, h('strong', {}, 'Glissez vos fichiers ici.'), ' Chacun devient une pièce chiffrée, dont le texte est lu sur votre ordinateur, numérisations comprises.'),
        h('div', { class: 'row' },
          button('Importer des fichiers', async () => { if (leave()) done(await call('piece:choose', id)); }),
          button('Joindre aux pièces déjà inscrites (d’après la cote)', async () => {
            if (!leave()) return;
            const res = await call('piece:match', id);
            if (!res) return;
            holder.replaceChildren(list());
            const left = [...res.errors, ...(res.ignored.length ? [`sans pièce à compléter : ${res.ignored.join(', ')}`] : [])];
            toast(`${res.joined} fichier(s) joint(s).${left.length ? ` ${left.join(' ; ')}` : ''}`, left.length > 0);
          })),
        h('p', { class: 'muted' }, 'Second bouton : un fichier nommé « P4 - … » rejoint la pièce de cote P4 si elle n’a pas encore de fichier.'));
      zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', guard(async (e) => {
        zone.classList.remove('over');
        if (e.dataTransfer.files.length && leave()) done(await window.api.importDropped(id, Array.from(e.dataTransfer.files)));
      }));
      holder.append(list());
      return h('div', {}, zone, h('div', { class: 'row vues' }, h('div', { class: 'row', role: 'group', 'aria-label': 'Rangement des pièces' }, Object.values(vues)),
          classification(id, () => holder.replaceChildren(list()))), holder);
    },

    chrono: () => {
      const frise = h('div');
      const list = collection({
      changed: async () => frise.replaceChildren(...timeline(await call('data:list', 'evenement', id))),
      table: 'evenement', parent, title: 'Chronologie des faits', empty: 'Aucun événement enregistré.',
      fields: async () => {
        const pieces = await call('data:list', 'piece', id);
        return [['date', 'Date', 'date', 'required'], ['heure', 'Heure (si connue)', 'time'], ['lieu', 'Lieu'], ['description', 'Événement', 'textarea', 'required'], ['piece_id', 'Pièce source', 'select', [['', 'Aucune'], ...pieces.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]]];
      },
      line: (r) => [h('strong', {}, [frDate(r.date), r.heure].filter(Boolean).join(' à ')), h('div', {}, [r.lieu, r.description].filter(Boolean).join(' : '))],
      });
      return h('div', {}, frise, list);
    },

    entretiens: () => interviews(parent),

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

    journal: () => {
      const box = h('div', { class: 'card' }, h('p', {}, 'Chargement…'));
      call('journal:list', id).then((rows) => box.replaceChildren(
        h('h2', {}, `Journal du dossier (${rows.length} action${rows.length > 1 ? 's' : ''})`),
        rows.length
          ? h('ul', { class: 'journal' }, rows.map((r) => h('li', {}, `${new Date(r.date).toLocaleString('fr-FR')} · ${r.action}`)))
          : h('p', { class: 'muted' }, 'Rien pour le moment.'))).catch((err) => toast(err.message, true));
      return box;
    },

    rapport: () => {
      const answers = h('div');
      const answerList = () => collection({
        table: 'reponse', parent, title: 'Réponses aux questions de la mission', empty: 'Aucune question reprise.',
        fields: [['question', 'Question', 'textarea', 'required'], ['reponse', 'Réponse', 'large']],
        line: (r) => [h('strong', {}, r.question), h('div', { class: 'muted' }, r.reponse ? Markup.strip(r.reponse).slice(0, 140) : 'Sans réponse')],
      });
      answers.append(answerList());
      return h('div', {},
      h('p', { class: 'muted' }, 'Variables utilisables dans les textes : {{dossier.reference}}, {{dossier.numero_parquet}}, {{dossier.juridiction}}, {{dossier.magistrat}}, {{expert.nom}}, {{personne.nom}}, {{pieces.liste}}.'),
      button('Version pseudonymisée', async () => { if (leave()) await showPseudonyms(id); }),
      button('Reprendre les questions de la mission', async () => {
        if (!leave()) return;
        const added = await call('reponse:generate', id);
        answers.replaceChildren(answerList());
        toast(added ? `${added} question(s) reprise(s).` : 'Aucune nouvelle question à reprendre.');
      }),
      answers,
      frozenReports(id),
      h('p', { class: 'muted' }, `Plan adapté au type « ${typeDe(m.type).nom} ». Le document Word reprend le contenu du dossier, comptes rendus d’entretien complets compris. Relisez-le avant envoi.`),
      missionForm([['contexte', 'Contexte', 'large'], ['methodologie', 'Méthodologie', 'large'], ['discussion', 'Discussion', 'large'], ['conclusions', 'Conclusions', 'large']]),
      button('Exporter le rapport Word', async () => {
        if (unsaved()) throw new Error('Enregistrez vos modifications avant d’exporter.');
        if (await call('report:export', id)) { toast('Rapport exporté. Le fichier Word n’est pas chiffré.'); }
      }, 'primary'),
      button('Exporter le rapport OpenDocument (.odt)', async () => {
        if (unsaved()) throw new Error('Enregistrez vos modifications avant d’exporter.');
        if (await call('report:export', id, 'odt')) { toast('Rapport exporté. Le fichier n’est pas chiffré.'); }
      }),
      h('div', { class: 'card' },
        h('label', {}, 'Filigrane du PDF (laisser vide pour aucun)', h('input', { type: 'text', id: 'filigrane', value: 'Confidentiel' })),
        button('Exporter le rapport PDF', async () => {
          if (unsaved()) throw new Error('Enregistrez vos modifications avant d’exporter.');
          if (await call('report:pdf', id, document.getElementById('filigrane').value)) { toast('PDF exporté. Il n’est ni chiffré ni protégé par mot de passe.'); }
        }, 'primary')));
    },

    extraits: () => {
      const box = h('div', {}, h('p', {}, 'Chargement…'));
      extractFields(id).then(({ fields, describe }) => box.replaceChildren(
        h('p', { class: 'muted' }, 'Un extrait garde sa source et son statut. Pour le relever depuis une pièce : onglet « Pièces », « Voir le texte », sélectionnez le passage puis « Relever un extrait ».'),
        collection({
          table: 'extrait', parent, title: 'Extraits du dossier', empty: 'Aucun extrait.', fields,
          tone: (x) => (x.statut === 'Fait établi' ? 'etabli' : x.statut === 'Hypothèse de travail' ? 'suppose' : 'rapporte'),
          line: (x) => describe(x),
          extra: (x) => x.piece_id && button('Ouvrir la source', async () => { if (leave()) await showPieceText(id, x.piece_id, x.page); }),
        }))).catch((err) => toast(err.message, true));
      return box;
    },

    matrice: () => {
      const box = h('div', {}, h('p', {}, 'Chargement…'));
      matrixView(id).then((view) => box.replaceChildren(view)).catch((err) => toast(err.message, true));
      return box;
    },

    memoire: () => memoireView(m, parent, missionForm),

    enquete: () => {
      const box = h('div', {}, h('p', {}, 'Chargement…'));
      call('data:list', 'piece', id).then((rows) => box.replaceChildren(
        missionForm([['date_mandat', 'Date du mandat', 'date'], ['type_procedure', 'Procédure concernée'],
          ['justification', 'Intérêt légitime et proportionnalité de l’enquête', 'large'],
          ['conclusions', 'Synthèse des constatations (faits seuls, sans interprétation)', 'large']]),
        h('p', { class: 'muted' }, 'Les sujets surveillés s’ajoutent dans l’onglet « Mission », avec le rôle « Sujet surveillé ». Les photos s’importent dans « Pièces » puis se rattachent à une vacation.'),
        collection({
          table: 'vacation', parent, title: 'Journal de surveillance', empty: 'Aucune vacation.',
          fields: [['date', 'Date', 'date', 'required'], ['debut', 'Heure de début', 'time'], ['fin', 'Heure de fin', 'time'], ['lieu', 'Lieu ou adresse'], ['meteo', 'Météo'],
            ['constat', 'Constatation factuelle', 'large', 'required'],
            ['piece_id', 'Photo ou pièce rattachée', 'select', [['', 'Aucune'], ...rows.map((p) => [p.id, [p.cote, p.titre].filter(Boolean).join(' – ')])]]],
          line: (v) => [h('strong', {}, [v.date.split('-').reverse().join('/'), v.debut && `de ${v.debut}`, v.fin && `à ${v.fin}`, v.lieu].filter(Boolean).join(' ')), h('div', { class: 'muted' }, v.constat.slice(0, 160))],
        }))).catch((err) => toast(err.message, true));
      return box;
    },

    contradictoire: () => h('div', {},
      missionForm([['minute', 'N° de minute'], ['consignation_date', 'Consignation versée le', 'date'], ['consignation_montant', 'Montant consigné en euros', 'number'], ['consignation_complement', 'Consignation complémentaire demandée en euros', 'number'],
        ['prerapport_date', 'Note de synthèse envoyée le', 'date'], ['dires_limite', 'Date limite des dires', 'date'], ['developpement', 'Constatations techniques et analyses', 'large']]),
      collection({
        table: 'reunion', parent, title: 'Réunions d’expertise', empty: 'Aucune réunion.',
        fields: [['date', 'Date', 'date', 'required'], ['lieu', 'Lieu'], ['objet', 'Objet'], ['presents', 'Personnes présentes', 'textarea']],
        line: (x) => [h('strong', {}, [x.date.split('-').reverse().join('/'), x.objet].filter(Boolean).join(' – ')), h('div', { class: 'muted' }, x.lieu || '')],
      }),
      collection({
        table: 'scelle', parent, title: 'Scellés et prélèvements', empty: 'Aucun scellé.',
        fields: [['numero', 'Numéro du scellé', 'text', 'required'], ['description', 'Description'], ['etat', 'État à la réception', 'select', ['', 'Intact', 'Brisé', 'Sans objet'].map((v) => [v, v || 'Choisir…'])], ['date_ouverture', 'Date d’ouverture', 'date'], ['date_restitution', 'Date de restitution', 'date']],
        line: (x) => [h('strong', {}, x.numero), h('div', { class: 'muted' }, [x.description, x.etat].filter(Boolean).join(' · '))],
      }),
      collection({
        table: 'dire', parent, title: 'Dires des parties', empty: 'Aucun dire.',
        fields: [['avocat', 'Avocat ou partie', 'text', 'required'], ['date_reception', 'Reçu le', 'date'], ['resume', 'Résumé de l’observation', 'textarea', 'required'], ['reponse', 'Réponse de l’expert', 'large']],
        line: (x) => [h('strong', {}, x.avocat), h('div', { class: 'muted' }, x.reponse ? 'Répondu' : 'Sans réponse')],
      })),

    conseil: () => missionForm([['analyse_risques', 'Diagnostic et analyse des risques', 'large'], ['recommandations', 'Préconisations opérationnelles, par priorité', 'large']]),

    temps: () => {
      const total = h('p', { class: 'total' });
      const update = async () => {
        const min = (await call('data:list', 'temps', id)).reduce((s, r) => s + r.minutes, 0);
        const amount = m.taux_horaire ? ` · honoraires indicatifs : ${(min / 60 * m.taux_horaire).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })}` : '';
        total.textContent = `Total : ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}${amount}`;
      };
      const list = collection({
        table: 'temps', parent, title: 'Temps passé', empty: 'Aucun temps saisi.',
        fields: [['date', 'Date', 'date'], ['activite', 'Activité', 'suggest', () => ACTIVITES], ['minutes', 'Durée (minutes)', 'number', 'required'], ['facture', 'Déjà facturé', 'select', [['0', 'Non'], ['1', 'Oui']]]],
        line: (r) => { update(); return `${frDate(r.date)} · ${r.activite} · ${r.minutes} min${r.auto ? ' · automatique' : ''}${r.facture ? ' · facturé' : ''}`; },
      });
      update();
      return h('div', {}, stopwatch(id), list, total,
        h('details', { class: 'card' }, h('summary', {}, 'Comptage automatique du temps (aussi dans Paramètres)'), automaticTime()));
    },
  };

  // Le focus reste sur l'onglet choisi, pour parcourir le dossier au clavier.
  queueMicrotask(() => root.querySelector('.contenu-dossier') && root.querySelector('.rubriques [aria-current]')?.focus());
  layout('missions',
    h('div', { class: 'entete-dossier' },
      h('h1', {}, `${m.reference} · ${m.titre}`),
      h('p', { class: 'puces' },
        h('span', { class: 'puce type' }, typeDe(m.type).nom),
        badge(m.statut),
        m.echeance && h('span', { class: `puce ${m.echeance < today() && !isClosed(m) ? 'urgent' : ''}` }, `Échéance ${frDate(m.echeance)}`))),
    h('div', { class: 'dossier' },
      dossierMenu(tabs, tab, async (key) => { if (leave()) await showMission(id, key); }),
      h('div', { class: 'contenu-dossier' }, views[tab]())));
  minuteur.sur(id, ACTIVITES_AUTO[tab]);
}

// ── Mémoire de frais de justice ────────────────────────
function memoireView(m, parent, missionForm) {
  const box = h('div', {}, h('p', {}, 'Chargement…'));
  call('chorus:lists').then((refs) => box.replaceChildren(memoireContent(m, parent, missionForm, refs))).catch((err) => toast(err.message, true));
  return box;
}

const choices = (list) => [['', 'Choisir…'], ...list];

function memoireContent(m, parent, missionForm, refs) {
  const id = m.id;
  const total = h('p', { role: 'status' });
  const CATEGORIES_FRAIS = ['Honoraires au tarif réglementé', 'Honoraires sur devis accepté', 'Indemnité kilométrique', 'Frais sur justificatif'];
  const update = async () => {
    const [lines, expert] = await Promise.all([call('data:list', 'frais', id), call('data:get', 'cabinet', 1)]);
    const ht = lines.reduce((s, l) => s + Math.round(l.quantite * l.prix_unitaire * 100), 0);
    const ttc = ht + Math.round(ht * (expert.tva_taux || 0) / 100);
    total.textContent = `Total à payer : ${euros(ttc / 100)}`;
  };
  return h('div', {},
    h('p', { class: 'muted' }, 'Pour les missions ordonnées ou requises par la justice. Aucun tarif n’est fourni : vérifiez les barèmes en vigueur. Le PDF sert à saisir le mémoire sur Chorus Pro, aucun fichier XML n’est produit.'),
    missionForm([['acte_nature', 'Nature de l’acte', 'select', [['', 'Choisir…'], 'Ordonnance', 'Réquisition']], ['acte_date', 'Date de l’acte', 'date'],
      ['chorus_juridiction', 'Juridiction destinataire (liste Chorus Pro)', 'select', choices(refs.juridictions)],
      ['code_service', 'Code service Chorus Pro de la juridiction'],
      ['texte_ref', 'Texte de référence', 'select', choices(refs.textes)],
      ['autorite', 'Autorité requérante', 'select', choices(refs.autorites)],
      ['date_prestation', 'Date de la prestation', 'date']]),
    collection({
      table: 'frais', parent, title: 'Lignes du mémoire', empty: 'Aucune ligne.', changed: update,
      fields: async (row) => {
        const [expert, prestations] = await Promise.all([call('data:get', 'cabinet', 1), call('chorus:prestations', id)]);
        // Le taux kilométrique des paramètres préremplit le prix d'une ligne de déplacement.
        const prefill = (value, el) => {
          if (value === 'Indemnité kilométrique' && !el.elements.prix_unitaire.value && expert.taux_km) el.elements.prix_unitaire.value = expert.taux_km;
        };
        return [['categorie', 'Nature', 'select', CATEGORIES_FRAIS, prefill], ['libelle', 'Désignation', 'text', 'required'], ['quantite', 'Quantité (actes, heures ou kilomètres)', 'number', 'required'], ['prix_unitaire', 'Prix unitaire en euros', 'number', 'required'], ['prestation', prestations.length ? 'Type de prestation Chorus Pro (lignes d’honoraires)' : 'Type de prestation Chorus Pro : ce texte, cette catégorie et cette autorité ne sont pas associés dans le référentiel, vérifiez-les', 'select',
          // Un type déjà saisi reste visible, pour ne pas l'effacer en silence.
          [...choices(prestations), ...(row.prestation && !prestations.some((p) => p[0] === row.prestation) ? [[row.prestation, `${row.prestation} (non prévu)`]] : [])]]];
      },
      line: (r) => [h('strong', {}, r.libelle), h('div', { class: 'muted' }, `${r.categorie} · ${r.quantite} × ${r.prix_unitaire} €`)],
    }),
    total,
    button('Exporter le mémoire en PDF', async () => {
      if (unsaved()) throw new Error('Enregistrez vos modifications avant d’exporter.');
      const missing = await call('memoire:check', id);
      if (missing.length && !window.confirm(`Informations manquantes :\n- ${missing.join('\n- ')}\n\nExporter quand même ?`)) return;
      if (await call('memoire:pdf', id)) toast('Mémoire exporté en PDF.');
    }, 'primary'),
    h('h2', {}, 'Saisie sur le portail Chorus Pro'),
    h('p', { class: 'muted' }, 'Une petite fenêtre reste au-dessus du navigateur, avec les champs dans l’ordre du formulaire et un bouton « Copier » pour chacun.'),
    button('Saisie guidée Portail', async () => {
      if (unsaved()) throw new Error('Enregistrez vos modifications avant d’ouvrir la saisie guidée.');
      await call('guide:open', id);
    }));
}

// ── Comptage automatique ───────────────────────────────
function automaticTime() {
  const box = h('input', { type: 'checkbox' });
  const delay = h('select', {}, [5, 10, 15].map((n) => h('option', { value: n }, `${n} minutes`)));
  call('suivi:state').then((s) => { box.checked = s.actif; delay.value = s.delai; minuteur.delai = s.delai * 60000; });
  delay.addEventListener('change', guard(async () => {
    await call('suivi:delay', Number(delay.value));
    minuteur.delai = delay.value * 60000;
    toast('Délai enregistré.');
  }));
  box.addEventListener('change', guard(async () => {
    await call('suivi:enable', box.checked);
    toast(box.checked ? 'Le temps est compté automatiquement.' : 'Comptage automatique désactivé.');
  }));
  return h('div', {},
    h('label', { class: 'check' }, box, ' Compter le temps automatiquement quand je travaille dans un dossier'),
    h('label', {}, 'Arrêter de compter après ce délai sans action', delay),
    h('p', { class: 'muted' }, 'La lecture d’un enregistrement compte. Le comptage s’arrête aussi quand la fenêtre passe au second plan, et tant que le chronomètre tourne. Vérifiez ces lignes avant de facturer.'));
}

function showTimeSettings() {
  layout('comptage', h('h1', {}, 'Comptage du temps'), h('div', { class: 'card' }, automaticTime()));
}

// ── Chronomètre ────────────────────────────────────────
const ACTIVITES = ['Étude des pièces', 'Lecture des pièces', 'Entretien', 'Préparation d’un entretien', 'Analyse', 'Recherches', 'Rédaction du rapport', 'Enquête sur place', 'Déplacement', 'Audience', 'Réunion', 'Gestion du dossier'];

function stopwatch(missionId) {
  const box = h('div', { class: 'card' });
  const draw = async () => {
    const running = await call('chrono:state');
    if (running && running.mission_id === missionId) {
      box.replaceChildren(
        h('p', { role: 'status' }, `Chronomètre lancé à ${new Date(running.debut).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} : ${running.activite}`),
        button('Arrêter et enregistrer', async () => {
          if (!leave()) return;
          await call('chrono:stop');
          await showMission(missionId, 'temps');
          toast('Temps enregistré.');
        }, 'primary'));
    } else if (running) {
      box.replaceChildren(h('p', {}, `Un chronomètre tourne sur le dossier ${running.reference}.`), button('Ouvrir ce dossier', () => showMission(running.mission_id, 'temps')));
    } else {
      const activity = h('input', { type: 'text', 'data-outil': true, value: 'Étude des pièces' });
      const known = suggestions(activity, 'Activité à chronométrer');
      known.fill(ACTIVITES);
      box.replaceChildren(h('div', { class: 'propose' }, h('label', {}, 'Activité à chronométrer', activity), known),
        button('Démarrer le chronomètre', async () => { await call('chrono:start', missionId, activity.value); await draw(); box.querySelector('button').focus(); }, 'primary'));
    }
  };
  draw().catch((err) => toast(err.message, true));
  return box;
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
        : h('p', { class: 'muted' }, 'Créez d’abord une grille dans « Paramètres », « Grilles et trames ».'),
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
        h('h2', {}, h('span', { class: `etiquette-sens ${c.nature === 'Risque' ? 'contre' : 'pour'}` }, c.nature === 'Risque' ? 'Risque' : 'Protection'), ` ${c.libelle}`),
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
    pilotModels(),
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
      fields: [['nom', 'Nom', 'text', 'required'], ['type_entretien', 'Type d’entretien', 'select', window.Missions.TYPES_ENTRETIEN], ['contenu', 'Rubriques (une par ligne ; les lignes « - » qui suivent une rubrique servent de repères)', 'textarea']],
      line: (r) => [h('strong', {}, r.nom), h('div', { class: 'muted' }, r.type_entretien || 'Type non précisé')],
    }));
}

// ── Sécurité ───────────────────────────────────────────
async function showSettings() {
  const [backup, safety] = await Promise.all([call('backup:state'), call('safety:state')]);
  const when = (date) => (date ? new Date(date).toLocaleString('fr-FR') : 'jamais');
  const results = h('div', { role: 'status' });
  const dates = h('p', {});
  const showDates = (s) => { dates.textContent = `Dernière vérification des fichiers : ${when(s.verification)}. Dernier essai de sauvegarde réussi : ${when(s.restauration)}.`; };
  showDates(safety);
  const show = async (title, r) => {
    results.replaceChildren(...[
      h('p', { class: r.problems.length ? 'late' : '' }, `${title} : ${r.missions} mission(s), ${r.pieces} fichier(s) relu(s), ${r.problems.length ? `${r.problems.length} anomalie(s)` : 'aucune anomalie'}.`),
      r.problems.length > 0 && h('ul', { class: 'late' }, r.problems.map((p) => h('li', {}, p))),
    ].filter(Boolean));
    showDates(await call('safety:state'));
  };
  const testPassword = h('input', { type: 'password', autocomplete: 'off' });
  const keyPassword = h('input', { type: 'password', autocomplete: 'off' });
  const keyBox = h('div');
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
    h('h2', {}, 'Vérifications'),
    h('div', { class: 'card' },
      dates,
      button('Vérifier la base et les fichiers', async () => { await show('Base en cours', await call('safety:verify')); }, 'primary'),
      h('p', {}, 'Tester une sauvegarde l’ouvre et la relit en entier, sans rien remplacer.'),
      h('label', {}, 'Mot de passe de la sauvegarde', testPassword),
      button('Tester une sauvegarde', async () => {
        if (!testPassword.value) throw new Error('Saisissez le mot de passe de la sauvegarde.');
        const r = await call('safety:test-backup', testPassword.value);
        if (r) { testPassword.value = ''; await show('Sauvegarde testée', r); }
      }),
      results),
    h('h2', {}, 'Clé de secours'),
    h('div', { class: 'card' },
      h('p', {}, safety.secours
        ? 'Une clé de secours existe. En créer une nouvelle annule l’ancienne pour la base en cours (les anciennes sauvegardes gardent l’ancienne).'
        : 'Aucune clé de secours. Elle permet de choisir un nouveau mot de passe si vous l’oubliez.'),
      h('p', { class: 'muted' }, 'Qui détient la clé et le fichier de la base peut tout lire. Notez-la sur papier et rangez-la à part, jamais sur le même ordinateur.'),
      h('label', {}, 'Mot de passe actuel', keyPassword),
      button('Créer une clé de secours', async () => {
        if (!keyPassword.value) throw new Error('Saisissez votre mot de passe.');
        const key = await call('safety:recovery-key', keyPassword.value);
        keyPassword.value = '';
        keyBox.replaceChildren(
          h('p', { class: 'late' }, 'Notez cette clé maintenant : elle ne sera plus jamais affichée.'),
          h('p', { class: 'secret' }, key),
          button('Je l’ai notée', showSettings));
      }),
      keyBox),
    h('h2', {}, 'Changer d’ordinateur'),
    h('div', { class: 'card' }, h('ol', {},
      h('li', {}, 'Créez une sauvegarde manuelle sur une clé USB.'),
      h('li', {}, 'Installez le logiciel sur le nouvel ordinateur.'),
      h('li', {}, 'Sur le premier écran, saisissez le mot de passe puis « Restaurer une sauvegarde ».'),
      h('li', {}, 'Vérifiez les fichiers ici, réglez la sauvegarde automatique, puis seulement effacez l’ancien poste.'))),
    h('h2', {}, 'Mot de passe'), el,
    h('p', { class: 'muted' }, 'Le logiciel se verrouille après 15 minutes sans activité. Ctrl+L masque immédiatement l’écran sans perdre les saisies en cours.'));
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
