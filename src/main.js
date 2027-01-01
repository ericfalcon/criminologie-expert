'use strict';

const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, utilityProcess, shell } = require('electron');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { pathToFileURL } = require('url');

const store = require('./core/db');
const repo = require('./core/repo');
const report = require('./core/report');
const demo = require('./core/demo');
const memoire = require('./core/memoire');
const chorus = require('./core/chorus');
const pseudonym = require('./core/pseudonym');
const archive = require('./core/archive');
const pilot = require('./core/pilot');
const mail = require('./core/mail');
const trace = require('./core/trace');
const versions = require('./core/versions');
const notes = require('./core/notes');
const classer = require('./core/classer');
const suivi = require('./core/suivi');
const media = require('./core/media');
const odt = require('./core/odt');

// Les trois formats d'un document exporté.
const FORMATS = { docx: 'Document Word', odt: 'Document OpenDocument', pdf: 'Document PDF' };
const formatOf = (format) => (Object.hasOwn(FORMATS, format) ? format : 'pdf');
const render = async (doc, format, watermark) => {
  if (format === 'docx') return report.docxBuffer(doc);
  return format === 'odt' ? odt.toBuffer(doc) : printPdf(report.toPrint(doc, watermark));
};
const analyse = require('./core/analyse');
const integrity = require('./core/integrity');
const recovery = require('./core/recovery');
const vault = require('./core/vault');

const donnees = require('./core/donnees');
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR || (app.isPackaged ? donnees.folderOf(process.execPath) : undefined);
app.setPath('userData', (!portableDir && process.env.CRIMINOLOGIE_DATA_DIR) || donnees.dataDir({ appData: app.getPath('appData'), portableDir }));

const PAGE = path.join(__dirname, 'renderer', 'index.html');
let win = null;
// Avant que l'application soit prête : le lecteur de sons et de vidéos lit ce schéma.
protocol.registerSchemesAsPrivileged([{ scheme: 'piece', privileges: { standard: true, secure: true, stream: true } }]);

let db = null;

// Lecture du texte des pièces, une à la fois, dans un processus séparé.
let reader = null;
let reading = null;
let readerIsNode = false;

function notify(id) {
  if (win && !win.isDestroyed()) win.webContents.send('text:changed', repo.get(db, 'piece', id));
}

let viewer = null;
let viewerIsNode = false;
let ticket = 0;
const waiting = new Map();

function stopViewer() {
  const child = viewer;
  viewer = null;
  for (const w of waiting.values()) w.reject(new Error('L’affichage a été interrompu.'));
  waiting.clear();
  child?.kill();
}

// Une page d'un PDF, dessinée par un processus séparé.
function renderPage(pieceId, page, zone) {
  const job = repo.fileJob(opened(), pieceId);
  if (!/\.(pdf|jpe?g|png|webp)$/i.test(job.name)) throw new Error('Seuls les PDF et les images s’annotent.');
  const large = !!job.coffre && job.coffre.size > vault.LIMITS.electron;
  if (viewer && viewerIsNode !== large) stopViewer();
  if (!viewer) {
    const child = large ? forkNode('viewer.js') : utilityProcess.fork(path.join(__dirname, 'core', 'viewer.js'), [], { serviceName: 'Affichage des pièces' });
    viewerIsNode = large;
    child.on('message', (message) => {
      const w = waiting.get(message.ticket);
      if (!w) return;
      waiting.delete(message.ticket);
      if (message.error) w.reject(new Error(message.error));
      else w.resolve(message.page);
    });
    child.on('exit', () => { if (child === viewer) stopViewer(); });
    viewer = child;
  }
  return new Promise((resolve, reject) => {
    const number = ++ticket;
    const timer = setTimeout(stopViewer, 90000);
    waiting.set(number, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    const request = { ...job, ticket: number, page, zone };
    if (large) viewer.send(request);
    else viewer.postMessage(request);
  });
}

function stopReading() {
  const child = reader;
  reader = null;
  reading = null;
  child?.kill();
}

function finish(id, state) {
  if (state === 'lu') repo.finishReading(db, id);
  else repo.setTextState(db, id, state);
  reading = null;
  notify(id);
  readNext();
}

function readNext() {
  if (!db || reading !== null) return;
  const job = repo.nextToRead(db);
  if (!job) return;
  // Un très gros PDF est confié au Node livré avec le logiciel, qui n'a pas la limite de mémoire d'Electron.
  const large = !!job.coffre && job.coffre.size > vault.LIMITS.electron && /\.pdf$/i.test(job.name);
  if (reader && readerIsNode !== large) stopReading();
  if (!reader) {
    const child = large ? forkNode() : utilityProcess.fork(path.join(__dirname, 'core', 'reader.js'), [], { serviceName: 'Lecture des pièces' });
    readerIsNode = large;
    let since = 0;
    child.on('message', (message) => {
      // Un message d'un processus arrêté (verrouillage, fichier remplacé) est ignoré.
      if (child !== reader || !db || message.id !== reading) return;
      if (message.page) {
        repo.savePage(db, message.id, message.page);
        // Au début puis de temps en temps : des milliers de pages n'inondent pas l'interface.
        if (++since <= 5 || since % 25 === 0) notify(message.id);
        const ack = { ack: true };
        if (large) child.send(ack);
        else child.postMessage(ack);
      } else if (message.error) finish(message.id, `échec : ${message.error}`);
      else finish(message.id, message.supported ? 'lu' : 'format non lu');
    });
    child.on('exit', () => {
      if (child !== reader) return;
      reader = null;
      if (db && reading !== null) finish(reading, 'échec : la lecture s’est interrompue');
    });
    reader = child;
  }
  reading = job.id;
  if (large) reader.send(job);
  else reader.postMessage(job);
}

// Node est livré à côté du logiciel ; ses scripts sont hors de l'archive, qu'il ne sait pas lire.
function forkNode(name = 'reader.js') {
  const script = path.join(__dirname, 'core', name).replace('app.asar', 'app.asar.unpacked');
  const execPath = app.isPackaged ? path.join(process.resourcesPath, process.platform === 'win32' ? 'node.exe' : 'node') : process.env.CRIMINOLOGIE_NODE || 'node';
  const child = require('child_process').fork(script, [], { execPath, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  child.on('error', () => child.emit('exit'));
  return child;
}

// Fenêtre flottante de saisie sur le portail Chorus Pro.
const GUIDE = path.join(__dirname, 'renderer', 'guide.html');
let guide = null; // { window, mission }
let copied = '';

// Selon la version d'Electron, la lecture du presse-papiers est immédiate ou différée.
async function clearClipboard(value) {
  if (await clipboard.readText() === value) await clipboard.clear();
}

function closeGuide() {
  if (guide && !guide.window.isDestroyed()) guide.window.destroy();
  guide = null;
  // La dernière valeur copiée ne reste pas dans le presse-papiers.
  const value = copied;
  copied = '';
  if (value) clearClipboard(value).catch(() => {});
}

const dbFile = () => path.join(app.getPath('userData'), 'dossiers.db');

// Ferme la base, après une sauvegarde automatique si des données ont changé.
// Renvoie un avertissement si la sauvegarde a échoué.
function lock() {
  closeGuide();
  stopReading();
  stopViewer();
  if (!db) return null;
  let warning = null;
  try {
    if (store.hasChanges(db)) store.autoBackup(db, dbFile());
  } catch (err) {
    warning = `La sauvegarde automatique a échoué. ${err.message}`;
  }
  db.close();
  db = null;
  return warning;
}

function opened() {
  if (!db) throw new Error('La base est verrouillée.');
  return db;
}

// Les erreurs sont renvoyées comme des valeurs pour garder un message lisible dans l'interface.
function handle(channel, fn, page = PAGE) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      if (event.senderFrame.url !== pathToFileURL(page).href) throw new Error('Origine refusée.');
      return { ok: true, value: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
}

async function chooseSave(defaultPath, extension, name) {
  const res = await dialog.showSaveDialog(win, { defaultPath, filters: extension ? [{ name, extensions: [extension] }] : [] });
  return res.canceled ? null : res.filePath;
}

async function chooseOpen(filters) {
  const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  return res.canceled ? null : res.filePaths[0];
}

const safeName = (s) => String(s || 'dossier').replace(/[^\p{L}\p{N}._-]+/gu, '_');

handle('session:state', () => ({ exists: fs.existsSync(dbFile()), open: !!db, minPassword: store.MIN_PASSWORD, secours: fs.existsSync(recovery.sidecar(dbFile())) }));
handle('session:create', (password) => {
  fs.mkdirSync(path.dirname(dbFile()), { recursive: true });
  db = store.create(dbFile(), password);
});
handle('text:start', () => readNext());
handle('text:pending', () => repo.unread(opened()));
handle('text:get', (id, target, start) => repo.pieceText(opened(), id, target, start));
handle('text:correct', (id, page, texte) => repo.correctPage(opened(), id, page, texte));
handle('text:retry', (id, force) => {
  if (reading === id) stopReading();
  repo.retryText(opened(), id, force);
  readNext();
});
handle('session:open', (password) => { lock(); db = store.open(dbFile(), password); });
handle('session:lock', lock);
handle('session:verify', (password) => store.verify(dbFile(), password));
handle('session:password', (current, next) => store.changePassword(opened(), dbFile(), current, next));
handle('session:backup', async () => {
  opened();
  const target = await chooseSave(`sauvegarde-${new Date().toISOString().slice(0, 10)}.db`, 'db', 'Sauvegarde');
  if (!target) return null;
  store.backup(dbFile(), target, opened());
  return target;
});
function backupState() {
  const folder = store.autoFolder(opened());
  if (!folder) return { folder: null };
  if (!fs.existsSync(folder)) return { folder, missing: true };
  const last = store.autoBackups(folder).pop();
  if (!last) return { folder, last: null };
  const date = fs.statSync(path.join(folder, last)).mtime;
  return { folder, last: date.toLocaleString('fr-FR'), age: Math.floor((Date.now() - date) / 86400000) };
}

// État de ce qui protège les dossiers contre la perte.
function safety() {
  const s = opened().prepare('SELECT secours_pub, verification_le, verification_ok, restauration_le FROM reglage WHERE id = 1').get();
  return {
    secours: !!s.secours_pub && fs.existsSync(recovery.sidecar(dbFile())),
    verification: s.verification_le,
    verificationOk: !!s.verification_ok,
    restauration: s.restauration_le,
    expires: archive.expired(opened()),
  };
}

handle('safety:state', safety);
handle('safety:verify', () => {
  const result = integrity.check(opened());
  opened().prepare('UPDATE reglage SET verification_le = ?, verification_ok = ? WHERE id = 1').run(new Date().toISOString(), result.problems.length ? 0 : 1);
  return result;
});
handle('safety:test-backup', async (password) => {
  opened();
  const source = await chooseOpen([{ name: 'Sauvegarde', extensions: ['db'] }]);
  if (!source) return null;
  if (path.resolve(source) === path.resolve(dbFile())) throw new Error('Choisissez une sauvegarde, pas la base en cours.');
  const result = store.testBackup(source, password);
  if (!result.problems.length) opened().prepare('UPDATE reglage SET restauration_le = ? WHERE id = 1').run(new Date().toISOString());
  return result;
});
handle('safety:recovery-key', (password) => store.createRecoveryKey(opened(), dbFile(), password));
handle('session:recover', (key, next) => {
  lock();
  store.recover(dbFile(), key, next);
});
// Courriels montrés et pas encore importés : l'interface ne désigne jamais un fichier elle-même.
const pendingMail = new Map();
async function previewMail(missionId, paths) {
  const result = { messages: [], errors: [] };
  pendingMail.clear();
  for (const file of paths) {
    try {
      const msg = await mail.read(file);
      const token = crypto.randomUUID();
      pendingMail.set(token, { missionId, file, empreinte: msg.empreinte });
      result.messages.push({ token, ...mail.preview(opened(), missionId, msg) });
    } catch (err) {
      result.errors.push(`${path.basename(file)} : ${err.message}`);
    }
  }
  return result;
}
handle('mail:choose', async (missionId) => {
  opened();
  const res = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Courriel', extensions: ['eml', 'msg'] }] });
  return res.canceled ? null : previewMail(missionId, res.filePaths);
});
handle('mail:preview', (missionId, paths) => { opened(); return previewMail(missionId, paths); });
handle('mail:import', async (missionId, token, choice) => {
  const pending = pendingMail.get(token);
  if (!pending || pending.missionId !== missionId) throw new Error('Choisissez de nouveau le message.');
  const msg = await mail.read(pending.file);
  if (msg.empreinte !== pending.empreinte) throw new Error('Le fichier a changé depuis son affichage. Choisissez-le de nouveau.');
  mail.importMail(opened(), missionId, msg, choice);
  pendingMail.delete(token);
  readNext();
});
handle('mail:draft', async (missionId, data) => {
  opened();
  // Le brouillon sort de la base chiffrée : le praticien choisit où il est écrit.
  const file = await chooseSave(path.join(app.getPath('documents'), `brouillon-${safeName(data.objet || 'courriel')}.eml`), 'eml', 'Courriel');
  if (!file) return null;
  const { eml } = mail.draft(opened(), missionId, data);
  fs.writeFileSync(file, eml);
  const error = await shell.openPath(file);
  return { file, opened: !error };
});
handle('mail:sent', (id) => mail.markSent(opened(), id));
handle('analyse:signals', (missionId) => ({ signals: analyse.signals(opened(), missionId), open: analyse.open(opened(), missionId) }));
handle('analyse:synthesis', (missionId, query) => analyse.synthesis(opened(), missionId, query));
handle('trace:state', (missionId) => ({ ...trace.state(opened(), missionId), doublons: trace.duplicates(opened(), missionId) }));
handle('trace:transmit', (missionId, data) => trace.transmit(opened(), missionId, data));
handle('trace:export', async (missionId, kind, format) => {
  const mission = repo.get(opened(), 'mission', missionId);
  const build = kind === 'tracabilite' ? trace.traceability : trace.bordereau;
  const name = kind === 'tracabilite' ? 'Rapport de traçabilité' : 'Bordereau';
  const ext = formatOf(format);
  const target = await chooseSave(`${safeName(name)}-${safeName(mission.reference)}.${ext}`, ext, FORMATS[ext]);
  if (target) {
    const doc = build(opened(), missionId);
    fs.writeFileSync(target, await render(doc, ext));
    repo.log(opened(), missionId, `${name} exporté`);
  }
  return target;
});
handle('version:list', (pieceId) => versions.list(opened(), pieceId));
handle('version:compare', (versionId, otherId) => versions.comparePiece(opened(), versionId, otherId));
handle('version:forget', (versionId) => versions.forget(opened(), versionId));
handle('version:export', async (versionId) => {
  const target = await chooseSave(versions.one(opened(), versionId).fichier_nom);
  if (target) versions.extract(opened(), versionId, target);
  return target;
});
handle('frozen:list', (missionId) => versions.reports(opened(), missionId));
handle('frozen:create', (missionId, nom) => versions.freeze(opened(), missionId, nom));
handle('frozen:compare', (id, otherId) => versions.compareReports(opened(), id, otherId));
handle('frozen:forget', (id) => versions.forgetReport(opened(), id));
handle('frozen:export', async (id, format) => {
  const version = versions.frozen(opened(), id);
  const ext = formatOf(format);
  const target = await chooseSave(`rapport-${safeName(version.nom)}.${ext}`, ext, FORMATS[ext]);
  if (target) {
    const doc = versions.document(opened(), id);
    fs.writeFileSync(target, await render(doc, ext, 'Confidentiel'));
    repo.log(opened(), version.mission_id, `Rapport figé « ${version.nom} » exporté`);
  }
  return target;
});
handle('note:page', async (pieceId, page) => {
  const shown = await renderPage(pieceId, page);
  // Quand la page a été lue par reconnaissance, la couche texte du fichier est absente ou fausse :
  // ses lignes ne sont pas proposées, le texte se relève en traçant une zone.
  const ocr = opened().prepare('SELECT 1 FROM texte_piece WHERE piece_id = ? AND page = ? AND ocr = 1').get(pieceId, shown.number);
  return ocr ? { ...shown, lignes: [] } : shown;
});
handle('note:zone-text', (pieceId, page, zone) => {
  if (!Array.isArray(zone) || zone.length !== 4 || !zone.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) || !(zone[2] > 0 && zone[3] > 0)) throw new Error('Zone incorrecte.');
  return renderPage(pieceId, page, zone);
});
handle('edit:cut', () => win.webContents.cut());
handle('edit:copy', () => win.webContents.copy());
handle('edit:paste', () => win.webContents.paste());
handle('note:list', (pieceId) => notes.list(opened(), pieceId));
handle('note:add', (pieceId, data) => notes.add(opened(), pieceId, data));
handle('note:colors', () => notes.colors(opened()));
handle('note:set-colors', (labels) => notes.setColors(opened(), labels));
handle('note:remove', (id) => notes.remove(opened(), id));
handle('note:export', async (pieceId, format) => {
  const piece = repo.get(opened(), 'piece', pieceId);
  const ext = formatOf(format);
  const target = await chooseSave(`annotations-${safeName(piece.titre)}.${ext}`, ext, FORMATS[ext]);
  if (target) {
    const doc = notes.summary(opened(), pieceId);
    fs.writeFileSync(target, await render(doc, ext, 'Confidentiel'));
    repo.log(opened(), piece.mission_id, `Annotations de la pièce « ${piece.titre} » exportées`, new Date(), pieceId);
  }
  return target;
});
handle('classer:list', (missionId) => classer.proposals(opened(), missionId));
handle('classer:apply', (missionId, choices) => classer.apply(opened(), missionId, choices));
handle('pilot:overview', () => pilot.overview(opened()));
handle('pilot:checklist', (missionId) => pilot.copyChecklist(opened(), missionId));
handle('pilot:stage', (missionId, etapeId) => pilot.setStage(opened(), missionId, etapeId));
handle('dossier:export', async (missionId) => {
  opened();
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Où écrire le dossier exporté ?' });
  return res.canceled ? null : archive.exportMission(opened(), missionId, res.filePaths[0]);
});
handle('dossier:checks', (missionId) => archive.checks(opened(), missionId));
handle('dossier:close', (missionId, data) => archive.close(opened(), missionId, data));
handle('dossier:reopen', (missionId, reason) => archive.reopen(opened(), missionId, reason));

handle('backup:state', backupState);
handle('backup:choose', async () => {
  opened();
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled) return null;
  store.setAutoFolder(opened(), res.filePaths[0]);
  store.autoBackup(opened(), dbFile()); // vérifie tout de suite que le dossier est utilisable
  return backupState();
});
handle('backup:disable', () => store.setAutoFolder(opened(), null));
handle('session:restore', async (password) => {
  const source = await chooseOpen([{ name: 'Sauvegarde', extensions: ['db'] }]);
  if (!source) return null;
  lock();
  fs.mkdirSync(path.dirname(dbFile()), { recursive: true });
  store.restore(dbFile(), source, password);
  return source;
});

handle('data:list', (table, parentId) => repo.list(opened(), table, parentId));
handle('data:get', (table, id) => repo.get(opened(), table, id));
handle('data:save', (table, data) => repo.save(opened(), table, data));
handle('data:remove', (table, id) => {
  const result = repo.remove(opened(), table, id);
  if (table === 'piece' || table === 'mission') vault.sweep(opened());
  return result;
});
handle('data:evaluate', (missionId, grilleId, date) => repo.createEvaluation(opened(), missionId, grilleId, date));
handle('plan:get', (type) => repo.getPlan(opened(), type));
handle('plan:save', (type, sections, methodologie) => repo.savePlan(opened(), type, sections, methodologie));
handle('plan:reset', (type) => repo.resetPlan(opened(), type));
handle('data:search', (query) => repo.search(opened(), query));
handle('data:reviews', () => repo.dueReviews(opened()));
handle('data:compare', (a, b) => repo.compareEvaluations(opened(), a, b));
handle('data:demo', () => demo.load(opened()));

// Les grands fichiers sont chiffrés avant d'être inscrits ; la base peut être verrouillée entre-temps.
async function prepareFiles(paths) {
  const base = opened();
  const prepared = await repo.prepare(base, paths, (name, percent) => {
    if (win && !win.isDestroyed()) win.webContents.send('import:progress', { name, percent });
  });
  if (db !== base) {
    for (const s of prepared.stored.values()) vault.pending.delete(s.id);
    throw new Error('Import interrompu par le verrouillage : recommencez.');
  }
  return prepared;
}
async function importPaths(missionId, paths) {
  const prepared = await prepareFiles(paths);
  const result = repo.importFiles(opened(), missionId, paths, prepared);
  readNext();
  return result;
}
handle('piece:import', importPaths);
handle('piece:choose', async (missionId) => {
  opened();
  const res = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
  return res.canceled ? null : importPaths(missionId, res.filePaths);
});
// Compléter des pièces déjà inscrites : chaque fichier rejoint la pièce qui porte sa cote.
handle('piece:match', async (missionId) => {
  opened();
  const res = await dialog.showOpenDialog(win, { title: 'Fichiers nommés d’après la cote des pièces', properties: ['openFile', 'multiSelections'] });
  if (res.canceled) return null;
  const { found, ignored } = repo.matchByCote(opened(), missionId, res.filePaths);
  const prepared = await prepareFiles(found.map((f) => f.file));
  let joined = 0;
  for (const { file, id } of found) {
    if (prepared.errors.some((e) => e.path === file || e.name === path.basename(file))) continue;
    repo.attachFile(opened(), id, file, prepared.stored.get(file));
    joined += 1;
  }
  vault.sweep(opened());
  readNext();
  return { joined, ignored, errors: prepared.errors.map((e) => e.message) };
});
handle('reponse:generate', (missionId) => repo.questionsFromMission(opened(), missionId));
handle('signature:choose', async () => {
  opened();
  const source = await chooseOpen([{ name: 'Image PNG', extensions: ['png'] }]);
  if (!source) return false;
  repo.setSignature(opened(), source);
  return true;
});
handle('signature:remove', () => { repo.setSignature(opened(), null); });
handle('memoire:check', (missionId) => memoire.missing(opened(), missionId));
handle('memoire:pdf', async (missionId) => {
  const mission = repo.get(opened(), 'mission', missionId);
  const sheet = memoire.printable(opened(), missionId);
  const target = await chooseSave(`memoire-${safeName(mission.reference)}.pdf`, 'pdf', 'Document PDF');
  if (target) {
    fs.writeFileSync(target, await printPdf(sheet));
    repo.log(opened(), missionId, 'Mémoire de frais exporté en PDF');
  }
  return target;
});
handle('chorus:lists', () => chorus.lists());
handle('chorus:prestations', (missionId) => {
  const mission = repo.get(opened(), 'mission', missionId);
  return chorus.prestations(mission.texte_ref, repo.get(opened(), 'cabinet', 1).categorie_chorus, mission.autorite);
});
handle('guide:close', closeGuide);
handle('guide:open', async (missionId) => {
  chorus.guide(opened(), missionId); // échoue ici si la mission n'existe pas
  closeGuide();
  const window = new BrowserWindow({
    width: 430,
    height: 760,
    minWidth: 320,
    title: 'Saisie guidée Chorus Pro',
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  guide = { window, mission: missionId };
  window.on('closed', () => { if (guide?.window === window) guide = null; });
  await window.loadFile(GUIDE);
});
handle('guide:data', () => chorus.guide(opened(), guide.mission), GUIDE);
// La fenêtre désigne un champ : elle ne choisit pas le texte placé dans le presse-papiers.
handle('guide:copy', async (section, field) => {
  copied = chorus.guide(opened(), guide.mission).sections[section].champs[field].value;
  await clipboard.writeText(copied);
}, GUIDE);
handle('pseudo:suggest', (missionId) => pseudonym.suggest(opened(), missionId));
handle('pseudo:preview', (missionId) => pseudonym.preview(opened(), missionId));
handle('pseudo:export', async (missionId, format) => {
  const doc = pseudonym.report(opened(), missionId);
  const ext = formatOf(format);
  // Le nom proposé ne reprend ni la référence ni l'objet du dossier.
  const target = await chooseSave(`rapport-pseudonymise.${ext}`, ext, FORMATS[ext]);
  if (target) {
    fs.writeFileSync(target, await render(doc, ext, ''));
    repo.log(opened(), missionId, `Version pseudonymisée exportée (${FORMATS[ext]})`);
  }
  return target;
});
handle('journal:list', (missionId) => repo.journal(opened(), missionId));
handle('suivi:state', () => ({ actif: suivi.enabled(opened()), delai: suivi.delay(opened()) }));
handle('suivi:delay', (minutes) => suivi.setDelay(opened(), minutes));
handle('note:transcribe', (pieceId, text) => notes.transcribe(opened(), pieceId, text));
handle('suivi:enable', (value) => suivi.setEnabled(opened(), value));
handle('suivi:add', (missionId, activite, minutes) => suivi.add(opened(), missionId, activite, minutes));
handle('chrono:state', () => repo.chrono(opened()));
handle('chrono:start', (missionId, activite) => repo.startChrono(opened(), missionId, activite));
handle('chrono:stop', () => repo.stopChrono(opened()));
handle('data:touch', (missionId) => repo.touch(opened(), missionId));
handle('data:dashboard', () => repo.dashboard(opened()));
// La page d'origine s'ouvre dans le navigateur : le logiciel ne télécharge rien lui-même.
handle('source:open', async (pieceId) => {
  const piece = repo.get(opened(), 'piece', pieceId);
  let url;
  try {
    url = new URL(piece?.lien);
  } catch {
    throw new Error('Le lien de cette pièce n’est pas une adresse valide.');
  }
  if (url.protocol !== 'https:') throw new Error('Seuls les liens en https sont ouverts.');
  await shell.openExternal(url.href);
});
handle('piece:attach', async (id) => {
  opened();
  const source = await chooseOpen([]);
  if (!source) return null;
  const prepared = await prepareFiles([source]);
  if (prepared.errors.length) throw new Error(prepared.errors[0].message);
  if (reading === id) stopReading();
  const piece = repo.attachFile(opened(), id, source, prepared.stored.get(source));
  vault.sweep(opened());
  readNext();
  return piece;
});
handle('piece:export', async (id) => {
  const name = repo.get(opened(), 'piece', id)?.fichier_nom;
  if (!name) throw new Error('Aucun fichier joint.');
  const target = await chooseSave(name);
  if (target) {
    if (!repo.extractLarge(opened(), id, target)) fs.writeFileSync(target, repo.readFile(opened(), id).contenu);
    const piece = repo.get(opened(), 'piece', id);
    repo.log(opened(), piece.mission_id, `Pièce « ${piece.titre} » exportée en clair`, new Date(), id);
  }
  return target;
});
// Impression dans une fenêtre invisible : aucun fichier intermédiaire en clair sur le disque.
async function printPdf({ page, header, footer }) {
  const sheet = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    await sheet.loadURL('about:blank');
    await sheet.webContents.executeJavaScript(`document.documentElement.lang = 'fr'; document.documentElement.innerHTML = ${JSON.stringify(page)}; 0`);
    return await sheet.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: header,
      footerTemplate: footer,
      margins: { top: 0.8, bottom: 0.8, left: 0.8, right: 0.8 },
      generateTaggedPDF: true,
      generateDocumentOutline: true,
    });
  } finally {
    sheet.destroy();
  }
}

handle('report:pdf', async (missionId, watermark) => {
  const mission = repo.get(opened(), 'mission', missionId);
  const target = await chooseSave(`rapport-${safeName(mission.reference)}.pdf`, 'pdf', 'Document PDF');
  if (target) {
    fs.writeFileSync(target, await printPdf(report.printable(opened(), missionId, watermark)));
    repo.log(opened(), missionId, 'Rapport exporté en PDF');
  }
  return target;
});
handle('report:export', async (missionId, format) => {
  const mission = repo.get(opened(), 'mission', missionId);
  const ext = format === 'odt' ? 'odt' : 'docx';
  const target = await chooseSave(`rapport-${safeName(mission.reference)}.${ext}`, ext, FORMATS[ext]);
  if (target) {
    fs.writeFileSync(target, await render(report.content(opened(), missionId), ext));
    repo.log(opened(), missionId, `Rapport exporté en ${ext === 'odt' ? 'OpenDocument' : 'Word'}`);
  }
  return target;
});

function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 480,
    minHeight: 400,
    title: 'Syndesinoema',
    icon: path.join(__dirname, 'assets', 'marque', 'icone.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
    const level = win.webContents.getZoomLevel();
    let next = null;
    if (input.key === '+' || input.key === '=') next = Math.min(level + 0.5, 4);
    else if (input.key === '-') next = Math.max(level - 0.5, -2);
    else if (input.key === '0') next = 0;
    if (next === null) return;
    event.preventDefault();
    win.webContents.setZoomLevel(next);
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Correcteur en français. Sous Windows, c'est celui du système : rien n'est téléchargé.
  if (process.platform === 'win32') {
    const session = win.webContents.session;
    const french = session.availableSpellCheckerLanguages.filter((l) => l === 'fr' || l === 'fr-FR');
    if (french.length) session.setSpellCheckerLanguages(french.slice(0, 1));
  }
  // Menu du clic droit, avec les corrections proposées par le correcteur du système.
  win.webContents.on('context-menu', (e, params) => {
    if (!params.isEditable && !params.selectionText) return;
    const items = params.dictionarySuggestions.map((word) => ({ label: word, click: () => win.webContents.replaceMisspelling(word) }));
    if (items.length) items.push({ type: 'separator' });
    items.push({ role: 'cut', label: 'Couper', enabled: params.editFlags.canCut }, { role: 'copy', label: 'Copier', enabled: params.editFlags.canCopy },
      { role: 'paste', label: 'Coller', enabled: params.editFlags.canPaste }, { role: 'selectAll', label: 'Tout sélectionner' });
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // La fenêtre flottante ne survit pas à la fenêtre principale.
  win.on('closed', closeGuide);
  win.loadFile(PAGE);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    // Les enregistrements ne sont servis que dossiers ouverts.
    protocol.handle('piece', (request) => {
      const found = new URL(request.url).pathname.match(/^\/(\d+)$/);
      if (!db || !found) return new Response(null, { status: 404 });
      try {
        const r = media.serve(db, Number(found[1]), request.headers.get('range'));
        return new Response(r.body, { status: r.status, headers: r.headers });
      } catch {
        return new Response(null, { status: 500 });
      }
    });
    createWindow();
  });
  app.on('window-all-closed', () => {
    const warning = lock();
    if (warning) dialog.showErrorBox('Sauvegarde', warning);
    app.quit();
  });
}
