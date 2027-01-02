'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const archive = require('../src/core/archive');
const integrity = require('../src/core/integrity');
const pilot = require('../src/core/pilot');
const mail = require('../src/core/mail');
const analyse = require('../src/core/analyse');
const trace = require('../src/core/trace');
const notes = require('../src/core/notes');
const classer = require('../src/core/classer');
const suivi = require('../src/core/suivi');
const markup = require('../src/core/markup');
const odt = require('../src/core/odt');
const media = require('../src/core/media');
const { render, readZone } = require('../src/core/extract');
const versions = require('../src/core/versions');
const vault = require('../src/core/vault');
const crypto = require('crypto');
const { burn } = require('@kenjiuno/msgreader/lib/Burner');
const store = require('../src/core/db');
const repo = require('../src/core/repo');
const report = require('../src/core/report');
const demo = require('../src/core/demo');
// Les essais chargent l'exemple sans ses 80 Mo de reproductions ; un test dédié les vérifie.
const loadWithDocuments = demo.load;
demo.load = (db, options = { documents: '' }) => loadWithDocuments(db, options);
const money = require('../src/core/money');
const memoire = require('../src/core/memoire');
const chorus = require('../src/core/chorus');
const extract = require('../src/core/extract');
const { extract: readText } = extract;
const pseudonym = require('../src/core/pseudonym');
const { TYPES } = require('../src/core/types');

const PASSWORD = "mot de passe d'essai";
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crim-')), 'dossiers.db');

test('la base est chiffrée et refuse un mauvais mot de passe', () => {
  const file = tmp();
  assert.throws(() => store.create(file, 'court'), /au moins/);
  const db = store.create(file, PASSWORD);
  repo.save(db, 'mission', { reference: 'R', titre: 'SECRET-EN-CLAIR' });
  db.close();
  const raw = fs.readFileSync(file);
  assert.ok(!raw.includes('SQLite format'));
  assert.ok(!raw.includes('SECRET-EN-CLAIR'));
  assert.throws(() => store.open(file, 'mauvais mot de passe'), /incorrect/);
  store.open(file, PASSWORD).close();
});

test('changement de mot de passe, sauvegarde et restauration', () => {
  const file = tmp();
  let db = store.create(file, PASSWORD);
  repo.save(db, 'mission', { reference: 'AVANT', titre: 't' });
  const copy = `${file}.copie`;
  store.backup(file, copy);
  assert.throws(() => store.changePassword(db, file, 'faux mot de passe', 'nouveau mot de passe'), /incorrect/);
  store.changePassword(db, file, PASSWORD, 'nouveau mot de passe');
  repo.save(db, 'mission', { reference: 'APRES', titre: 't' });
  db.close();
  assert.throws(() => store.open(file, PASSWORD), /incorrect/);
  assert.throws(() => store.restore(file, copy, 'nouveau mot de passe'), /incorrect/);
  const previous = store.restore(file, copy, PASSWORD);
  assert.ok(fs.existsSync(previous));
  db = store.open(file, PASSWORD);
  assert.deepStrictEqual(repo.list(db, 'mission').map((m) => m.reference), ['AVANT']);
  db.close();
});

test('évaluation figée, sources limitées à la mission, suppression en cascade', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const [evaluation] = repo.list(db, 'evaluation', m.id);
  const [cotation] = repo.list(db, 'cotation', evaluation.id);
  const [grille] = repo.list(db, 'grille');
  repo.remove(db, 'grille', grille.id);
  assert.strictEqual(repo.list(db, 'cotation', evaluation.id).length, 5);

  const other = repo.save(db, 'mission', { reference: 'B', titre: 't' });
  const foreign = repo.save(db, 'piece', { mission_id: other.id, titre: 'autre' });
  assert.throws(() => repo.save(db, 'cotation', { id: cotation.id, piece_id: foreign.id }), /autre mission/);
  assert.throws(() => repo.save(db, 'evenement', { mission_id: m.id, date: '2027-01-01', description: 'x', piece_id: foreign.id }), /autre mission/);
  assert.strictEqual(repo.get(db, 'cotation', cotation.id).piece_id, null);
  assert.throws(() => repo.list(db, 'sqlite_master'), /Table inconnue/);

  assert.strictEqual(repo.list(db, 'dimension').length, 4);
  assert.throws(() => repo.remove(db, 'dimension', 1), /impossible/);
  assert.throws(() => repo.save(db, 'dimension', { nom: 'Cinquième' }), /impossible/);
  assert.throws(() => repo.save(db, 'facteur', { mission_id: m.id, dimension_id: 1, description: 'x', piece_id: foreign.id }), /autre mission/);
  repo.remove(db, 'mission', m.id);
  assert.strictEqual(repo.list(db, 'cotation', evaluation.id).length, 0);
  db.close();
});

test('chaque type de mission produit un rapport', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  repo.save(db, 'constat', { mission_id: m.id, categorie: 'Incohérence', description: 'x' });
  repo.save(db, 'seance', { mission_id: m.id, intitule: 'x', participants: 8 });
  for (const type of TYPES) {
    repo.save(db, 'mission', { id: m.id, type: type.nom });
    assert.ok((await report.toBuffer(db, m.id)).length > 3000, type.nom);
  }
  db.close();
});

test('plan de rapport personnalisé et en-tête', async () => {
  const db = store.create(tmp(), PASSWORD);
  const plan = repo.getPlan(db, 'Analyse de dossier');
  plan.sections.reverse();
  plan.sections[0].titre = 'Mes conclusions';
  plan.sections[1].actif = false;
  repo.savePlan(db, plan.type, plan.sections, 'Méthode habituelle');
  const saved = repo.getPlan(db, plan.type);
  assert.deepStrictEqual(saved.sections, plan.sections);
  assert.strictEqual(saved.methodologie, 'Méthode habituelle');
  repo.save(db, 'cabinet', { id: 1, nom: 'Cabinet fictif' });
  assert.throws(() => repo.remove(db, 'cabinet', 1), /impossible/);
  const m = demo.load(db);
  repo.save(db, 'mission', { id: m.id, type: plan.type });
  assert.ok((await report.toBuffer(db, m.id)).length > 3000);
  repo.resetPlan(db, plan.type);
  assert.strictEqual(repo.getPlan(db, plan.type).sections[0].cle, 'questions');
  db.close();
});

test('recherche, relations, comparaison et réévaluation', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  assert.ok(repo.search(db, 'FUSIONNEL exclusif').some((r) => r.onglet === 'acte' && r.mission_id === m.id));
  assert.ok(repo.search(db, 'lea').some((r) => r.onglet === 'relations'), 'sans accents');
  assert.deepStrictEqual(repo.search(db, 'a'), []);
  assert.deepStrictEqual(repo.search(db, 'introuvable%'), []);

  const [noeud, autre] = repo.list(db, 'noeud', m.id);
  assert.throws(() => repo.save(db, 'lien', { mission_id: m.id, source_id: noeud.id, cible_id: noeud.id, libelle: 'x' }), /différents/);
  const other = repo.save(db, 'mission', { reference: 'B', titre: 't' });
  assert.throws(() => repo.save(db, 'lien', { mission_id: other.id, source_id: noeud.id, cible_id: autre.id, libelle: 'x' }), /autre mission/);
  const before = repo.list(db, 'lien', m.id).length;
  repo.remove(db, 'noeud', autre.id);
  assert.ok(repo.list(db, 'lien', m.id).length < before);

  const [first] = repo.list(db, 'evaluation', m.id);
  repo.save(db, 'evaluation', { id: first.id, prochaine: '2027-06-01' });
  assert.strictEqual(repo.dueReviews(db).length, 1);
  const grille = repo.list(db, 'grille')[0];
  const second = repo.createEvaluation(db, m.id, grille.id, '2027-07-01');
  assert.strictEqual(repo.dueReviews(db).length, 0, 'la réévaluation a été faite');
  repo.save(db, 'cotation', { id: repo.list(db, 'cotation', second.id)[0].id, niveau: 'Présent' });
  assert.strictEqual(repo.compareEvaluations(db, first.id, second.id).filter((r) => r.evolution === 'Modifié').length, 1);
  db.close();
});

test('une base de la version précédente est mise à niveau', () => {
  const file = tmp();
  let db = store.create(file, PASSWORD);
  db.exec('ALTER TABLE evenement DROP COLUMN heure; ALTER TABLE evaluation DROP COLUMN prochaine;');
  db.close();
  db = store.open(file, PASSWORD);
  demo.load(db);
  db.close();
});

test('sauvegarde automatique : rotation, autres fichiers préservés, support absent', () => {
  const file = tmp();
  const db = store.create(file, PASSWORD);
  assert.strictEqual(store.autoBackup(db, file), null);
  assert.strictEqual(store.hasChanges(db), false);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-sauv-'));
  fs.writeFileSync(path.join(folder, 'mes-notes.db'), 'à garder');
  store.setAutoFolder(db, folder);
  assert.strictEqual(store.hasChanges(db), true);
  for (let i = 0; i < 13; i++) store.autoBackup(db, file, new Date(Date.UTC(2027, 0, 1, 10, i)));
  const kept = store.autoBackups(folder);
  assert.strictEqual(kept.length, 10);
  assert.match(kept[0], /_100300-000\.db$/);
  assert.ok(fs.existsSync(path.join(folder, 'mes-notes.db')));
  store.open(path.join(folder, kept[9]), PASSWORD).close();
  store.setAutoFolder(db, path.join(folder, 'absent'));
  assert.throws(() => store.autoBackup(db, file), /introuvable/);
  db.close();
});

test('le PDF reprend le contenu et échappe le texte saisi', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  repo.save(db, 'mission', { id: m.id, conclusions: '<img src=x onerror=alert(1)>' });
  const { page, footer } = report.printable(db, m.id, 'Brouillon');
  assert.ok(page.includes('&lt;img src=x') && !page.includes('<img'));
  assert.ok(page.includes('class="filigrane"') && page.includes('Brouillon'));
  assert.ok(footer.includes('pageNumber'));
  assert.ok(!report.printable(db, m.id, ' ').page.includes('<div class="filigrane"'));
  db.close();
});

test('importation de fichiers, journal, chronomètre et tableau de bord', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-imp-'));
  fs.writeFileSync(path.join(dir, 'audition.txt'), 'x');
  const before = repo.list(db, 'piece', m.id).length;
  const res = repo.importFiles(db, m.id, [path.join(dir, 'audition.txt'), dir, path.join(dir, 'absent.pdf')]);
  assert.strictEqual(res.added, 1);
  assert.strictEqual(res.errors.length, 2);
  assert.strictEqual(repo.list(db, 'piece', m.id).length, before + 1, 'aucune pièce vide en cas d’échec');

  repo.startChrono(db, m.id, 'Lecture', new Date('2027-02-01T10:00:00Z'));
  assert.throws(() => repo.startChrono(db, m.id, 'Autre'), /déjà en cours/);
  assert.strictEqual(repo.stopChrono(db, new Date('2027-02-01T10:30:30Z')).minutes, 31);
  assert.strictEqual(repo.chrono(db), null);
  assert.strictEqual(repo.dashboard(db).unbilled.minutes, 121);
  for (const temps of repo.list(db, 'temps', m.id)) repo.save(db, 'temps', { id: temps.id, facture: '1' });
  assert.strictEqual(repo.dashboard(db).unbilled.minutes, 0);

  repo.log(db, m.id, 'Rapport exporté en PDF');
  assert.strictEqual(repo.journal(db, m.id)[0].action, 'Rapport exporté en PDF');
  db.close();
});

test('consulter un dossier ne déclenche pas de sauvegarde ; anciens statuts convertis', () => {
  const file = tmp();
  let db = store.create(file, PASSWORD);
  const m = repo.save(db, 'mission', { reference: 'R', titre: 't', statut: 'Rendue' });
  db.close();
  db = store.open(file, PASSWORD);
  repo.touch(db, m.id);
  assert.strictEqual(store.hasChanges(db), false);
  assert.strictEqual(repo.dashboard(db).recent[0].reference, 'R');
  assert.strictEqual(repo.get(db, 'mission', m.id).statut, 'Rapport rendu');
  assert.throws(() => store.verify(file, 'mauvais mot de passe'), /incorrect/);
  store.verify(file, PASSWORD);
  db.close();
});

test('montants en toutes lettres', () => {
  const cases = { 0: 'zéro', 21: 'vingt et un', 71: 'soixante et onze', 80: 'quatre-vingts', 81: 'quatre-vingt-un', 91: 'quatre-vingt-onze', 100: 'cent', 200: 'deux cents', 201: 'deux cent un', 1000: 'mille', 80000: 'quatre-vingt mille', 200000: 'deux cent mille', 1234567: 'un million deux cent trente-quatre mille cinq cent soixante-sept' };
  for (const [n, expected] of Object.entries(cases)) assert.strictEqual(money.words(Number(n)), expected, n);
  assert.strictEqual(money.amountInWords(101), 'un euro et un centime');
  assert.strictEqual(money.amountInWords(100000000), 'un million d’euros');
  assert.strictEqual(money.cents(1.005), 101);
});

test('mémoire de frais : totaux, mentions, manques', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  assert.throws(() => memoire.content(db, m.id), /au moins une ligne/);
  repo.save(db, 'frais', { mission_id: m.id, categorie: 'Honoraires sur devis accepté', libelle: 'Vacations', quantite: 10, prix_unitaire: 90 });
  repo.save(db, 'frais', { mission_id: m.id, categorie: 'Indemnité kilométrique', libelle: 'Aller-retour', quantite: 123, prix_unitaire: 0.453 });
  assert.ok(memoire.missing(db, m.id).includes('SIRET (Paramètres, Modèles de rapport)'));
  const text = JSON.stringify(memoire.content(db, m.id));
  assert.ok(text.includes('neuf cent cinquante-cinq euros et soixante-douze centimes'), text);
  assert.ok(text.includes('n’avoir reçu aucune avance'));
  repo.save(db, 'cabinet', { id: 1, tva_taux: 20 });
  assert.strictEqual(memoire.totals(repo.list(db, 'frais', m.id), 20).ttc, 114686);
  assert.ok(memoire.printable(db, m.id).page.includes('<table>'));
  db.close();
});

test('rapport judiciaire : variables, questions, signature, bandeau', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  repo.save(db, 'cabinet', { id: 1, nom: 'Expert Fictif' });
  repo.save(db, 'mission', { id: m.id, type: 'Expertise criminologique judiciaire', bandeau: 'CONFIDENTIEL — SECRET PROFESSIONNEL', numero: '24/001', anamnese: 'Dossier {{dossier.numero_parquet}} {{inconnue.x}}' });
  assert.strictEqual(repo.questionsFromMission(db, m.id), 2);
  assert.strictEqual(repo.questionsFromMission(db, m.id), 0);
  const png = path.join(os.tmpdir(), `sig-${process.pid}.png`);
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  repo.setSignature(db, png);
  assert.strictEqual(repo.get(db, 'cabinet', 1).a_signature, 1);
  assert.strictEqual(repo.get(db, 'cabinet', 1).signature, undefined);
  assert.throws(() => repo.setSignature(db, __filename), /PNG/);
  const { page } = report.printable(db, m.id, '');
  for (const expected of ['SECRET PROFESSIONNEL', 'Rappel de la mission', 'Expert Fictif atteste', 'Dossier 24/001 {{inconnue.x}}', 'data:image/png']) assert.ok(page.includes(expected), expected);
  assert.ok((await report.toBuffer(db, m.id)).length > 3000);
  db.close();
});

test('saisie guidée : ordre du formulaire, listes officielles, avertissements', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const lists = chorus.lists();
  assert.ok(lists.juridictions.length > 300 && lists.autorites.length > 10);
  const allowed = chorus.prestations('R92', 'PSYCHOLOGUES', 'JUGE_D\'INSTRUCTION');
  assert.ok(allowed.length > 0 && allowed.length < 151, String(allowed.length));
  repo.save(db, 'cabinet', { id: 1, nom: 'Expert Fictif', categorie_chorus: 'PSYCHOLOGUES' });
  repo.save(db, 'mission', { id: m.id, texte_ref: 'R92', autorite: 'JUGE_D\'INSTRUCTION', chorus_juridiction: lists.juridictions[0][0], numero: '24/001', acte_date: '2026-03-01', date_prestation: '2026-02-01' });
  repo.save(db, 'frais', { mission_id: m.id, categorie: 'Honoraires au tarif réglementé', libelle: 'Examen', quantite: 1, prix_unitaire: 100.5, prestation: allowed[0][0] });
  repo.save(db, 'frais', { mission_id: m.id, categorie: 'Indemnité kilométrique', libelle: 'Trajet', quantite: 100, prix_unitaire: 0.41 });
  const g = chorus.guide(db, m.id);
  assert.deepStrictEqual(g.sections[0].champs.map((c) => c.label), ['Juridiction', 'Structure', 'Service', 'Catégorie de prestataire', 'Références bancaires', 'Devise du mémoire', 'Type de TVA', 'Texte de référence', 'Numéro de facture']);
  assert.deepStrictEqual(g.sections[1].champs.map((c) => c.label), ['N° d’affaire', 'Date de la réquisition', 'Autorité requérante', 'Type de la prestation', 'Quantité', 'Tarif de la prestation HT', 'Taux TVA', 'Date de la prestation', 'Frais divers']);
  assert.strictEqual(g.sections[1].champs.at(-1).value, '41,00');
  assert.strictEqual(g.sections[0].champs.at(-1).value, 'DEMOPAPIN');
  assert.ok(g.warnings.some((w) => w.includes('précède')));
  assert.ok(!g.warnings.some((w) => w.includes('n’est pas prévu')));
  db.close();
});

test('modèles : enquête privée, expertise contradictoire, note de conseil', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const image = path.join(os.tmpdir(), `photo-${process.pid}.png`);
  fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const piece = repo.save(db, 'piece', { mission_id: m.id, cote: 'PH1', titre: 'Photographie fictive' });
  repo.attachFile(db, piece.id ?? piece, image);
  const pieceId = piece.id ?? piece;
  const render = async (type) => {
    repo.save(db, 'mission', { id: m.id, type });
    assert.ok((await report.toBuffer(db, m.id)).length > 3000);
    return report.printable(db, m.id, '').page;
  };
  const expect = (page, words) => words.forEach((w) => assert.ok(page.includes(w), w));

  repo.save(db, 'acteur', { mission_id: m.id, role: 'Sujet surveillé', nom: 'Sujet Fictif', vehicules: 'AA-000-AA' });
  repo.save(db, 'vacation', { mission_id: m.id, date: '2026-05-02', debut: '07:15', fin: '09:40', lieu: 'Voie publique', constat: 'Constat fictif.', piece_id: pieceId });
  const enquete = await render('Enquête privée');
  expect(enquete, ['I. Cadre juridique', 'AA-000-AA', 'de 07:15 à 09:40', 'Planche n° 1', 'SHA-256', 'data:image/png', 'aucune prérogative de puissance publique', 'servir et valoir']);
  assert.ok(!enquete.includes('612-14'));

  repo.save(db, 'acteur', { mission_id: m.id, role: 'Demandeur', nom: 'Société Fictive' });
  repo.save(db, 'dire', { mission_id: m.id, avocat: 'Me Fictif', resume: 'Observation fictive', reponse: 'Réponse fictive' });
  repo.save(db, 'scelle', { mission_id: m.id, numero: 'SC-1', etat: 'Intact' });
  repo.save(db, 'reunion', { mission_id: m.id, date: '2026-04-01', presents: 'Les parties' });
  repo.save(db, 'mission', { id: m.id, consignation_montant: 1500 });
  expect(await render('Expertise judiciaire technique'), ['Société Fictive', 'Dire n° 1 de Me Fictif', 'Réponse fictive', 'SC-1', 'Les parties', '1 500,00'.replace(' ', (1500).toLocaleString('fr-FR').charAt(1))]);

  repo.save(db, 'mission', { id: m.id, analyse_risques: 'Risque pour {{client.nom_ou_entreprise}}', recommandations: 'Préconisation fictive' });
  expect(await render('Note de conseil'), ['Préconisations opérationnelles', 'Préconisation fictive', 'usage exclusif de', 'Risque pour Me Exemple']);
  db.close();
});

// PDF d'une page qui ne contient qu'une image, comme un document numérisé.
function scannedPdf(jpeg, width, height) {
  const draw = `q ${width / 2} 0 0 ${height / 2} 0 0 cm /I Do Q`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width / 2} ${height / 2}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`,
    [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream'],
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
  ];
  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets = [];
  let size = parts[0].length;
  const push = (x) => { const b = Buffer.from(x); parts.push(b); size += b.length; };
  objects.forEach((body, i) => {
    offsets.push(size);
    push(`${i + 1} 0 obj\n`);
    for (const chunk of [].concat(body)) push(chunk);
    push('\nendobj\n');
  });
  const xref = size;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return Buffer.concat(parts);
}

test('lecture des pièces : OCR d’un PDF numérisé, recherche, remplacement et suppression', async () => {
  const { createCanvas } = require('@napi-rs/canvas');
  const canvas = createCanvas(1240, 400);
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 1240, 400);
  c.fillStyle = '#000';
  c.font = '48px sans-serif';
  c.fillText('Procès-verbal d’audition du témoin', 60, 120);
  c.fillText('Le véhicule stationnait près de la mairie.', 60, 220);
  const file = path.join(os.tmpdir(), `scan-${process.pid}.pdf`);
  fs.writeFileSync(file, scannedPdf(canvas.toBuffer('image/jpeg'), 1240, 400));

  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.save(db, 'piece', { mission_id: m.id, cote: 'D12', titre: 'Audition numérisée' });
  const id = piece.id ?? piece;
  repo.attachFile(db, id, file);
  let job = repo.nextToRead(db);
  while (job && job.id !== id) {
    repo.setTextState(db, job.id, 'lu');
    job = repo.nextToRead(db);
  }
  assert.strictEqual(job.from, 1);
  assert.strictEqual(await extract.extract(job.data, job.name, (page) => repo.savePage(db, id, page), job.from), true);
  repo.setTextState(db, id, 'lu');
  assert.strictEqual(repo.pieceText(db, id).pages[0].ocr, 1);
  const hits = repo.search(db, 'vehicule MAIRIE').filter((r) => r.piece_id === id);
  assert.strictEqual(hits.length, 1, JSON.stringify(repo.pieceText(db, id).pages));
  assert.strictEqual(hits[0].page, 1);
  assert.doesNotThrow(() => repo.search(db, '"mairie" OR ( *'));

  repo.attachFile(db, id, file);
  assert.strictEqual(repo.pieceText(db, id).pages.length, 0);
  assert.strictEqual(repo.search(db, 'mairie').filter((r) => r.piece_id === id).length, 0);
  repo.savePage(db, id, { page: 1, total: 2, texte: 'texte provisoire mairie', ocr: false });
  assert.strictEqual(repo.nextToRead(db).from, 2);
  repo.remove(db, 'piece', id);
  assert.strictEqual(db.prepare("SELECT count(*) AS n FROM texte_fts WHERE texte_fts MATCH 'provisoire'").get().n, 0);
  assert.strictEqual(await extract.extract(Buffer.from('données'), 'son.mp3', () => {}), false);
  db.close();
});

test('pseudonymisation : noms, accents, coordonnées, choix conservés, images retirées', async () => {
  const swap = pseudonym.replacer([{ terme: 'Léa Martin', remplacement: 'SUJET_A' }, { terme: 'Martin', remplacement: 'NOM_1' }]);
  assert.strictEqual(swap('LEA  MARTIN, martin et Martine'), 'SUJET_A, NOM_1 et Martine');
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  assert.throws(() => pseudonym.report(db, m.id), /vide/);
  repo.save(db, 'mission', { id: m.id, personne_nom: 'Christine Papin', numero: '33/007', discussion: 'Christine Papin et Léa Papin. Joindre a.b@exemple.fr ou 06 12 34 56 78. Puis Papin, dossier 33/007.' });
  assert.ok(pseudonym.suggest(db, m.id) > 3);
  assert.strictEqual(pseudonym.suggest(db, m.id), 0);
  const terms = repo.list(db, 'pseudonyme', m.id);
  const of = (t) => terms.find((x) => x.terme === t)?.remplacement;
  assert.match(of('Christine Papin'), /^SUJET_/);
  assert.match(of('Papin'), /^PERSONNE_/, 'un nom partagé ne désigne personne en particulier');
  const { lines, replaced } = pseudonym.preview(db, m.id);
  const text = lines.join('\n');
  assert.ok(replaced > 3);
  for (const gone of ['Papin', 'Christine', 'a.b@exemple.fr', '06 12 34', '33/007', 'DEMO-PAPIN']) assert.ok(!text.includes(gone), gone);
  for (const kept of ['VERSION PSEUDONYMISÉE', '[COURRIEL]', '[TÉLÉPHONE]', '[NUMÉRO DE PROCÉDURE]']) assert.ok(text.includes(kept), kept);
  const doc = pseudonym.report(db, m.id);
  const page = report.toPrint(doc, '').page + doc.header + doc.title;
  assert.ok(!page.includes('Papin'));
  assert.ok((await report.docxBuffer(doc)).length > 3000);
  db.close();
});

test('extraits : sources de la mission, rapport, place dans un plan déjà personnalisé, pseudonymes', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const other = repo.save(db, 'mission', { reference: 'AUTRE', titre: 'Autre dossier' });
  const event = repo.list(db, 'evenement', m.id)[0];
  const foreign = repo.save(db, 'evenement', { mission_id: other.id ?? other, date: '2026-01-01', description: 'Ailleurs' });
  const base = { mission_id: m.id, statut: 'Déclaration d’une personne' };
  // Les extraits de la démonstration sont des reformulations : jamais présentées entre guillemets.
  const demoPage = report.printable(db, m.id, '').page;
  assert.ok(demoPage.includes('docteur Logre') && !/« La défense demande une? /.test(demoPage));
  assert.deepStrictEqual(repo.list(db, 'piece', m.id).filter((p) => p.fichier_nom).map((p) => p.cote), ['P12'], 'seul le document de Gallica est joint');
  const liens = repo.list(db, 'piece', m.id).filter((p) => p.lien);
  assert.ok(liens.length >= 9 && liens.every((p) => p.lien.startsWith('https://')));
  for (const x of repo.list(db, 'extrait', m.id)) repo.remove(db, 'extrait', x.id);
  assert.throws(() => repo.save(db, 'extrait', { ...base, texte: 'x', evenement_id: foreign.id ?? foreign }), /autre mission/);

  const plan = repo.getPlan(db, m.type);
  repo.savePlan(db, m.type, plan.sections.filter((s) => s.cle !== 'matrice'), '');
  const keys = repo.getPlan(db, m.type).sections.map((s) => s.cle);
  assert.strictEqual(keys[keys.indexOf('chrono') + 1], 'matrice');
  assert.ok(!report.printable(db, m.id, '').page.includes('Confrontation des déclarations'));

  const piece = repo.list(db, 'piece', m.id)[0];
  repo.save(db, 'extrait', { ...base, texte: 'Passage fictif retenu', auteur: 'Témoin Inventé', piece_id: piece.id, page: 3, evenement_id: event.id, retenu: 'oui' });
  repo.save(db, 'extrait', { ...base, texte: 'Passage fictif écarté', retenu: 'non' });
  const { page } = report.printable(db, m.id, '');
  for (const w of ['Confrontation des déclarations', 'Passage fictif retenu', 'page 3', 'Témoin Inventé']) assert.ok(page.includes(w), w);
  assert.ok(!page.includes('écarté'));
  pseudonym.suggest(db, m.id);
  assert.ok(!pseudonym.preview(db, m.id).lines.join(' ').includes('Témoin Inventé'));
  assert.ok(repo.search(db, 'retenu fictif').some((x) => x.onglet === 'extraits'));
  repo.remove(db, 'piece', piece.id);
  assert.strictEqual(repo.list(db, 'extrait', m.id).length, 2);
  db.close();
});

test('images : une coupure étroite au format WebP est lue', async () => {
  const { createCanvas } = require('@napi-rs/canvas');
  const canvas = createCanvas(420, 90);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 420, 90);
  context.fillStyle = '#000';
  context.font = '22px serif';
  context.fillText('Les aveux des deux bonnes', 20, 50);
  const pages = [];
  assert.strictEqual(await extract.extract(canvas.toBuffer('image/webp'), 'coupure.webp', (p) => pages.push(p)), true);
  assert.match(pages[0].texte, /aveux/);
});

test('relecture forcée : la reconnaissance remplace le texte déjà présent dans un PDF', async () => {
  const pdf = fs.readFileSync(path.join(__dirname, '..', 'essai', 'pieces', 'P1-ordonnance.pdf'));
  const read = async (force) => {
    const pages = [];
    await extract.extract(pdf, 'o.pdf', (p) => pages.push(p), 1, force);
    return pages[0];
  };
  assert.strictEqual((await read(false)).ocr, false);
  const forced = await read(true);
  assert.strictEqual(forced.ocr, true);
  assert.match(forced.texte, /Valombre/);
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.save(db, 'piece', { mission_id: m.id, titre: 'Ordonnance' });
  repo.attachFile(db, piece.id, path.join(__dirname, '..', 'essai', 'pieces', 'P1-ordonnance.pdf'));
  repo.retryText(db, piece.id, true);
  assert.strictEqual(repo.nextToRead(db).force, 1);
  db.close();
});

test('empreintes, vérification et essai de sauvegarde', () => {
  const file = tmp();
  const db = store.create(file, PASSWORD);
  const m = demo.load(db);
  const attached = repo.list(db, 'piece', m.id).find((p) => p.fichier_nom);
  assert.match(attached.empreinte, /^[0-9a-f]{64}$/);
  assert.deepStrictEqual(integrity.check(db).problems, []);
  // Une pièce d'avant les empreintes en reçoit une à l'ouverture.
  db.prepare('UPDATE piece SET empreinte = NULL, empreinte_le = NULL').run();
  db.close();
  const reopened = store.open(file, PASSWORD);
  assert.strictEqual(repo.get(reopened, 'piece', attached.id).empreinte, attached.empreinte);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-sauv-'));
  store.setAutoFolder(reopened, folder);
  const copy = store.autoBackup(reopened, file);
  assert.deepStrictEqual(store.testBackup(copy, PASSWORD).problems, []);
  assert.throws(() => store.testBackup(copy, 'un autre mot de passe'), /incorrect/);
  reopened.prepare('UPDATE piece SET fichier = ? WHERE id = ?').run(Buffer.from('altéré'), attached.id);
  assert.match(integrity.check(reopened).problems[0], /ne correspond plus/);
  reopened.close();
});

test('clé de secours : nouveau mot de passe, changements et sauvegardes', () => {
  const file = tmp();
  const db = store.create(file, PASSWORD);
  assert.throws(() => store.createRecoveryKey(db, file, 'mauvais mot de passe'), /incorrect/);
  const key = store.createRecoveryKey(db, file, PASSWORD);
  assert.match(key, /^([1346-9A-HJKMNPQRTV-Z]{4}-){7}[1346-9A-HJKMNPQRTV-Z]{4}$/);
  assert.ok(!fs.readFileSync(`${file}.secours`, 'utf8').includes(PASSWORD));
  store.changePassword(db, file, PASSWORD, 'deuxième mot de passe');
  db.close();
  const other = store.create(tmp(), PASSWORD);
  other.close();
  assert.throws(() => store.recover(file, '0000-0000-0000-0000-0000-0000-0000-0000', 'troisième mot de passe'), /n’ouvre pas/);
  assert.throws(() => store.recover(file, 'trop court', 'troisième mot de passe'), /32 caractères/);
  store.recover(file, key.toLowerCase().replace(/-/g, ' '), 'troisième mot de passe');
  store.open(file, 'troisième mot de passe').close();
  const copy = tmp();
  store.backup(file, copy);
  store.recover(copy, key, 'quatrième mot de passe');
  store.open(copy, 'quatrième mot de passe').close();
});

test('export complet lisible sans le logiciel, clôture et réouverture', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-export-'));
  const res = await archive.exportMission(db, m.id, out);
  assert.deepStrictEqual(res.warnings, []);
  const read = (name) => fs.readFileSync(path.join(res.folder, name));
  const lines = read('empreintes.txt').toString().trim().split('\n');
  assert.strictEqual(lines.length, res.files);
  for (const line of lines) {
    const [hash, name] = line.split('  ');
    assert.strictEqual(integrity.sha256(read(name)), hash, name);
  }
  const data = JSON.parse(read('donnees.json'));
  for (const table of ['mission', 'acteur', 'piece', 'evenement', 'extrait', 'cotation', 'journal']) assert.ok(data.tables[table].length, table);
  assert.ok(data.tables.piece.some((p) => p.fichier_exporte) && data.tables.piece.every((p) => !('fichier' in p)));
  assert.ok(read('index.html').includes('Christine Papin'));

  assert.ok(archive.checks(db, m.id).find((c) => c.texte === 'Le dossier entier a été exporté.').ok);
  assert.throws(() => archive.close(db, m.id, {}), /date/);
  archive.close(db, m.id, { conservation: '2020-01-01' });
  assert.strictEqual(repo.get(db, 'mission', m.id).statut, 'Archivée');
  assert.strictEqual(archive.expired(db).length, 1);
  assert.throws(() => repo.save(db, 'mission', { id: m.id, statut: 'En cours' }), /clos/);
  repo.save(db, 'mission', { id: m.id, statut: 'Archivée', titre: 'Titre corrigé' });
  assert.throws(() => archive.reopen(db, m.id, ' '), /motif/);
  archive.reopen(db, m.id, 'Demande du magistrat');
  assert.strictEqual(repo.get(db, 'mission', m.id).statut, 'En cours');
  assert.ok(repo.journal(db, m.id).some((j) => j.action === 'Dossier rouvert : Demande du magistrat'));
  db.close();
});

test('pilotage : étapes, tâches, relances, liste de contrôle et décisions', () => {
  const file = tmp();
  let db = store.create(file, PASSWORD);
  const m = demo.load(db);
  const etapes = repo.list(db, 'etape');
  assert.strictEqual(etapes.length, 8);
  pilot.setStage(db, m.id, etapes[3].id);
  assert.throws(() => pilot.setStage(db, m.id, 999), /introuvable/);

  const late = repo.save(db, 'tache', { mission_id: m.id, titre: 'Relire les pièces', echeance: '2026-01-01' });
  repo.save(db, 'tache', { mission_id: m.id, titre: 'Demander le dossier médical', etat: 'En attente de réponse', relance: '2026-02-01' });
  let view = pilot.overview(db, '2026-03-01');
  assert.deepStrictEqual(view.tasks.map((x) => [x.retard, x.aRelancer]), [[true, false], [false, true]]);
  assert.strictEqual(view.missions.find((x) => x.id === m.id).etape_id, etapes[3].id);
  assert.match(repo.save(db, 'tache', { id: late.id, etat: 'Faite' }).faite_le, /^\d{4}-/);
  assert.strictEqual(repo.save(db, 'tache', { id: late.id, etat: 'À faire' }).faite_le, null);
  assert.ok(repo.search(db, 'dossier médical').some((x) => x.onglet === 'suivi'));

  const added = pilot.copyChecklist(db, m.id);
  assert.strictEqual(added, 7);
  assert.strictEqual(pilot.copyChecklist(db, m.id), 0);
  const point = repo.list(db, 'controle', m.id)[0];
  assert.match(repo.save(db, 'controle', { id: point.id, fait: 1 }).fait_le, /^\d{4}-/);
  assert.match(repo.save(db, 'decision', { mission_id: m.id, decision: 'Refus d’une pièce', raison: 'Origine inconnue' }).date, /^\d{4}-/);
  const checks = archive.checks(db, m.id).map((c) => c.texte);
  assert.ok(checks.includes('2 tâche(s) ouverte(s).') && checks.includes('6 point(s) de la liste de contrôle à faire.'));

  // Une étape supprimée ne revient pas à la réouverture, et le dossier reste.
  repo.remove(db, 'etape', etapes[3].id);
  db.close();
  db = store.open(file, PASSWORD);
  assert.strictEqual(repo.list(db, 'etape').length, 7);
  assert.strictEqual(repo.get(db, 'mission', m.id).etape_id, null);
  archive.close(db, m.id, { conservation: '2040-01-01' });
  assert.strictEqual(pilot.overview(db).tasks.length, 0);
  db.close();
});

// Un .msg minimal, écrit au format des fichiers composés d'Outlook.
function outlookFile(file) {
  const text = (v) => Buffer.from(v, 'utf16le');
  const entries = [{ name: 'Root Entry', type: 5, length: 0, children: [] }];
  const stream = (parent, name, data) => {
    entries[parent].children.push(entries.length);
    entries.push({ name, type: 2, length: data.length, binaryProvider: () => new Uint8Array(data) });
  };
  const folder = (parent, name) => {
    entries[parent].children.push(entries.length);
    entries.push({ name, type: 1, length: 0, children: [] });
    return entries.length - 1;
  };
  stream(0, '__substg1.0_0037001F', text('Réponse du greffe'));
  stream(0, '__substg1.0_0C1A001F', text('Greffe'));
  stream(0, '__substg1.0_0C1F001F', text('greffe@exemple.fr'));
  stream(0, '__substg1.0_1000001F', text('Veuillez trouver la copie.'));
  const att = folder(0, '__attach_version1.0_#00000000');
  stream(att, '__substg1.0_3707001F', text('copie.txt'));
  stream(att, '__substg1.0_37010102', Buffer.from('contenu de la copie'));
  fs.writeFileSync(file, burn(entries));
}

test('courriels : aperçu, import avec empreintes, brouillon et envoi déclaré', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-mail-'));
  const eml = path.join(dir, 'reponse.eml');
  fs.writeFileSync(eml, [
    'From: =?UTF-8?Q?Ma=C3=AEtre_Dupont?= <dupont@exemple.fr>', 'To: expert@exemple.fr', 'Date: Tue, 3 Mar 2026 10:00:00 +0100', 'Subject: Envoi du certificat',
    'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b"', '',
    '--b', 'Content-Type: text/plain; charset=utf-8', '', 'Voici le certificat demandé.',
    '--b', 'Content-Type: text/plain', 'Content-Disposition: attachment; filename="certificat.txt"', '', 'Certificat fictif', '--b--', '',
  ].join('\r\n'));
  const msg = await mail.read(eml);
  const view = mail.preview(db, m.id, msg);
  assert.deepStrictEqual([view.expediteur, view.date, view.objet, view.jointes.map((a) => a.nom)], ['Maître Dupont <dupont@exemple.fr>', '2026-03-03', 'Envoi du certificat', ['certificat.txt']]);
  const before = repo.list(db, 'piece', m.id).length;
  assert.throws(() => mail.importMail(db, m.id, msg, { sens: 'x', keep: [0] }), /reçu ou envoyé/);
  mail.importMail(db, m.id, msg, { sens: 'Reçu', keep: [0] });
  const pieces = repo.list(db, 'piece', m.id);
  assert.strictEqual(pieces.length, before + 2);
  // Ce qui arrive par courriel est rangé à part des pièces du dossier, jusqu'à ce qu'on l'y verse.
  assert.strictEqual(pieces.filter((p) => p.rangement === 'echange').length, 2);
  const jointe = pieces.find((p) => p.fichier_nom === 'certificat.txt');
  repo.save(db, 'piece', { id: jointe.id, rangement: 'dossier' });
  assert.strictEqual(repo.get(db, 'piece', jointe.id).rangement, 'dossier');
  assert.strictEqual(pieces.find((p) => p.fichier_nom === 'reponse.eml').empreinte, integrity.sha256(fs.readFileSync(eml)));
  const [received] = repo.list(db, 'echange', m.id);
  assert.match(received.jointes, /^certificat\.txt — SHA-256 [0-9a-f]{64}$/);
  assert.throws(() => mail.importMail(db, m.id, msg, { sens: 'Reçu', keep: [] }), /déjà/);
  assert.ok(mail.preview(db, m.id, msg).jointes[0].deja);

  const attached = pieces.find((p) => p.fichier_nom === 'certificat.txt');
  assert.throws(() => mail.draft(db, m.id, { destinataires: 'pas une adresse', objet: 'x' }), /non reconnue/);
  const draft = mail.draft(db, m.id, { destinataires: 'Maître Dupont <dupont@exemple.fr>', objet: 'Bordereau des pièces transmises à la défense\r\nBcc: intrus@exemple.fr', texte: 'Veuillez trouver ci-joint.', pieces: [attached.id], relance: '2026-04-01' });
  assert.ok(!/^Bcc:/m.test(draft.eml.toString()));
  assert.match(draft.eml.toString(), /^X-Unsent: 1$/m);
  // Le brouillon se relit : destinataire, objet accentué, bordereau et pièce identique.
  const out = path.join(dir, 'brouillon.eml');
  fs.writeFileSync(out, draft.eml);
  const back = await mail.read(out);
  assert.strictEqual(back.objet, 'Bordereau des pièces transmises à la défense Bcc: intrus@exemple.fr');
  assert.ok(back.destinataires.includes('Maître Dupont <dupont@exemple.fr>'));
  assert.ok(back.texte.includes(attached.empreinte));
  assert.strictEqual(integrity.sha256(back.attachments[0].data), attached.empreinte);
  mail.markSent(db, draft.id, '2026-03-04');
  assert.throws(() => mail.markSent(db, draft.id), /introuvable/);
  assert.strictEqual(repo.list(db, 'tache', m.id)[0].relance, '2026-04-01');

  const outlook = path.join(dir, 'greffe.msg');
  outlookFile(outlook);
  const other = await mail.read(outlook);
  assert.deepStrictEqual([other.objet, other.expediteur, other.attachments[0].nom, other.attachments[0].data.toString()], ['Réponse du greffe', 'Greffe <greffe@exemple.fr>', 'copie.txt', 'contenu de la copie']);
  fs.writeFileSync(path.join(dir, 'faux.msg'), 'rien');
  await assert.rejects(mail.read(path.join(dir, 'faux.msg')));
  await assert.rejects(mail.read(path.join(dir, 'note.txt')), /\.eml ou \.msg/);
  db.close();
});

test('analyse : fait établi, rapprochements, hypothèses, signalements et synthèse', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const [x, y] = repo.list(db, 'extrait', m.id);
  assert.throws(() => repo.save(db, 'extrait', { id: x.id, statut: 'Fait établi' }), /comment le fait/);
  assert.strictEqual(repo.get(db, 'extrait', x.id).statut, x.statut);
  repo.save(db, 'extrait', { id: x.id, statut: 'Fait établi', verification: 'Vérifié sur la pièce originale' });

  assert.throws(() => repo.save(db, 'rapprochement', { mission_id: m.id, objet: 'x', extrait_a: x.id, extrait_b: x.id }), /différents/);
  const other = repo.save(db, 'mission', { reference: 'A-2', titre: 'Autre', type: 'Expertise criminologique judiciaire' });
  assert.throws(() => repo.save(db, 'rapprochement', { mission_id: other.id, objet: 'x', extrait_a: x.id, extrait_b: y.id }), /autre mission/);

  const h = repo.save(db, 'hypothese', { mission_id: m.id, enonce: 'Hypothèse fictive' });
  assert.match(h.historique, /Non vérifiée$/);
  assert.ok(analyse.signals(db, m.id).some((s) => s.nature === 'Hypothèse non étayée'));
  repo.save(db, 'element', { mission_id: m.id, hypothese_id: h.id, sens: 'Favorable', texte: 'Un indice' });
  assert.ok(analyse.signals(db, m.id).some((s) => s.nature === 'Contre-examen'));
  const changed = repo.save(db, 'hypothese', { id: h.id, degre: 'Affaiblie', motif: 'Nouvelle pièce' });
  assert.match(changed.historique, /Non vérifiée\n.*Affaiblie — Nouvelle pièce$/);
  assert.strictEqual(repo.save(db, 'hypothese', { id: h.id, degre: 'Affaiblie' }).historique, changed.historique);

  assert.deepStrictEqual(analyse.dates('Le 1er juin 1933, puis le 3/2/1933.').sort(), ['1933-02-03', '1933-06-01']);
  const event = repo.list(db, 'evenement', m.id)[0];
  repo.save(db, 'extrait', { mission_id: m.id, texte: 'Les faits du 5 mars 1950.', statut: 'Analyse', evenement_id: event.id });
  const flags = analyse.signals(db, m.id).map((s) => s.nature);
  assert.ok(flags.includes('Date à vérifier') && flags.includes('Référence manquante'));
  assert.ok(analyse.open(db, m.id).some((o) => o.nature === 'Contradiction à éclaircir'));

  const logre = analyse.synthesis(db, m.id, { sujet: 'logre' });
  assert.ok(logre.some((r) => r.libelle === 'Extrait' && r.piece_id) && logre.some((r) => r.libelle === 'Relations'));
  assert.ok(analyse.synthesis(db, m.id, { evenement: event.id }).every((r) => ['Extrait', 'Événement'].includes(r.libelle)));
  assert.throws(() => analyse.synthesis(db, m.id, { sujet: 'a' }), /deux caractères/);
  assert.ok(repo.search(db, 'couteaux').some((r) => r.onglet === 'analyse'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-analyse-'));
  const res = await archive.exportMission(db, m.id, out);
  const data = JSON.parse(fs.readFileSync(path.join(res.folder, 'donnees.json')));
  assert.ok(data.tables.rapprochement.length === 3 && data.tables.hypothese.length === 2 && data.tables.element.length === 4);
  repo.remove(db, 'extrait', x.id);
  db.close();
});

test('rapport : contradictions et hypothèses, avec exclusion au choix', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const text = () => JSON.stringify(report.content(db, m.id).blocks);
  assert.ok(text().includes('Contradictions et corroborations relevées') && text().includes('Nombre de couteaux'));
  assert.ok(text().includes('Hypothèses examinées') && text().includes('Éléments défavorables'));
  // Un extrait écarté du rapport emporte le rapprochement qui le cite.
  const r = repo.list(db, 'rapprochement', m.id).find((x) => x.objet === 'Nombre de couteaux');
  repo.save(db, 'extrait', { id: r.extrait_a, retenu: 'non' });
  assert.ok(!text().includes('Nombre de couteaux'));
  for (const x of repo.list(db, 'rapprochement', m.id)) repo.save(db, 'rapprochement', { id: x.id, retenu: 'non' });
  for (const x of repo.list(db, 'hypothese', m.id)) repo.save(db, 'hypothese', { id: x.id, retenu: 'non' });
  assert.ok(!text().includes('Contradictions et corroborations relevées') && !text().includes('Hypothèses examinées'));
  db.close();
});

test('audit : lecture partielle signalée et document Word borné', async () => {
  const pdf = fs.readFileSync(path.join(__dirname, '../src/assets/demo/le-petit-parisien-1933-09-30.pdf'));
  const pages = [];
  await readText(pdf, 'a.pdf', (p) => pages.push(p), 1, false, { maxPages: 1 });
  assert.deepStrictEqual(pages.map((p) => [p.page, p.total]), [[1, 2]]);
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.list(db, 'piece', m.id).find((p) => p.fichier_nom);
  repo.savePage(db, piece.id, pages[0]);
  repo.finishReading(db, piece.id);
  assert.match(repo.get(db, 'piece', piece.id).texte_etat, /partielle : 1 page\(s\) lues sur 2/);
  repo.savePage(db, piece.id, { page: 2, total: 2, texte: '', ocr: false });
  repo.finishReading(db, piece.id);
  assert.strictEqual(repo.get(db, 'piece', piece.id).texte_etat, 'lu');
  db.close();

  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('word/document.xml', `<w:p>${'a'.repeat(200000)}</w:p>`);
  const docx = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await assert.rejects(readText(docx, 'a.docx', () => {}, 1, false, { maxXml: 1000 }), /trop volumineux/);
  const read = [];
  await readText(docx, 'a.docx', (p) => read.push(p));
  assert.strictEqual(read[0].texte.length, 200000);
});

test('audit : export interrompu sans reste, date impossible, combinaison Chorus inconnue', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-echec-'));
  const original = report.toBuffer;
  report.toBuffer = async () => { throw new Error('disque plein'); };
  try {
    await assert.rejects(archive.exportMission(db, m.id, out), /disque plein/);
  } finally {
    report.toBuffer = original;
  }
  assert.deepStrictEqual(fs.readdirSync(out), []);
  assert.ok(!repo.journal(db, m.id).some((j) => j.action.startsWith('Dossier exporté')));
  assert.throws(() => archive.close(db, m.id, { conservation: '2030-02-31' }), /n’existe pas/);
  assert.throws(() => archive.close(db, m.id, { conservation: '2030-13-01' }), /n’existe pas/);
  assert.deepStrictEqual(chorus.prestations('R92', 'INCONNUE', 'JUGE_D\'INSTRUCTION'), []);
  assert.ok(chorus.prestations('R92', null, null).length > 10);
  db.close();
});

test('audit : coupure pendant le changement de mot de passe', () => {
  for (const moment of ['avant', 'après']) {
    const file = tmp();
    const db = store.create(file, PASSWORD);
    const key = store.createRecoveryKey(db, file, PASSWORD);
    const { renameSync, rmSync } = fs;
    const pragma = db.pragma;
    // « avant » : arrêt avant le changement ; « après » : arrêt avant la mise en place du nouveau fichier.
    if (moment === 'avant') db.pragma = () => { fs.rmSync = () => {}; throw new Error('coupure'); };
    else fs.renameSync = (from, to) => { if (from.endsWith('.secours.nouveau')) throw new Error('coupure'); return renameSync(from, to); };
    try {
      assert.throws(() => store.changePassword(db, file, PASSWORD, 'deuxième mot de passe'), /coupure/);
    } finally {
      Object.assign(fs, { renameSync, rmSync });
      db.pragma = pragma;
    }
    db.close();
    assert.ok(fs.existsSync(`${file}.secours.nouveau`), moment);
    store.recover(file, key, 'troisième mot de passe');
    assert.ok(!fs.existsSync(`${file}.secours.nouveau`), moment);
    store.open(file, 'troisième mot de passe').close();
  }
});

test('grands fichiers : chiffrés hors de la base, sauvegardés, restaurés, vérifiés et exportés', async () => {
  const limits = { ...vault.LIMITS };
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-grand-'));
    const file = path.join(dir, 'dossiers.db');
    let db = store.create(file, PASSWORD);
    const m = demo.load(db);
    // La démonstration est chargée avant d'abaisser les seuils : sa pièce reste dans la base.
    Object.assign(vault.LIMITS, { inline: 1024, max: 20 * 1024 * 1024, read: 6 * 1024 * 1024 });
    // Trois blocs, dont un incomplet.
    const content = crypto.randomBytes(9 * 1024 * 1024 + 5);
    const source = path.join(dir, 'video.bin');
    fs.writeFileSync(source, content);
    const note = path.join(dir, 'note.txt');
    fs.writeFileSync(note, 'Mot rare : anticonstitutionnel. '.repeat(100));
    const prepared = await repo.prepare(db, [source, note]);
    assert.deepStrictEqual(repo.importFiles(db, m.id, [source, note], prepared), { added: 2, errors: [] });
    const piece = repo.list(db, 'piece', m.id).find((p) => p.titre === 'video');
    assert.deepStrictEqual([piece.taille, piece.empreinte], [content.length, integrity.sha256(content)]);
    const [stored] = vault.referenced(db).filter((id) => fs.statSync(vault.locate(file, id)).size > 1e6);
    assert.ok(!fs.readFileSync(vault.locate(file, stored)).includes(content.subarray(0, 64)));

    // Lecture du texte : le petit est lu depuis le dossier chiffré, le trop gros est signalé.
    for (let job = repo.nextToRead(db); job; job = repo.nextToRead(db)) {
      if (job.coffre) assert.ok(vault.read(job.coffre.file, job.coffre.key, job.coffre.size).includes('anticonstitutionnel'));
      repo.setTextState(db, job.id, 'lu');
    }
    assert.match(repo.get(db, 'piece', piece.id).texte_etat, /au-delà de 1 Go/);

    const out = path.join(dir, 'sorti.bin');
    assert.ok(repo.extractLarge(db, piece.id, out));
    assert.ok(fs.readFileSync(out).equals(content));
    assert.deepStrictEqual(integrity.check(db).problems, []);

    const saves = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-grand-sauv-'));
    store.setAutoFolder(db, saves);
    const auto = store.autoBackup(db, file);
    assert.strictEqual(fs.readdirSync(path.join(saves, 'fichiers')).length, 2);
    assert.deepStrictEqual(store.testBackup(auto, PASSWORD).problems, []);
    const manual = path.join(saves, 'manuelle.db');
    store.backup(file, manual, db);
    assert.strictEqual(fs.readdirSync(`${manual}.fichiers`).length, 2);

    const result = await archive.exportMission(db, m.id, saves);
    const data = fs.readFileSync(path.join(result.folder, 'donnees.json'), 'utf8');
    assert.ok(!data.includes('coffre'));
    assert.ok(fs.readFileSync(path.join(result.folder, 'pieces', `${piece.id}-video.bin`)).equals(content));

    assert.throws(() => mail.draft(db, m.id, { destinataires: 'a@exemple.fr', objet: 'x', pieces: [piece.id] }), /200 Mo/);

    // Supprimer la pièce efface son fichier ; la sauvegarde le rend.
    repo.remove(db, 'piece', piece.id);
    vault.sweep(db);
    assert.strictEqual(fs.readdirSync(vault.dirOf(file)).length, 1);
    db.close();
    store.restore(file, manual, PASSWORD);
    db = store.open(file, PASSWORD);
    assert.deepStrictEqual(integrity.check(db).problems, []);
    // Un octet modifié est détecté.
    const altered = vault.locate(file, stored);
    const bytes = fs.readFileSync(altered);
    bytes[5_000_000] ^= 1;
    fs.writeFileSync(altered, bytes);
    assert.match(integrity.check(db).problems.join(), /absent ou altéré/);
    assert.throws(() => repo.extractLarge(db, piece.id, path.join(dir, 'x.bin')));
    assert.ok(!fs.existsSync(path.join(dir, 'x.bin.partiel')));

    const big = path.join(dir, 'trop.bin');
    fs.writeFileSync(big, Buffer.alloc(21 * 1024 * 1024));
    assert.match((await repo.prepare(db, [big])).errors[0].message, /10 Go/);
    db.close();
  } finally {
    Object.assign(vault.LIMITS, limits);
  }
});

test('gros fichiers : texte et PDF lus par morceaux depuis le dossier chiffré', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-morceaux-'));
  // Texte plus long qu'un bloc chiffré, avec un mot accentué à cheval sur la frontière des 4 Mo.
  const CHUNK = 4 * 1024 * 1024;
  const line = 'ligne de relevé fictif numéro zéro\n';
  const before = Buffer.from(line.repeat(Math.floor(CHUNK / Buffer.byteLength(line)) - 1));
  const text = Buffer.concat([before, Buffer.alloc(CHUNK - before.length - 1, 'x'), Buffer.from('étrange fin '.repeat(3000))]);
  const note = path.join(dir, 'releve.txt');
  fs.writeFileSync(note, text);
  const stored = await vault.put(path.join(dir, 'a.db'), note);
  const source = vault.source(vault.locate(path.join(dir, 'a.db'), stored.id), stored.key, stored.size);
  assert.ok(source.read(CHUNK - 5, CHUNK + 7).equals(text.subarray(CHUNK - 5, CHUNK + 7)));
  const pages = [];
  await readText(source, 'releve.txt', (p) => pages.push(p));
  assert.ok(pages.length > 150 && pages.every((p) => p.texte.length <= 20000));
  assert.strictEqual(pages.at(-1).total, pages.length);
  assert.ok(pages.map((p) => p.texte).join(' ').includes('étrange fin'));
  assert.ok(!pages.some((p) => p.texte.includes('\ufffd')));
  const resumed = [];
  await readText(source, 'releve.txt', (p) => resumed.push(p), pages.length);
  assert.deepStrictEqual(resumed.map((p) => p.texte), [pages.at(-1).texte]);
  const utf16 = [];
  await readText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Export Windows', 'utf16le')]), 'a.csv', (p) => utf16.push(p.texte));
  assert.deepStrictEqual(utf16, ['Export Windows']);

  const pdfFile = path.join(__dirname, '../src/assets/demo/le-petit-parisien-1933-09-30.pdf');
  const whole = [];
  await readText(fs.readFileSync(pdfFile), 'a.pdf', (p) => whole.push(p.texte));
  const kept = await vault.put(path.join(dir, 'a.db'), pdfFile);
  const ranged = [];
  // `reload: 0` : le document est rouvert à chaque page, comme pour un très gros fichier.
  await readText(vault.source(vault.locate(path.join(dir, 'a.db'), kept.id), kept.key, kept.size), 'a.pdf', (p) => ranged.push(p.texte), 1, false, { reload: 0 });
  assert.deepStrictEqual(ranged, whole);

  // Affichage par tranches.
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.list(db, 'piece', m.id).find((p) => p.fichier_nom);
  repo.retryText(db, piece.id);
  for (let page = 1; page <= 1200; page++) repo.savePage(db, piece.id, { page, total: 1200, texte: `page ${page}`, ocr: false });
  const view = repo.pieceText(db, piece.id, 1100);
  assert.deepStrictEqual([view.from, view.total, view.pages[0].page, view.pages.some((p) => p.page === 1100)], [1000, 1200, 1001, true]);
  assert.strictEqual(repo.pieceText(db, piece.id).pages.length, 500);
  db.close();
});

test('transmissions : qui a reçu quoi, doublons, attendues, bordereau et traçabilité', async () => {
  const file = tmp();
  let db = store.create(file, PASSWORD);
  const m = demo.load(db);
  const pieces = repo.list(db, 'piece', m.id);
  assert.ok(pieces.every((p) => /^PC-[0-9A-F]{8}$/.test(p.uid)));
  assert.strictEqual(new Set(pieces.map((p) => p.uid)).size, pieces.length);

  assert.throws(() => trace.transmit(db, m.id, { destinataires: 'A', date: '2026-01-05', pieces: [] }), /une pièce/);
  assert.throws(() => trace.transmit(db, m.id, { destinataires: ' ', date: '2026-01-05', pieces: [pieces[0].id] }), /destinataire/);
  trace.transmit(db, m.id, { destinataires: 'Maître A; Maître B', date: '2026-01-05', moyen: 'Recommandé', pieces: [pieces[0].id, pieces[1].id] });
  const draft = mail.draft(db, m.id, { destinataires: 'Maître C <c@exemple.fr>', objet: 'Envoi', pieces: [pieces.find((p) => p.fichier_nom).id] });
  assert.ok(!trace.state(db, m.id).parties.includes('Maître C'), 'un brouillon n’est pas un envoi');
  mail.markSent(db, draft.id, '2026-01-06');
  const view = trace.state(db, m.id);
  const cell = (piece, name) => view.pieces.find((p) => p.id === piece.id).envois[view.parties.indexOf(name)];
  assert.deepStrictEqual(cell(pieces[0], 'Maître B'), [{ date: '2026-01-05', ancienne: false }]);
  assert.deepStrictEqual(cell(pieces.find((p) => p.fichier_nom), 'Maître C'), [{ date: '2026-01-06', ancienne: false }]);

  const note = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crim-doublon-')), 'note.txt');
  fs.writeFileSync(note, 'même contenu');
  assert.ok(!repo.importFiles(db, m.id, [note]).doublons);
  assert.match(repo.importFiles(db, m.id, [note]).doublons[0], /identique/);
  assert.deepStrictEqual(trace.duplicates(db, m.id), [['note', 'note']]);

  repo.save(db, 'attendue', { mission_id: m.id, libelle: 'Dossier médical', relance: '2026-01-01' });
  repo.save(db, 'convocation', { mission_id: m.id, date: '2026-02-01', personne: 'M. X' });
  const pending = pilot.overview(db, '2026-01-15');
  assert.deepStrictEqual([pending.chase.length, pending.meetings.length], [1, 1]);
  assert.ok(archive.checks(db, m.id).some((c) => c.texte.startsWith('1 pièce(s) demandée(s)')));

  const list = trace.bordereau(db, m.id);
  assert.strictEqual(list.blocks.find((b) => b.kind === 'table').rows.length, pieces.length + 2);
  assert.ok((await report.docxBuffer(list)).length > 3000);
  const traced = JSON.stringify(trace.traceability(db, m.id).blocks);
  assert.ok(traced.includes(pieces[0].uid) && traced.includes('notée transmise le 05/01/2026 à Maître A, Maître B') && traced.includes('ne garantit ni'));
  assert.ok(report.toPrint(trace.traceability(db, m.id)).page.includes('<h1>'));

  db.prepare('UPDATE piece SET uid = NULL WHERE id = ?').run(pieces[0].id);
  db.close();
  db = store.open(file, PASSWORD);
  assert.match(repo.get(db, 'piece', pieces[0].id).uid, /^PC-/);
  db.close();
});

test('versions : fichier remplacé gardé, comparaison, rapport figé', async () => {
  const d = versions.diff('a\nb\nc', 'a\nB\nc\nd');
  assert.deepStrictEqual(d.lignes.map((l) => l.type + l.texte), ['=a', '-b', '+B', '=c', '+d']);

  const file = tmp();
  const db = store.create(file, PASSWORD);
  const m = demo.load(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-version-'));
  const write = (name, content) => { const f = path.join(dir, name); fs.writeFileSync(f, content); return f; };
  const piece = repo.save(db, 'piece', { mission_id: m.id, titre: 'Déclaration' });
  const read = (texte) => { repo.savePage(db, piece.id, { page: 1, total: 1, texte, ocr: false }); repo.setTextState(db, piece.id, 'lu'); };
  repo.attachFile(db, piece.id, write('v1.txt', 'Arrivée à 20 h.'));
  read('Arrivée à 20 h.');
  assert.strictEqual(versions.list(db, piece.id).length, 0);
  repo.attachFile(db, piece.id, write('v1bis.txt', 'Arrivée à 20 h.'));
  assert.strictEqual(versions.list(db, piece.id).length, 0, 'un fichier identique ne crée pas de version');
  read('Arrivée à 20 h.');
  repo.attachFile(db, piece.id, write('v2.txt', 'Arrivée à 22 h.'));
  read('Arrivée à 22 h.');
  const [old] = versions.list(db, piece.id);
  assert.strictEqual(repo.list(db, 'piece', m.id).find((p) => p.id === piece.id).versions, 1);
  const cmp = versions.comparePiece(db, old.id);
  assert.deepStrictEqual([cmp.ajoutees, cmp.retirees, cmp.lisible, cmp.complet, cmp.memeFichier], [1, 1, true, true, false]);
  versions.extract(db, old.id, path.join(dir, 'retour.txt'));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'retour.txt'), 'utf8'), 'Arrivée à 20 h.');

  // Grand fichier remplacé : l'ancien reste dans le dossier chiffré et suit la sauvegarde.
  const limit = vault.LIMITS.inline;
  vault.LIMITS.inline = 10;
  try {
    const big = await vault.put(db.name, write('gros1.bin', 'A'.repeat(100)));
    repo.attachFile(db, piece.id, path.join(dir, 'gros1.bin'), big);
    const bigger = await vault.put(db.name, write('gros2.bin', 'B'.repeat(100)));
    repo.attachFile(db, piece.id, path.join(dir, 'gros2.bin'), bigger);
    vault.sweep(db);
    assert.ok(vault.referenced(db).includes(big.id) && fs.existsSync(vault.locate(db.name, big.id)));
    assert.deepStrictEqual(integrity.check(db).problems, []);
    versions.forget(db, versions.list(db, piece.id)[0].id);
    assert.ok(!fs.existsSync(path.join(vault.dirOf(db.name), big.id)), 'la version supprimée est effacée');
  } finally {
    vault.LIMITS.inline = limit;
  }

  assert.throws(() => versions.freeze(db, m.id, ' '), /nom/);
  const first = versions.freeze(db, m.id, 'Prérapport');
  repo.save(db, 'mission', { ...repo.get(db, 'mission', m.id), conclusions: 'Conclusion ajoutée après le prérapport.' });
  const change = versions.compareReports(db, first);
  assert.ok(change.lignes.some((l) => l.type === '+' && l.texte.includes('après le prérapport')));
  const second = versions.freeze(db, m.id, 'Définitif');
  assert.ok(versions.compareReports(db, first, second).ajoutees >= 1);
  assert.ok((await report.docxBuffer(versions.document(db, first))).length > 5000);
  assert.ok(!versions.plain(versions.document(db, first)).includes('après le prérapport'));

  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-archive-v-'));
  const out = await archive.exportMission(db, m.id, target);
  const names = fs.readdirSync(out.folder, { recursive: true }).map(String).map((n) => n.replace(/\\/g, '/'));
  assert.ok(names.some((n) => n.startsWith('pieces/versions/')), 'anciennes versions exportées');
  assert.strictEqual(names.filter((n) => /^rapports\/.*\.docx$/.test(n)).length, 2);

  db.prepare("UPDATE rapport_version SET contenu = replace(contenu, 'Confidentiel', 'Public') WHERE id = ?").run(first);
  assert.match(integrity.check(db).problems.join(), /Prérapport/);
  db.close();
});

test('journal en colonnes : une ligne proposée ne traverse pas la gouttière', async () => {
  const data = fs.readFileSync(path.join(__dirname, '../src/assets/demo/documents/P14 - Police Magazine, février 1933.pdf'));
  const { lignes } = await render(data, 2);
  assert.ok(lignes.some((l) => l.texte.includes('sœurs,')));
  assert.ok(!lignes.some((l) => l.texte.includes('sœurs,') && l.texte.includes('femme et sa')));
  // Les colonnes font un cinquième de page : presque aucune ligne de texte ne dépasse un quart.
  const wide = lignes.filter((l) => l.zone[2] > 0.28 && l.zone[3] < 0.016);
  assert.ok(wide.length <= 3, wide.map((l) => l.texte).join(' | '));
});

test('zone tracée : seul son texte est reconnu', async () => {
  const data = fs.readFileSync(path.join(__dirname, '../src/assets/demo/le-petit-parisien-1933-09-30.pdf'));
  const { lignes } = await render(data, 2);
  const line = lignes.find((l) => l.zone[2] > 0.2 && l.zone[3] > 0.012) || lignes[0];
  const [x, y, w, h] = line.zone;
  const read = await readZone(data, 2, [x, y, Math.min(w, 1 - x), Math.min(h * 4, 1 - y)]);
  assert.ok(read.length > 10 && read.length < 2000, read);
});

test('annotations : page dessinée, lignes placées, surlignage lié au fichier', async () => {
  const pdfFile = path.join(__dirname, '../src/assets/demo/le-petit-parisien-1933-09-30.pdf');
  const page = await render(fs.readFileSync(pdfFile), 99);
  assert.deepStrictEqual([page.number, page.total], [2, 2]);
  assert.strictEqual(Buffer.from(page.image, 'base64').readUInt16BE(0), 0xffd8);
  assert.ok(page.lignes.length > 20 && page.lignes.every((l) => l.texte && l.zone.every((n) => n >= 0 && n <= 1)));

  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.save(db, 'piece', { mission_id: m.id, titre: 'Journal' });
  repo.attachFile(db, piece.id, pdfFile);
  const zones = [page.lignes[0].zone, page.lignes[1].zone];
  assert.throws(() => notes.add(db, piece.id, { page: 2, genre: 'Surlignage' }), /ligne/);
  assert.throws(() => notes.add(db, piece.id, { page: 2, genre: 'Commentaire' }), /commentaire/);
  assert.throws(() => notes.add(db, piece.id, { page: 2, genre: 'Surlignage', zones: [[0, 0, 2, 1]] }), /Zone/);
  notes.add(db, piece.id, { page: 2, genre: 'Surlignage', zones, texte: 'passage zèbre', commentaire: 'à vérifier' });
  notes.add(db, piece.id, { page: 1, genre: 'Signet' });
  assert.deepStrictEqual(notes.list(db, piece.id).map((n) => [n.page, n.genre, n.ancienne]), [[1, 'Signet', false], [2, 'Surlignage', false]]);
  assert.ok(repo.search(db, 'zebre').some((r) => JSON.stringify(r).includes('Annotation')));
  assert.ok(JSON.stringify(notes.summary(db, piece.id).blocks).includes('passage zèbre'));
  assert.ok((await report.docxBuffer(notes.summary(db, piece.id))).length > 3000);

  const other = path.join(path.dirname(db.name), 'autre.pdf');
  fs.writeFileSync(other, Buffer.concat([fs.readFileSync(pdfFile), Buffer.from('\n% autre')]));
  repo.attachFile(db, piece.id, other);
  assert.ok(notes.list(db, piece.id).every((n) => n.ancienne));
  repo.remove(db, 'piece', piece.id);
  assert.strictEqual(db.prepare('SELECT count(*) AS n FROM piece_note').get().n, 0);
  db.close();
});

test('classement proposé à valider, et réponse rattachée à son envoi', () => {
  assert.strictEqual(classer.guess('a.txt', 'PV', 'Procès-verbal d’audition de M. X')[0], 'Audition');
  assert.strictEqual(classer.guess('scene.JPG', 'vue', '')[0], 'Photographie');
  assert.strictEqual(classer.guess('a.pdf', 'Note', 'Rien de reconnaissable'), null);
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const a = repo.save(db, 'piece', { mission_id: m.id, titre: 'Certificat médical du 3 mai' });
  const b = repo.save(db, 'piece', { mission_id: m.id, titre: 'Lettre au greffe' });
  const done = repo.save(db, 'piece', { mission_id: m.id, titre: 'Certificat médical', etiquette: 'Autre' });
  const found = classer.proposals(db, m.id);
  assert.deepStrictEqual(found.filter((p) => [a.id, b.id, done.id].includes(p.id)).map((p) => p.etiquette).sort(), ['Courrier', 'Rapport médical']);
  assert.strictEqual(classer.apply(db, m.id, [found.find((p) => p.id === a.id), { id: done.id, etiquette: 'Scellé' }]), 1);
  assert.deepStrictEqual([a, b, done].map((p) => repo.get(db, 'piece', p.id).etiquette || ''), ['Rapport médical', '', 'Autre']);

  const sent = repo.save(db, 'echange', { mission_id: m.id, sens: 'Envoyé', objet: 'Demande' });
  const answer = repo.save(db, 'echange', { mission_id: m.id, sens: 'Reçu', objet: 'Réponse', repond_a: sent.id });
  assert.strictEqual(repo.get(db, 'echange', answer.id).repond_a, sent.id);
  db.close();
});

test('temps compté automatiquement : cumul, chronomètre prioritaire, dossier clos', () => {
  const file = tmp();
  let db = store.create(file, PASSWORD);
  const m = demo.load(db);
  const before = repo.list(db, 'temps', m.id).length;
  assert.ok(suivi.enabled(db));
  assert.ok(suivi.add(db, m.id, 'Analyse', 2, '2026-05-04'));
  suivi.add(db, m.id, 'Analyse', 3, '2026-05-04');
  const rows = repo.list(db, 'temps', m.id).filter((r) => r.auto);
  assert.deepStrictEqual([rows.length, rows[0].minutes, rows[0].facture], [1, 5, 0]);
  repo.save(db, 'temps', { id: rows[0].id, facture: 1 });
  suivi.add(db, m.id, 'Analyse', 1, '2026-05-04');
  assert.strictEqual(repo.list(db, 'temps', m.id).length, before + 2, 'une ligne facturée n’est plus modifiée');
  for (const bad of [0, -1, 61, 'x']) assert.ok(!suivi.add(db, m.id, 'Analyse', bad));
  repo.startChrono(db, m.id, 'Entretien');
  assert.ok(!suivi.add(db, m.id, 'Analyse', 2));
  repo.stopChrono(db);
  suivi.setEnabled(db, false);
  db.close();
  db = store.open(file, PASSWORD);
  assert.ok(!suivi.enabled(db) && !suivi.add(db, m.id, 'Analyse', 2));
  suivi.setEnabled(db, true);
  db.prepare("UPDATE mission SET statut = 'Archivée' WHERE id = ?").run(m.id);
  assert.ok(!suivi.add(db, m.id, 'Analyse', 2));
  db.close();
});

test('texte balisé : aller-retour avec l’éditeur, reprise dans les documents, noms pseudonymisables', () => {
  const source = '## Titre\nUn **nom** et __une nuance__.\n- puce\n1. première\n> citation\n| A | B |\n| 1 | 2 |\n____ à remplir';
  assert.deepStrictEqual(markup.blocks(source).map((b) => b.type), ['h', 'p', 'ul', 'ol', 'quote', 'table', 'p']);
  assert.strictEqual(markup.strip('Un **nom** et __une nuance__, puis ____.'), 'Un nom et une nuance, puis ____.');
  assert.ok(markup.toHtml('<script>x</script> **a**').startsWith('<p>&lt;script&gt;'));
  const el = (nodeName, ...childNodes) => ({ nodeType: 1, nodeName, childNodes });
  const txt = (nodeValue) => ({ nodeType: 3, nodeValue });
  const body = el('BODY', el('H2', txt('Titre')), el('P', txt('Un '), el('STRONG', txt('nom ')), txt('ici')), el('UL', el('LI', txt('a'), el('UL', el('LI', txt('b'))))),
    el('OL', el('LI', txt('x')), el('LI', txt('y'))), el('BLOCKQUOTE', el('P', txt('dit'))), el('TABLE', el('TBODY', el('TR', el('TD', txt('A')), el('TD', txt('B|C'))))), el('P', txt('\u00a0')), el('P', txt('l1'), el('BR'), txt('l2')));
  assert.strictEqual(markup.fromDom(body), '## Titre\nUn **nom** ici\n- a\n  - b\n1. x\n2. y\n> dit\n| A | B/C |\n\nl1\nl2');

  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  repo.save(db, 'mission', { ...repo.get(db, 'mission', m.id), conclusions: '## Synthèse\nMme **Lancelin** est __citée__.\n- point\n| Nom | Rôle |\n| Christine | mise en cause |' });
  const doc = report.content(db, m.id);
  const bold = doc.blocks.find((b) => b.runs?.some((r) => r.bold && r.text === 'Lancelin'));
  assert.strictEqual(bold.text, 'Mme Lancelin est citée.');
  assert.ok(doc.blocks.some((b) => b.kind === 'table' && b.head[0] === 'Nom'));
  assert.ok(report.toPrint(doc).page.includes('<strong>Lancelin</strong>'));
  assert.ok(!JSON.stringify(doc.blocks).includes('**'));
  pseudonym.suggest(db, m.id);
  assert.ok(!JSON.stringify(pseudonym.report(db, m.id).blocks).includes('Lancelin'), 'un nom en gras est aussi remplacé');
  db.close();
});

test('OpenDocument : rapport écrit, relu par le logiciel', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const data = await odt.toBuffer(report.content(db, m.id));
  assert.strictEqual(data.subarray(30, 38).toString(), 'mimetype');
  assert.ok(data.includes('application/vnd.oasis.opendocument.text'));
  const pages = [];
  await readText(data, 'rapport.odt', (p) => pages.push(p.texte));
  assert.ok(pages[0].includes('Papin') && pages[0].includes('Fait à'));
  db.close();
});

test('lecteur : un enregistrement est servi par morceaux, repères et transcription', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.save(db, 'piece', { mission_id: m.id, titre: 'Audition enregistrée' });
  const file = path.join(path.dirname(db.name), 'son.mp3');
  fs.writeFileSync(file, Buffer.from('0123456789'));
  repo.attachFile(db, piece.id, file);
  assert.deepStrictEqual([media.serve(db, piece.id).status, media.serve(db, piece.id).body.toString()], [200, '0123456789']);
  const part = media.serve(db, piece.id, 'bytes=2-5');
  assert.deepStrictEqual([part.status, part.body.toString(), part.headers['Content-Range']], [206, '2345', 'bytes 2-5/10']);
  assert.strictEqual(media.serve(db, piece.id, 'bytes=-3').body.toString(), '789');
  assert.strictEqual(media.serve(db, piece.id, 'bytes=20-').status, 416);
  assert.strictEqual(media.serve(db, 999999).status, 404);
  notes.add(db, piece.id, { page: 0, genre: 'Repère', commentaire: 'début' });
  notes.add(db, piece.id, { page: 3725, genre: 'Repère' });
  assert.ok(JSON.stringify(notes.summary(db, piece.id).blocks).includes('1:02:05 – Repère'));
  assert.throws(() => notes.add(db, piece.id, { page: 0, genre: 'Signet' }), /Page/);
  notes.transcribe(db, piece.id, 'Le témoin dit **zèbre**.');
  assert.ok(repo.search(db, 'zebre').length > 0);
  db.close();
});

test('documents d’essai : chaque fichier rejoint la pièce de sa cote, sans rien écraser', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const { found, ignored } = repo.matchByCote(db, m.id, ['/x/P4 - Le Journal.pdf', '/x/P12 - deja.pdf', '/x/p17.pdf', '/x/P40 - rien.pdf', '/x/notes.pdf', '/x/P4 bis.pdf']);
  assert.deepStrictEqual(found.map((f) => repo.get(db, 'piece', f.id).cote), ['P4', 'P17']);
  assert.deepStrictEqual(ignored, ['P12 - deja.pdf', 'P40 - rien.pdf', 'notes.pdf', 'P4 bis.pdf']);
  assert.ok(repo.list(db, 'acteur', m.id).some((a) => a.nom === 'M. Lancelin' && a.profession === 'Ancien avoué'));
  db.close();
});

test('démonstration : les documents livrés avec le logiciel sont joints à leur pièce', () => {
  const folder = path.dirname(tmp());
  fs.writeFileSync(path.join(folder, 'P4 - coupure.pdf'), '%PDF-1.4 essai');
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db, { documents: folder });
  const p4 = repo.list(db, 'piece', m.id).find((p) => p.cote === 'P4');
  assert.strictEqual(p4.fichier_nom, 'P4 - coupure.pdf');
  assert.ok(p4.note.startsWith('Reproduction jointe'));
  db.close();
});

test('démonstration : chaque reproduction livrée trouve sa pièce', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = loadWithDocuments(db);
  const sans = repo.list(db, 'piece', m.id).filter((p) => !p.fichier_nom).map((p) => p.cote);
  assert.deepStrictEqual(sans, ['P1', 'P2', 'P3']);
  db.close();
});

test('texte lu : une page corrigée à la main est cherchable et survit à une relecture', () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.save(db, 'piece', { mission_id: m.id, titre: 'Coupure' });
  const file = path.join(path.dirname(db.name), 'coupure.pdf');
  fs.writeFileSync(file, '%PDF-1.4 essai');
  repo.attachFile(db, piece.id, file);
  for (const page of [1, 2, 3]) repo.savePage(db, piece.id, { page, total: 3, texte: `brouillé ${page}`, ocr: true });
  repo.correctPage(db, piece.id, 2, 'Le pétunia est lisible.');
  assert.ok(repo.search(db, 'petunia').length > 0);
  repo.retryText(db, piece.id, true);
  assert.strictEqual(repo.nextToRead(db).from, 1);
  repo.savePage(db, piece.id, { page: 1, total: 3, texte: 'relu 1', ocr: true });
  assert.strictEqual(repo.nextToRead(db).from, 3);
  repo.savePage(db, piece.id, { page: 2, total: 3, texte: 'relu 2', ocr: true });
  assert.deepStrictEqual(repo.pieceText(db, piece.id).pages.map((p) => p.texte), ['relu 1', 'Le pétunia est lisible.']);
  assert.throws(() => repo.correctPage(db, piece.id, 9, 'x'), /introuvable/);
  db.close();
});

test('surligneurs : sujets renommables, couleur gardée et écrite dans le relevé', () => {
  const notes = require('../src/core/notes');
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const piece = repo.save(db, 'piece', { mission_id: m.id, titre: 'Coupure' });
  notes.setColors(db, { vert: 'Alibi' });
  assert.deepStrictEqual([notes.colors(db).vert, notes.colors(db).jaune], ['Alibi', 'Général']);
  notes.add(db, piece.id, { page: 1, genre: 'Surlignage', zones: [[0, 0, 0.5, 0.1]], couleur: 'vert' });
  notes.add(db, piece.id, { page: 1, genre: 'Surlignage', zones: [[0, 0, 0.5, 0.1]], couleur: 'inconnue' });
  assert.deepStrictEqual(notes.list(db, piece.id).map((n) => n.couleur), ['vert', 'jaune']);
  assert.ok(JSON.stringify(notes.summary(db, piece.id)).includes('Alibi (vert)'));
  db.close();
});

test('couleurs et surlignement : gardés depuis l’éditeur, rien hors de la palette', () => {
  const markup = require('../src/core/markup');
  const node = (nodeName, childNodes, style) => ({ nodeType: 1, nodeName, childNodes, getAttribute: () => style || null });
  const txt = (nodeValue) => ({ nodeType: 3, nodeName: '#text', nodeValue });
  const body = node('body', [node('p', [txt('Un '), node('span', [node('strong', [txt('fait')]), txt(' établi ')], 'background-color: rgb(255, 242, 77);'),
    node('span', [txt('ici')], 'color: #b00020;'), node('span', [txt(' et là')], 'color: #123456;')])]);
  const value = markup.fromDom(body);
  assert.strictEqual(value, 'Un ⟦s=jaune|**fait** établi⟧ ⟦c=rouge|ici⟧ et là');
  assert.strictEqual(markup.strip(value), 'Un fait établi ici et là');
  assert.deepStrictEqual(markup.runs(value)[1], { text: 'fait', highlight: 'FFF24D', bold: true });
  assert.ok(markup.toHtml(value).includes('<span style="color: #b00020;">ici</span>'));
  assert.strictEqual(markup.strip('⟦c=inconnue|x⟧ ⟦c=rouge|y'), '⟦c=inconnue|x⟧ ⟦c=rouge|y');
});

test('changement de nom : une base existante reste trouvée, une nouvelle va sous le nouveau nom', () => {
  const { dataDir } = require('../src/core/donnees');
  const root = path.dirname(tmp());
  const put = (dir) => { fs.mkdirSync(path.join(root, dir), { recursive: true }); fs.writeFileSync(path.join(root, dir, 'dossiers.db'), 'x'); };
  assert.strictEqual(dataDir({ appData: root }), path.join(root, 'Syndesinoema'));
  assert.strictEqual(dataDir({ portableDir: root }), path.join(root, 'Syndesinoema-Data'));
  put('Criminologie Expert');
  put('Criminologie-Data');
  assert.strictEqual(dataDir({ appData: root }), path.join(root, 'Criminologie Expert'));
  assert.strictEqual(dataDir({ portableDir: root }), path.join(root, 'Criminologie-Data'));
  put('criminologie-expert');
  assert.strictEqual(dataDir({ appData: root }), path.join(root, 'criminologie-expert'));
  const { folderOf } = require('../src/core/donnees');
  assert.strictEqual(folderOf(path.join(root, 'Syndesinoema.exe')), undefined);
  fs.writeFileSync(path.join(root, 'portable.txt'), 'x');
  assert.strictEqual(folderOf(path.join(root, 'Syndesinoema.exe')), root);
});

test('pièce jointe et rapport Word', async () => {
  const db = store.create(tmp(), PASSWORD);
  const m = demo.load(db);
  const [piece] = repo.list(db, 'piece', m.id);
  const source = path.join(os.tmpdir(), `piece-${process.pid}.txt`);
  fs.writeFileSync(source, 'contenu');
  assert.strictEqual(repo.attachFile(db, piece.id, source).fichier_nom, path.basename(source));
  assert.strictEqual(repo.readFile(db, piece.id).contenu.toString(), 'contenu');
  assert.strictEqual(repo.list(db, 'piece', m.id)[0].fichier, undefined);
  const buffer = await report.toBuffer(db, m.id);
  assert.strictEqual(buffer.subarray(0, 2).toString(), 'PK');
  fs.writeFileSync(process.env.REPORT_OUT || path.join(os.tmpdir(), `rapport-${process.pid}.docx`), buffer);
  db.close();
});

test('une image seule s’affiche et sa zone se lit ; le texte d’un courriel est lu', async () => {
  const { createCanvas } = require('@napi-rs/canvas');
  const { extract, render, readZone } = require('../src/core/extract');
  const canvas = createCanvas(800, 200);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 800, 200);
  context.fillStyle = '#000';
  context.font = '40px sans-serif';
  context.fillText('Le témoin arrive à huit heures.', 30, 100);
  const png = canvas.toBuffer('image/png');
  const shown = await render(png, 1);
  assert.deepStrictEqual([shown.total, shown.scan, shown.lignes.length], [1, true, 0]);
  assert.match(await readZone(png, 1, [0, 0.2, 1, 0.5]), /témoin arrive/);
  const eml = Buffer.from('From: Greffe <greffe@exemple.fr>\r\nTo: expert@exemple.fr\r\nSubject: Convocation\r\nDate: Mon, 21 Dec 2026 16:05:00 +0100\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nAudience reportée au lundi.\r\n');
  const pages = [];
  assert.strictEqual(await extract(eml, 'message.eml', async (p) => pages.push(p)), true);
  assert.match(pages[0].texte, /Objet : Convocation[\s\S]*Audience reportée au lundi\./);
});

test('un message Outlook sans texte brut donne le texte de son HTML', () => {
  const { htmlText } = require('../src/core/mail');
  const html = Buffer.from('<html><head><style>p{color:red}</style></head><body><!-- x --><p>R&eacute;union&nbsp;report&#233;e</p><p>à lundi.</p></body></html>');
  assert.strictEqual(htmlText({ html, internetCodepage: 65001 }), 'Réunion reportée\nà lundi.');
});

test('les quatre niveaux de titre de l’éditeur sont gardés', () => {
  const markup = require('../src/core/markup');
  const text = '## Un\n### Deux\n#### Trois\n##### Quatre';
  assert.deepStrictEqual(markup.blocks(text).map((b) => b.level), [2, 3, 4, 5]);
  assert.strictEqual(markup.toHtml(text), '<h2>Un</h2><h3>Deux</h3><h4>Trois</h4><h5>Quatre</h5>');
  const node = (nodeName, value) => ({ nodeType: 1, nodeName, childNodes: [{ nodeType: 3, nodeValue: value }], getAttribute: () => null });
  assert.strictEqual(markup.fromDom({ childNodes: [node('H2', 'Un'), node('H3', 'Deux'), node('H4', 'Trois'), node('H5', 'Quatre')] }), text);
});

test('une espace insécable de ponctuation est gardée, les autres redeviennent des espaces', () => {
  const markup = require('../src/core/markup');
  const node = { nodeType: 1, nodeName: 'P', childNodes: [{ nodeType: 3, nodeValue: 'Dit\u00a0: «\u00a0oui\u00a0»\u00a0\u00a0puis' }], getAttribute: () => null };
  assert.strictEqual(markup.fromDom({ childNodes: [node] }), 'Dit\u00a0: «\u00a0oui\u00a0»  puis');
});

test('alignement, retrait, taille et listes imbriquées sont gardés', () => {
  const markup = require('../src/core/markup');
  assert.strictEqual(markup.toHtml('⟦u=souligne|ici⟧'), '<p><span style="text-decoration: underline;">ici</span></p>');
  assert.strictEqual(markup.fromDom({ childNodes: [{ nodeType: 1, nodeName: 'P', getAttribute: () => null, childNodes: [{ nodeType: 1, nodeName: 'SPAN', getAttribute: () => 'text-decoration: underline;', childNodes: [{ nodeType: 3, nodeValue: 'ici' }] }] }] }), '⟦u=souligne|ici⟧');
  const text = '⟦p=centre:0⟧Au milieu\n⟦p=:2⟧En retrait ⟦t=grand|plus grand⟧\n- un\n  - deux\n- trois';
  assert.strictEqual(markup.toHtml(text), '<p style="text-align: center;">Au milieu</p><p style="padding-left: 80px;">En retrait <span style="font-size: 14pt;">plus grand</span></p><ul><li>un<ul><li>deux</li></ul></li><li>trois</li></ul>');
  assert.strictEqual(markup.strip(text), 'Au milieu\nEn retrait plus grand\n- un\n  - deux\n- trois');
  assert.deepStrictEqual(markup.blocks(text).map((b) => [b.align, b.indent, b.depth]), [['centre', undefined, undefined], [undefined, 2, undefined], [undefined, undefined, undefined], [undefined, undefined, 1], [undefined, undefined, undefined]]);
});

test('clé de secours : aucun signe ambigu, et les anciennes clés restent lues', () => {
  const recovery = require('../src/core/recovery');
  const keys = Array.from({ length: 200 }, () => recovery.generate().key).join('');
  assert.doesNotMatch(keys, /[025OSILU]/);
  const secret = Buffer.alloc(19, 0xab);
  assert.ok(recovery.decode(recovery.encode(secret).toLowerCase()).some((s) => s.equals(secret)));
  // Une clé d'avant : « 0 », « 2 », « 5 » et « S » y figurent, « O » vaut zéro.
  const [ancienne] = recovery.decode('0000-0000-0000-0000-0000-0000-0000-25SZ');
  assert.equal(ancienne.length, 20);
  assert.deepEqual(recovery.decode('OOOO-0000-0000-0000-0000-0000-0000-25SZ'), [ancienne]);
});

test('texte reconnu : paragraphes recollés, débris écartés, mots douteux signalés', () => {
  const { compose } = require('../src/core/extract');
  const line = (texts, x0, x1, confidence = 90) => ({ confidence, bbox: { x0, x1 }, words: texts.map((t) => (typeof t === 'string' ? { text: t, confidence: 90 } : t)) });
  const data = { blocks: [{ paragraphs: [
    { lines: [line(['La', 'tentative', 'des', 'conseil-'], 0, 100), line(['lers', 'a', { text: 'échoué', confidence: 30 }, { text: '|', confidence: 20 }], 0, 98), line(['ici.'], 0, 20)] },
    { lines: [line([{ text: '=~', confidence: 10 }], 0, 5, 10)] },
    { lines: [line(['Liste', 'courte'], 0, 30), line(['autre', 'ligne', 'bien', 'plus', 'longue'], 0, 100)] },
  ] }] };
  assert.deepEqual(compose(data), { texte: 'La tentative des conseillers a échoué ici.\n\nListe courte\nautre ligne bien plus longue', douteux: ['échoué'] });
});

test('mise en page : les colonnes sont séparées, une page sans colonnes reste entière', () => {
  const { createCanvas } = require('@napi-rs/canvas');
  const { columns } = require('../src/core/layout');
  // Des « mots » : de petits pavés noirs, rangés en lignes sur les largeurs données.
  const page = (spans, rule) => {
    const canvas = createCanvas(1000, 1400);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 1000, 1400);
    context.fillStyle = '#000';
    context.fillRect(60, 60, 880, 30); // un titre sur toute la largeur
    if (rule) context.fillRect(40, 120, 920, 2); // un filet en travers
    let seed = 7;
    const next = (n) => { seed = (seed * 31 + 11) % 997; return seed % n; };
    for (const [left, right] of spans) {
      for (let y = 150; y < 1300; y += 18) {
        for (let x = left; x < right - 20;) {
          const w = Math.min(14 + next(40), right - x);
          context.fillRect(x, y, w, 9);
          x += w + 6;
        }
      }
    }
    return canvas;
  };
  const found = columns(page([[60, 480], [500, 940]], true));
  const tall = found.filter((b) => b[3] > 0.5);
  assert.equal(tall.length, 2);
  assert.ok(tall[0][0] < tall[1][0] && tall[0][0] + tall[0][2] <= tall[1][0]);
  assert.equal(columns(page([[60, 940]])), null);
});
