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
  // Contrôle automatique d'accessibilité (WCAG 2.2 A et AA) de l'écran affiché.
  const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  const violations = [];
  const audit = async (screen) => {
    await page.evaluate(`${axe};0`);
    const found = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] })
      .then((r) => r.violations.map((v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)));
    violations.push(...found.map((v) => `[${screen}] ${v}`));
  };
  const toast = (text) => page.locator('#toast', { hasText: text }).waitFor();

  await audit('verrou');
  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await page.getByLabel('Confirmation').fill('mot de passe d’essai');
  await click('Créer ma base');
  await click('Charger un exemple fictif');
  await audit('accueil');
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
  await page.getByLabel(/^Élément/).fill('Consommation d’alcool (exemple)');
  await click('Enregistrer');
  await page.locator('.dimensions li', { hasText: 'Consommation' }).waitFor();
  await audit('passage à l’acte');
  await page.screenshot({ path: path.join(shots, 'passage-acte.png'), fullPage: true });

  await click('Évaluation');
  await click('Ouvrir');
  await page.getByLabel('Cotation').first().selectOption('Présent');
  await page.getByLabel('Pièce source').first().selectOption({ index: 1 });
  await click('Enregistrer');
  await toast('Enregistré.');
  await audit('évaluation');
  await page.screenshot({ path: path.join(shots, 'evaluation.png') });

  const report = path.join(shots, 'rapport.docx');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, report);
  await click('Rapport');
  await click('Exporter le rapport Word');
  await toast('Rapport exporté');
  assert.ok(fs.statSync(report).size > 3000);

  await click('Temps et honoraires');
  await page.getByText('Total : 1 h 30 · honoraires').waitFor();

  await click('Commanditaires');
  await page.getByText('Me Exemple').waitFor();
  await audit('commanditaires');
  await click('Grilles et trames');
  await page.getByText('Premier entretien').waitFor();
  await audit('grilles');
  await click('Sécurité');
  await audit('sécurité');
  await click('Missions');
  await click('Nouvelle mission');
  await page.getByLabel('Référence').fill('AD-1');
  await page.getByLabel('Objet de la mission').fill('Analyse (fictive)');
  await page.getByLabel('Type de mission').selectOption('Analyse de dossier');
  await click('Enregistrer');
  assert.strictEqual(await page.getByRole('button', { name: 'Entretiens', exact: true }).count(), 0);
  await click('Constats');
  await click('Ajouter');
  await page.locator('textarea[name="description"]').fill('Horaires contradictoires (exemple)');
  await click('Enregistrer');
  await page.getByText('Horaires contradictoires').waitFor();
  await click('Missions');
  await audit('liste');
  await page.screenshot({ path: path.join(shots, 'accueil.png') });
  await click('Verrouiller');
  await page.getByLabel('Mot de passe').fill('mauvais');
  await click('Ouvrir');
  await toast('Mot de passe incorrect.');
  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await click('Ouvrir');
  await page.getByText('DEMO-001').first().waitFor();

  // Le clavier seul permet de créer un élément, et le focus n'est pas perdu.
  await click('Commanditaires');
  await page.getByRole('button', { name: 'Ajouter' }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel(/Nom ou raison sociale/).waitFor();
  assert.strictEqual(await page.evaluate(() => document.activeElement.name), 'nom');
  await audit('formulaire');

  assert.deepStrictEqual(violations, []);
  assert.deepStrictEqual(errors, []);
  await app.close();
  console.log('Parcours complet : OK', shots);
})().catch(async (err) => { console.error(err); if (lastPage) { console.error('Message affiché :', await lastPage.locator('#toast').textContent()); await lastPage.screenshot({ path: path.join(process.env.SHOTS || os.tmpdir(), 'echec.png') }); } process.exit(1); });
