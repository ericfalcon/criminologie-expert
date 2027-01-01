'use strict';

// Export d'un dossier entier, lisible sans le logiciel, et clôture.
const fs = require('fs');
const path = require('path');
const repo = require('./repo');
const report = require('./report');
const vault = require('./vault');
const versions = require('./versions');
const { sha256, fileHash } = require('./integrity');

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const safe = (s) => String(s || '').replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim().slice(-80) || 'fichier';
const label = (s) => s.replace(/_/g, ' ');

const TITLES = { mission: 'Mission', contact: 'Commanditaire', acteur: 'Parties et intervenants', piece: 'Pièces', evenement: 'Chronologie', extrait: 'Extraits', entretien: 'Entretiens', facteur: 'Passage à l’acte', dimension: 'Dimensions', evaluation: 'Évaluations', cotation: 'Cotations', constat: 'Constats', seance: 'Séances', rapprochement: 'Contradictions et corroborations', hypothese: 'Hypothèses', element: 'Éléments pour et contre', lacune: 'Ce qui manque pour conclure', echange: 'Échanges', attendue: 'Pièces attendues', convocation: 'Convocations et présences', diffusion: 'Transmissions de pièces', piece_version: 'Anciennes versions des pièces', piece_note: 'Annotations des pièces', rapport_version: 'Rapports figés', tache: 'Tâches', controle: 'Liste de contrôle', decision: 'Décisions', etape: 'Étape', temps: 'Temps passé', journal: 'Journal' };

// Toutes les tables liées à la mission sont reprises, y compris celles ajoutées plus tard.
function collect(db, missionId) {
  const mission = db.prepare('SELECT * FROM mission WHERE id = ?').get(missionId);
  if (!mission) throw new Error('Mission introuvable.');
  const tables = { mission: [mission] };
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'texte_fts%' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
  for (const name of names) {
    const cols = db.pragma(`table_info(${name})`).map((c) => c.name);
    if (!cols.includes('mission_id')) continue;
    const kept = cols.filter((c) => !['fichier', 'coffre', 'coffre_cle', 'contenu'].includes(c)).join(', ');
    tables[name] = db.prepare(`SELECT ${kept} FROM ${name} WHERE mission_id = ?`).all(missionId);
  }
  tables.piece_version = db.prepare('SELECT v.id, v.piece_id, v.numero, v.fichier_nom, v.empreinte, v.empreinte_le, v.remplacee_le FROM piece_version v JOIN piece p ON p.id = v.piece_id WHERE p.mission_id = ? ORDER BY v.piece_id, v.numero').all(missionId);
  tables.contact = db.prepare('SELECT * FROM contact WHERE id = ?').all(mission.contact_id);
  tables.etape = db.prepare('SELECT * FROM etape WHERE id = ?').all(mission.etape_id);
  tables.dimension = db.prepare('SELECT * FROM dimension').all();
  tables.cotation = db.prepare('SELECT c.* FROM cotation c JOIN evaluation e ON e.id = c.evaluation_id WHERE e.mission_id = ?').all(missionId);
  return tables;
}

function index(tables, files) {
  const m = tables.mission[0];
  const table = (name, rows) => {
    const cols = Object.keys(rows[0]).filter((c) => rows.some((r) => r[c] !== null && r[c] !== ''));
    return `<h2>${esc(TITLES[name] || label(name))}</h2>` + rows.map((r) => `<dl>${cols.filter((c) => r[c] !== null && r[c] !== '')
      .map((c) => `<dt>${esc(label(c))}</dt><dd>${esc(r[c])}</dd>`).join('')}</dl>`).join('');
  };
  const order = ['mission', 'contact', 'acteur', 'piece', 'evenement', 'extrait'];
  const names = [...order, ...Object.keys(tables).filter((n) => !order.includes(n))].filter((n) => tables[n]?.length);
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(`${m.reference} – ${m.titre}`)}</title>
<style>body{font-family:sans-serif;max-width:52rem;margin:auto;padding:1rem;line-height:1.5}dl{border-top:1px solid #999;display:grid;grid-template-columns:12rem 1fr;gap:.2rem 1rem}dt{font-weight:bold}dd{margin:0;white-space:pre-wrap}</style></head><body>
<h1>${esc(`${m.reference} – ${m.titre}`)}</h1>
<p>Dossier confidentiel. Cet export n’est pas chiffré.</p>
<h2>Fichiers</h2><ul>${files.map((f) => `<li><a href="${esc(f.split('/').map(encodeURIComponent).join('/'))}">${esc(f)}</a></li>`).join('')}</ul>
${names.map((n) => table(n, tables[n])).join('\n')}
</body></html>
`;
}

// Écrit le dossier dans un sous-dossier neuf de `parent`. Il n'est renommé qu'une fois complet.
async function exportMission(db, missionId, parent, now = new Date()) {
  const tables = collect(db, missionId);
  const m = tables.mission[0];
  const stamp = now.toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '');
  const target = path.join(parent, `dossier-${safe(m.reference).replace(/ /g, '_')}-${stamp}`);
  if (fs.existsSync(target)) throw new Error('Cet export existe déjà.');
  // Un dossier de travail neuf, au nom unique : rien d'existant n'est effacé.
  const work = fs.mkdtempSync(`${target}.partiel-`);
  try {
    const result = await writeExport(db, missionId, tables, work, now);
    fs.renameSync(work, target);
    repo.log(db, missionId, `Dossier exporté en entier (${result.files} fichiers, non chiffré)`);
    return { folder: target, ...result };
  } catch (err) {
    // Un export interrompu ne laisse pas de pièces en clair derrière lui.
    try {
      fs.rmSync(work, { recursive: true, force: true });
    } catch {
      throw new Error(`${err.message} Des fichiers en clair restent dans ${work} : supprimez ce dossier.`);
    }
    throw err;
  }
}

async function writeExport(db, missionId, tables, work, now) {
  const m = tables.mission[0];
  const hashes = [];
  const warnings = [];
  const add = (name, data) => {
    const file = path.join(work, ...name.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    // Relu sur le support : l'empreinte est celle de ce qui a réellement été écrit.
    const written = sha256(fs.readFileSync(file));
    if (written !== sha256(data)) throw new Error(`Écriture défectueuse : ${name}. Vérifiez le support.`);
    hashes.push([written, name]);
  };
  const read = db.prepare('SELECT fichier, coffre, coffre_cle, taille FROM piece WHERE id = ?');
  for (const p of tables.piece) {
    if (!p.fichier_nom) continue;
    const name = `pieces/${p.id}-${safe(p.fichier_nom)}`;
    const row = read.get(p.id);
    const altered = () => warnings.push(`La pièce « ${p.titre} » ne correspond plus à l’empreinte notée à l’import.`);
    if (row.coffre) {
      const file = path.join(work, ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const hash = vault.extract(vault.locate(db.name, row.coffre), row.coffre_cle, row.taille, file);
      if (p.empreinte && hash !== p.empreinte) altered();
      hashes.push([hash, name]);
    } else {
      if (p.empreinte && sha256(row.fichier) !== p.empreinte) altered();
      add(name, row.fichier);
    }
    p.fichier_exporte = name;
    // Le texte est écrit page après page : il peut être plus gros que la mémoire disponible.
    const file = path.join(work, 'textes', `${p.id}.txt`);
    let output = null;
    for (const t of db.prepare('SELECT page, texte FROM texte_piece WHERE piece_id = ? ORDER BY page').iterate(p.id)) {
      if (output === null) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        output = fs.openSync(file, 'w');
      }
      fs.writeSync(output, `--- Page ${t.page} ---\n${t.texte}\n\n`);
    }
    if (output !== null) {
      fs.closeSync(output);
      hashes.push([fileHash(file), `textes/${p.id}.txt`]);
    }
  }
  for (const v of tables.piece_version) {
    const name = `pieces/versions/${v.piece_id}-v${v.numero}-${safe(v.fichier_nom)}`;
    const row = versions.one(db, v.id);
    if (row.coffre) {
      const file = path.join(work, ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const hash = vault.extract(vault.locate(db.name, row.coffre), row.coffre_cle, row.taille, file);
      if (v.empreinte && hash !== v.empreinte) warnings.push(`La version ${v.numero} de « ${row.titre} » ne correspond plus à son empreinte.`);
      hashes.push([hash, name]);
    } else add(name, row.fichier);
    v.fichier_exporte = name;
  }
  for (const r of tables.rapport_version || []) {
    const name = `rapports/${r.id}-${safe(r.nom)}.docx`;
    add(name, await report.docxBuffer(versions.decode(versions.frozen(db, r.id).contenu)));
    r.fichier_exporte = name;
  }
  add('rapport.docx', await report.toBuffer(db, missionId));
  add('donnees.json', `${JSON.stringify({ format: 'criminologie-expert/dossier', version: 1, exporte_le: now.toISOString(), tables }, null, 2)}\n`);
  add('index.html', index(tables, hashes.map(([, name]) => name)));
  add('LISEZ-MOI.txt', [
    `Dossier ${m.reference} – ${m.titre}`,
    `Exporté le ${now.toLocaleString('fr-FR')}. Confidentiel : cet export n’est PAS chiffré.`,
    '',
    'index.html : tout le dossier, à ouvrir dans un navigateur.',
    'donnees.json : les mêmes données, table par table (format criminologie-expert/dossier, version 1).',
    'pieces/ : les fichiers joints, tels qu’importés. textes/ : le texte lu dans ces fichiers.',
    'rapport.docx : le rapport dans son état au moment de l’export.',
    'empreintes.txt : empreintes SHA-256 des fichiers (vérification : sha256sum -c empreintes.txt).',
    'Une empreinte montre qu’un fichier n’a pas changé depuis son calcul ; elle ne prouve pas son origine.',
    ...(warnings.length ? ['', 'ATTENTION :', ...warnings] : []),
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(work, 'empreintes.txt'), hashes.map(([h, name]) => `${h}  ${name}\n`).join(''));
  return { files: hashes.length, warnings };
}

// Points à regarder avant de clore. Aucun n'est bloquant : le praticien juge.
function checks(db, missionId, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const m = db.prepare('SELECT * FROM mission WHERE id = ?').get(missionId);
  const count = (sql, ...args) => db.prepare(sql).get(missionId, ...args).n;
  const out = [];
  const add = (ok, done, todo) => out.push({ ok, texte: ok ? done : todo });
  const logged = (start) => count('SELECT count(*) AS n FROM journal WHERE mission_id = ? AND action LIKE ?', `${start}%`) > 0;
  add(logged('Rapport exporté'), 'Le rapport a été exporté.', 'Aucun export du rapport au journal.');
  add(logged('Dossier exporté'), 'Le dossier entier a été exporté.', 'Le dossier entier n’a pas été exporté.');
  const unbilled = count('SELECT count(*) AS n FROM temps WHERE mission_id = ? AND facture = 0');
  add(!unbilled, 'Aucun temps à facturer.', `${unbilled} ligne(s) de temps non facturée(s).`);
  const open = count("SELECT count(*) AS n FROM reponse WHERE mission_id = ? AND coalesce(trim(reponse), '') = ''");
  add(!open, 'Aucune question sans réponse.', `${open} question(s) sans réponse.`);
  const dires = count("SELECT count(*) AS n FROM dire WHERE mission_id = ? AND coalesce(trim(reponse), '') = ''");
  add(!dires, 'Aucun dire sans réponse.', `${dires} dire(s) sans réponse.`);
  const seals = count("SELECT count(*) AS n FROM scelle WHERE mission_id = ? AND coalesce(date_restitution, '') = ''");
  add(!seals, 'Aucun scellé à restituer.', `${seals} scellé(s) sans date de restitution.`);
  const empty = count('SELECT count(*) AS n FROM piece WHERE mission_id = ? AND fichier IS NULL AND coffre IS NULL');
  add(!empty, 'Toutes les pièces ont un fichier.', `${empty} pièce(s) sans fichier.`);
  const due = [m.echeance, m.date_audience].filter((d) => d && d >= today).length
    + count('SELECT count(*) AS n FROM evaluation WHERE mission_id = ? AND prochaine >= ?', today);
  add(!due, 'Aucune échéance à venir.', `${due} échéance(s), audience(s) ou réévaluation(s) à venir.`);
  const tasks = count("SELECT count(*) AS n FROM tache WHERE mission_id = ? AND etat <> 'Faite'");
  add(!tasks, 'Aucune tâche ouverte.', `${tasks} tâche(s) ouverte(s).`);
  const unchecked = count('SELECT count(*) AS n FROM controle WHERE mission_id = ? AND fait = 0');
  add(!unchecked, 'Aucun point de contrôle en attente.', `${unchecked} point(s) de la liste de contrôle à faire.`);
  const awaited = count("SELECT count(*) AS n FROM attendue WHERE mission_id = ? AND etat = 'Attendue'");
  add(!awaited, 'Aucune pièce encore attendue.', `${awaited} pièce(s) demandée(s) et pas reçue(s).`);
  add(!count('SELECT count(*) AS n FROM chrono WHERE mission_id = ?'), 'Aucun chronomètre en cours.', 'Un chronomètre est en cours sur ce dossier.');
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function close(db, missionId, { conservation, note }, now = new Date()) {
  if (!DATE.test(conservation || '')) throw new Error('Indiquez la date de fin de conservation.');
  const parsed = new Date(`${conservation}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== conservation) throw new Error('Cette date de conservation n’existe pas.');
  db.transaction(() => {
    const res = db.prepare("UPDATE mission SET statut = 'Archivée', cloture_le = ?, conservation_jusqu = ?, cloture_note = ? WHERE id = ? AND cloture_le IS NULL")
      .run(now.toISOString().slice(0, 10), conservation, String(note || '').trim() || null, missionId);
    if (!res.changes) throw new Error('Ce dossier est déjà clos.');
    repo.log(db, missionId, `Dossier clos, conservation prévue jusqu’au ${conservation}`, now);
  })();
}

function reopen(db, missionId, reason, now = new Date()) {
  const why = String(reason || '').trim();
  if (!why) throw new Error('Indiquez le motif de la réouverture.');
  db.transaction(() => {
    const res = db.prepare("UPDATE mission SET statut = 'En cours', cloture_le = NULL, conservation_jusqu = NULL WHERE id = ? AND cloture_le IS NOT NULL").run(missionId);
    if (!res.changes) throw new Error('Ce dossier n’est pas clos.');
    repo.log(db, missionId, `Dossier rouvert : ${why}`, now);
  })();
}

// Dossiers clos dont la durée de conservation choisie est passée. Rien n'est supprimé seul.
const expired = (db, now = new Date()) => db.prepare('SELECT id, reference, titre, conservation_jusqu FROM mission WHERE cloture_le IS NOT NULL AND conservation_jusqu < ? ORDER BY conservation_jusqu')
  .all(now.toISOString().slice(0, 10));

module.exports = { exportMission, checks, close, reopen, expired };
