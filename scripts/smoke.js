'use strict';

// Parcours de bout en bout dans le logiciel réel (Linux sans écran : xvfb-run -a node scripts/smoke.js).
const { _electron } = require('playwright');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let lastPage;

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-'));
  const shots = process.env.SHOTS || data;
  const app = await _electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox'], env: { ...process.env, CRIMINOLOGIE_DATA_DIR: data } });
  const page = await app.firstWindow();
  lastPage = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
  const toast = (text) => page.locator('#toast', { hasText: text }).waitFor();

  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await page.getByLabel('Confirmation').fill('mot de passe d’essai');
  await click('Créer ma base');
  await click('Charger un exemple fictif');
  await page.screenshot({ path: path.join(shots, 'missions.png') });
  await click('Ouvrir');

  await click('Entretiens');
  await click('Ajouter');
  await page.getByLabel('Personne rencontrée').fill('Témoin FICTIF');
  await page.getByLabel('Partir d’une trame').selectOption({ label: 'Premier entretien' });
  assert.match(await page.getByLabel('Compte rendu').inputValue(), /Parcours de vie/);
  await click('Enregistrer');
  await page.getByText('Témoin FICTIF').waitFor();

  await click('Passage à l’acte');
  await click('Ajouter');
  await page.locator('select[name="dimension_id"]').selectOption({ label: 'Biologique' });
  await page.getByLabel('Élément', { exact: true }).fill('Consommation d’alcool (exemple)');
  await click('Enregistrer');
  await page.locator('.dimensions li', { hasText: 'Consommation' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'passage-acte.png'), fullPage: true });

  await click('Évaluation');
  await click('Ouvrir');
  await page.getByLabel('Cotation').first().selectOption('Présent');
  await page.getByLabel('Pièce source').first().selectOption({ index: 1 });
  await click('Enregistrer');
  await toast('Enregistré.');
  await page.screenshot({ path: path.join(shots, 'evaluation.png') });

  const report = path.join(shots, 'rapport.docx');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, report);
  await click('Rapport');
  await click('Exporter le rapport Word');
  await toast('Rapport exporté');
  assert.ok(fs.statSync(report).size > 3000);

  await click('Temps passé');
  await page.getByText('Total : 1 h 30').waitFor();
  await click('Verrouiller');
  await page.getByLabel('Mot de passe').fill('mauvais');
  await click('Ouvrir');
  await toast('Mot de passe incorrect.');
  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await click('Ouvrir');
  await page.getByText('DEMO-001').waitFor();

  assert.deepStrictEqual(errors, []);
  await app.close();
  console.log('Parcours complet : OK', shots);
})().catch(async (err) => { console.error(err); if (lastPage) { console.error('Message affiché :', await lastPage.locator('#toast').textContent()); await lastPage.screenshot({ path: path.join(process.env.SHOTS || os.tmpdir(), 'echec.png') }); } process.exit(1); });
