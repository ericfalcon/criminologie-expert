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
  // APP_BINARY permet de rejouer le parcours sur le logiciel empaqueté.
  const app = await _electron.launch({ executablePath: process.env.APP_BINARY || require('electron'), args: [...(process.env.APP_BINARY ? [] : [path.join(__dirname, '..')]), '--no-sandbox'], env: { ...process.env, CRIMINOLOGIE_DATA_DIR: data } });
  const page = await app.firstWindow();
  // Sans les fondus : l'audit des contrastes ne doit pas tomber au milieu de l'un d'eux.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  lastPage = page;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  // L'éditeur d'un champ long, une fois chargé.
  const cadre = (name) => page.frameLocator(`textarea[name="${name}"] + .tox iframe`).locator('body');
  const pret = async (name) => {
    await page.waitForFunction((n) => window.tinymce?.get().some((e) => e.getElement().name === n && e.initialized), name);
  };
  const rediger = async (name, text) => {
    await pret(name);
    await cadre(name).fill(text);
    await page.waitForFunction(([n, t]) => document.querySelector(`textarea[name="${n}"]`).value.includes(t), [name, text]);
  };
  const barres = () => page.locator('.tox-editor-header:visible').count();
  // Les boutons de la barre de l'éditeur (« Annuler »…) ne sont pas visés.
  const click = (name) => page.getByRole('button', { name, exact: true }).and(page.locator(':not(.tox-tbtn)')).first().click();
  // Les rubriques repliées du menu de dossier sont dépliées pour que le parcours atteigne leurs boutons.
  await page.evaluate(() => {
    const open = () => { for (const d of document.querySelectorAll('.rubriques details:not([open])')) d.open = true; };
    new MutationObserver(open).observe(document.body, { childList: true, subtree: true });
  });
  // Contrôle automatique d'accessibilité (WCAG 2.2 A et AA) de l'écran affiché.
  const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  const violations = [];
  const audit = async (screen) => {
    await page.evaluate(`${axe};0`);
    const found = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] })
      .then((r) => r.violations.map((v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)));
    violations.push(...found.map((v) => `[${screen}] ${v}`));
    const echappes = await page.evaluate(() => {
      const textes = document.createTreeWalker(document.querySelector('#app') || document.body, NodeFilter.SHOW_TEXT);
      const trouves = [];
      for (let n = textes.nextNode(); n; n = textes.nextNode()) if (/^(null|undefined|false|NaN|\[object Object\])$/.test(n.textContent.trim())) trouves.push(n.textContent.trim());
      return trouves;
    });
    violations.push(...echappes.map((t) => `[${screen}] texte échappé : ${t}`));
    if (process.env.TOUS) await page.screenshot({ path: path.join(process.env.TOUS, `${screen.replace(/[^\p{L}\p{N}]+/gu, '-')}.png`), fullPage: true });
  };
  const toast = (text) => page.locator('#toast', { hasText: text }).waitFor();
  // Les textes longs sont des éditeurs : « fill » y écrit comme on le ferait à l'écran.
  const Locator = Object.getPrototypeOf(page.locator('body'));
  const remplir = Locator.fill;
  Locator.fill = async function (value, options) {
    if (!await this.evaluate((el) => el.matches('textarea.large'))) return remplir.call(this, value, options);
    return this.evaluate(async (el, texte) => {
      while (!window.tinymce.get(el.id)?.initialized) await new Promise((r) => setTimeout(r, 50));
      const editor = window.tinymce.get(el.id);
      editor.setContent(window.Markup.toHtml(texte));
      editor.dispatch('input');
    }, value);
  };

  await audit('verrou');
  await page.screenshot({ path: path.join(shots, 'verrou.png') });
  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await page.getByLabel('Confirmation').fill('mot de passe d’essai');
  await click('Créer ma base');
  await click('Charger l’exemple (affaire Papin, 1933)');
  await audit('accueil');
  await page.screenshot({ path: path.join(shots, 'missions.png') });
  await click('Ouvrir');

  await click('Entretiens');
  await click('Ajouter');
  await page.getByLabel('Personne rencontrée').fill('Témoin FICTIF');
  await page.getByLabel('Type d’entretien').selectOption('Premier contact');
  await page.getByLabel('Ajouter les rubriques d’une trame').selectOption({ label: 'Premier entretien' });
  await page.locator('textarea[name="rubrique1"]').waitFor({ state: 'attached' });
  assert.strictEqual(await page.getByLabel('Personne rencontrée').inputValue(), 'Témoin FICTIF');
  // Aucune barre tant qu'on n'écrit pas ; une seule ensuite, celle du champ en cours.
  await pret('rubrique1');
  assert.equal(await barres(), 0);
  await rediger('rubrique1', 'Enfance à la campagne.');
  await page.locator('.tox-editor-header:visible').first().waitFor();
  assert.equal(await barres(), 1);
  // Le surlignement de la barre d'outils est gardé dans le texte enregistré.
  await page.evaluate(() => {
    const editor = window.tinymce.get().find((e) => e.getElement().name === 'rubrique1');
    editor.execCommand('SelectAll');
    editor.execCommand('HiliteColor', false, '#fff24d');
  });
  await page.waitForFunction(() => document.querySelector('textarea[name="rubrique1"]').value.startsWith('⟦s=jaune|'));
  await audit('entretien par rubriques');
  await page.screenshot({ path: path.join(shots, 'entretien.png'), fullPage: true });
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

  await click('Missions');
  await click('Commanditaires');
  await page.getByText('Me Exemple').waitFor();
  await audit('commanditaires');
  await click('Paramètres');
  await click('Grilles et trames');
  await page.getByText('Premier entretien').waitFor();
  await audit('grilles');
  await click('Paramètres');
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
  await page.getByText('DEMO-PAPIN').first().waitFor();

  // Modèles de rapport, paragraphes types, recherche, relations, frise et comparaison.
  await click('Paramètres');
  await click('Modèles de rapport');
  await page.getByLabel(/^Nom du cabinet/).fill('Cabinet fictif');
  await click('Enregistrer');
  await toast('Enregistré.');
  await page.getByRole('button', { name: /^Descendre la section/ }).first().click();
  await click('Enregistrer le plan');
  await toast('Plan enregistré.');
  await click('Ajouter');
  await page.getByLabel(/^Titre \(/).fill('Réserve d’usage');
  await rediger('contenu', 'Ces conclusions valent à la date du rapport.');
  await page.locator('form:has(textarea[name="contenu"]) button[type="submit"]').click();
  await page.getByText('Ces conclusions valent').waitFor();
  await audit('modèles');

  await click('Recherche');
  await page.getByLabel('Rechercher dans tous les dossiers').fill('travaille à');
  await click('Rechercher');
  await page.getByText(/résultat\(s\)/).waitFor();
  await audit('recherche');
  await click('Ouvrir');
  await page.locator('svg.graph').waitFor();
  assert.strictEqual(await page.locator('svg.graph line').count(), 10);
  assert.strictEqual(await page.locator('svg.graph circle, svg.graph rect').count(), 10);
  await page.getByText('Christine Papin – travaille à – Maison Lancelin, Le Mans').waitFor();
  await page.screenshot({ path: path.join(shots, 'relations.png'), fullPage: true });
  await audit('relations');
  await click('Ajouter une relation');
  assert.ok(await page.getByLabel('Liste pour « Quel lien »').locator('option').count() > 5, 'Des liens sont proposés.');
  await page.getByLabel(/^Liste pour « Qui/).selectOption('Christine Papin');
  assert.strictEqual(await page.locator('input[name="de"]').inputValue(), 'Christine Papin');
  await page.getByLabel('Liste pour « Quel lien »').selectOption('connaît');
  await page.locator('input[name="vers"]').fill('Voisine');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByText('Christine Papin – connaît – Voisine').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('svg.graph line').length === 11);

  await click('Chronologie');
  await page.locator('.frise button').nth(11).waitFor();
  assert.strictEqual(await page.locator('.frise button').count(), 12);
  assert.strictEqual(await page.locator('.frise .annee').first().innerText(), '1931');
  await page.locator('.frise button').first().click();
  await page.getByText('Premier événement de la chronologie.').waitFor();
  await page.screenshot({ path: path.join(shots, 'frise.png'), fullPage: true });
  await audit('frise');

  await click('Rapport');
  await pret('conclusions');
  await page.getByLabel('Insérer un paragraphe type dans « Conclusions »').selectOption({ label: 'Réserve d’usage' });
  assert.match(await page.locator('textarea[name="conclusions"]').inputValue(), /date du rapport/);
  await click('Enregistrer');
  await toast('Enregistré.');

  await click('Évaluation');
  await click('Nouvelle évaluation');
  await page.getByLabel('Cotation').first().selectOption('Absent');
  await click('Enregistrer');
  await toast('Enregistré.');
  await click('Retour');
  await click('Comparer');
  await page.getByRole('table').waitFor();
  await page.screenshot({ path: path.join(shots, 'comparaison.png'), fullPage: true });
  await audit('comparaison');

  // Export PDF avec filigrane.
  const pdf = path.join(shots, 'rapport.pdf');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, pdf);
  await click('Rapport');
  await click('Exporter le rapport PDF');
  await toast('PDF exporté');
  assert.strictEqual(fs.readFileSync(pdf).subarray(0, 4).toString(), '%PDF');
  await audit('rapport');

  // Sauvegarde automatique : choix du dossier, puis copie au verrouillage après une modification.
  const saves = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-sauv-'));
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, saves);
  await click('Paramètres');
  await click('Sécurité');
  await click('Choisir un dossier');
  await toast('Sauvegarde automatique activée');
  await audit('sauvegarde');
  assert.strictEqual(fs.readdirSync(saves).length, 1);
  await click('Verrouiller');
  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await click('Ouvrir');
  await page.getByText('DEMO-PAPIN').first().waitFor();
  assert.strictEqual(fs.readdirSync(saves).length, 2);

  // Ne rien perdre : vérification, essai de sauvegarde, clé de secours, mot de passe oublié.
  await click('Paramètres');
  await click('Sécurité');
  await click('Vérifier la base et les fichiers');
  await page.getByText(/Base en cours : .* aucune anomalie/).waitFor();
  const copie = path.join(saves, fs.readdirSync(saves).filter((n) => n.endsWith('.db')).sort().pop());
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, copie);
  await page.getByLabel('Mot de passe de la sauvegarde').fill('mot de passe d’essai');
  await click('Tester une sauvegarde');
  await page.getByText(/Sauvegarde testée : .* aucune anomalie/).waitFor();
  await page.getByText(/Dernier essai de sauvegarde réussi : \d/).waitFor();
  assert.strictEqual(await page.getByText('false', { exact: true }).count(), 0);
  await page.getByLabel('Mot de passe actuel').first().fill('mot de passe d’essai');
  await click('Créer une clé de secours');
  const cle = (await page.locator('.secret').textContent()).trim();
  await audit('sécurité');
  await page.screenshot({ path: path.join(shots, 'securite.png'), fullPage: true });
  await click('Verrouiller');
  await click('Mot de passe oublié');
  await audit('mot de passe oublié');
  await page.getByLabel('Clé de secours').fill(cle);
  await page.getByLabel('Nouveau mot de passe').fill('mot de passe d’essai');
  await page.getByLabel('Confirmation').fill('mot de passe d’essai');
  await click('Changer le mot de passe');
  await toast('Mot de passe changé');
  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await click('Ouvrir');
  await page.getByText('DEMO-PAPIN').first().waitFor();

  // Pilotage : étape, tâche en retard, liste de contrôle, décision.
  await click('Missions');
  await click('Ouvrir');
  await click('Suivi');
  await page.getByLabel('Étape du dossier').selectOption({ label: 'Analyse' });
  await toast('Étape enregistrée.');
  await click('Reprendre la liste type');
  await toast('point(s) ajouté(s).');
  await click('Marquer fait');
  await toast('Point fait.');
  await click('Ajouter');
  await page.getByLabel(/^Tâche/).fill('Relancer le commanditaire');
  await page.getByLabel('Échéance').fill('2026-01-01');
  await click('Enregistrer');
  await page.getByText('Relancer le commanditaire').waitFor();
  await audit('suivi');
  await page.screenshot({ path: path.join(shots, 'suivi.png'), fullPage: true });
  await click('Accueil');
  await page.getByRole('heading', { name: 'À faire' }).waitFor();
  await page.getByText('En retard', { exact: true }).waitFor();
  await audit('accueil');
  await page.screenshot({ path: path.join(shots, 'accueil.png'), fullPage: true });
  await click('Marquer faite');
  await toast('Tâche faite.');
  assert.strictEqual(await page.getByText('En retard', { exact: true }).count(), 0);

  // Temps compté seul dans un dossier, pas sur l'accueil.
  await page.evaluate(() => minuteur.compter(600));
  await click('Missions');
  await click('Ouvrir');
  await click('Pièces');
  await page.getByRole('heading', { name: 'Pièces du dossier' }).waitFor();
  await page.evaluate(() => minuteur.compter(125));
  await click('Journal');
  await page.getByRole('heading', { name: /^Journal du dossier/ }).waitFor();
  await audit('journal');
  await click('Temps et honoraires');
  await page.getByText('Lecture des pièces · 2 min · automatique').waitFor();
  assert.strictEqual(await page.getByText('· 10 min · automatique').count(), 0);
  assert.ok(await page.getByLabel('Compter le temps automatiquement').isChecked());
  await audit('temps et suivi automatique');
  await click('Paramètres');
  await click('Comptage du temps');
  await page.getByLabel('Compter le temps automatiquement').waitFor();
  await audit('réglage du comptage');
  await click('Grilles et trames');
  await page.getByText('Listes de contrôle types').waitFor();
  await audit('modèles de pilotage');

  // Courriels : import avec aperçu, brouillon, envoi déclaré.
  const courrier = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-mail-')), 'reponse.eml');
  fs.writeFileSync(courrier, ['From: greffe@exemple.fr', 'To: expert@exemple.fr', 'Date: Tue, 3 Mar 2026 10:00:00 +0100', 'Subject: Copie demandée', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b"', '', '--b', 'Content-Type: text/plain', '', 'Ci-joint.', '--b', 'Content-Type: text/plain', 'Content-Disposition: attachment; filename="copie.txt"', '', 'Copie fictive', '--b--', ''].join('\r\n'));
  const brouillon = path.join(path.dirname(courrier), 'brouillon.eml');
  await app.evaluate(({ dialog, shell }, [source, cible]) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: cible });
    shell.openPath = async () => '';
  }, [courrier, brouillon]);
  await click('Missions');
  await click('Ouvrir');
  await click('Échanges');
  await click('Importer un courriel');
  await page.getByText('De greffe@exemple.fr').waitFor();
  await audit('aperçu d’un courriel');
  await click('Importer ce message');
  await toast('Message importé.');
  await click('Préparer un courriel');
  await page.getByLabel(/^À /).fill('greffe@exemple.fr');
  await page.getByLabel('Objet').fill('Bordereau de pièces');
  await page.getByLabel(/ copie$/).check();
  await page.getByLabel(/^Attendre une réponse/).fill('2027-02-01');
  await audit('brouillon');
  await click('Créer le brouillon');
  await toast('Brouillon ouvert.');
  assert.match(fs.readFileSync(brouillon, 'utf8'), /X-Unsent: 1/);
  await click('Marquer envoyé');
  await toast('Envoi noté.');
  await audit('échanges');
  await page.screenshot({ path: path.join(shots, 'echanges.png'), fullPage: true });

  // Analyse : signalements, hypothèse, synthèse.
  await click('Missions');
  await click('Ouvrir');
  await click('Analyse');
  await page.getByText('Nombre de couteaux').first().waitFor();
  await page.getByText('Registre des hypothèses').waitFor();
  await page.locator('.tuiles[role="navigation"] button').nth(3).waitFor();
  await page.screenshot({ path: path.join(shots, 'analyse-haut.png') });
  await page.getByText('Éléments pour et contre').waitFor();
  await page.getByLabel('Personne, organisation, lieu ou mot', { exact: true }).fill('Logre');
  await click('Rassembler');
  await page.getByText(/élément\(s\) trouvé\(s\)/).waitFor();
  await audit('analyse');
  await page.screenshot({ path: path.join(shots, 'analyse.png'), fullPage: true });

  const vaultModule = path.resolve(__dirname, '../src/core/vault.js');
  // Grand fichier (seuil abaissé) : chiffré hors de la base, lu par le processus séparé, exporté.
  await app.evaluate((_, module) => { process.mainModule.require(module).LIMITS.inline = 1000; }, vaultModule);
  const dossierGrand = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-grand-'));
  const grand = path.join(dossierGrand, 'grand-releve.txt');
  fs.writeFileSync(grand, 'Relevé volumineux fictif. '.repeat(500));
  const copieGrand = path.join(dossierGrand, 'copie.txt');
  await app.evaluate(({ dialog }, [source, cible]) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: cible });
  }, [grand, copieGrand]);
  await click('Missions');
  await click('Ouvrir');
  await click('Pièces');
  await click('Importer des fichiers');
  await toast('1 fichier(s) importé(s).');
  const fiche = page.locator('.card.row', { hasText: 'grand-releve' }).first();
  await fiche.getByText('Texte lu : 1 page(s)').waitFor();
  await fiche.getByText('Menu', { exact: true }).click();
  await fiche.getByRole('button', { name: 'Enregistrer une copie sur l’ordinateur', exact: true }).click();
  for (let i = 0; i < 50 && !fs.existsSync(copieGrand); i++) await page.waitForTimeout(100);
  assert.strictEqual(fs.readFileSync(copieGrand, 'utf8'), fs.readFileSync(grand, 'utf8'));
  await app.evaluate((_, module) => { process.mainModule.require(module).LIMITS.inline = 200 * 1024 * 1024; }, vaultModule);

  // Transmissions : qui a reçu quoi, pièce attendue, bordereau.
  const bordereau = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-bord-')), 'bordereau.pdf');
  await app.evaluate(({ dialog }, cible) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: cible }); }, bordereau);
  await click('Missions');
  await click('Ouvrir');
  await click('Transmissions');
  await click('Noter une transmission');
  await page.getByLabel(/^Destinataires/).fill('Maître Essai');
  await page.locator('fieldset input[type=checkbox]').first().check();
  await click('Enregistrer la transmission');
  await toast('Transmission notée');
  await page.getByRole('columnheader', { name: 'Maître Essai' }).waitFor();
  await audit('transmissions');
  await page.screenshot({ path: path.join(shots, 'transmissions.png'), fullPage: true });
  await click('Bordereau (PDF)');
  await toast('Document exporté.');
  assert.strictEqual(fs.readFileSync(bordereau).subarray(0, 5).toString(), '%PDF-');

  // Rapport figé puis comparé.
  await click('Missions');
  await click('Ouvrir');
  await click('Rapport');
  await page.getByLabel('Nom de la version').fill('Prérapport');
  await click('Figer le rapport actuel');
  await toast('Version figée.');
  await audit('rapport avec version figée');
  await rediger('conclusions', 'Conclusion ajoutée après le prérapport.');
  await page.getByRole('button', { name: /^Enregistrer/ }).last().click();
  await click('Comparer à l’état actuel');
  await page.locator('ins', { hasText: 'après le prérapport' }).waitFor();
  await audit('comparaison de versions');
  await page.screenshot({ path: path.join(shots, 'versions.png'), fullPage: true });

  // Remplacement du fichier d'une pièce : l'ancien reste consultable et comparable.
  const dossierVersions = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-version-'));
  const choisir = async (nom, texte) => {
    const f = path.join(dossierVersions, nom);
    fs.writeFileSync(f, texte);
    await app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, f);
  };
  await click('Missions');
  await click('Ouvrir');
  await page.getByRole('button', { name: 'Pièces', exact: true }).click();
  await choisir('declaration-remplacee.txt', 'Arrivée à 20 h.');
  await click('Importer des fichiers');
  const ficheVersion = page.locator('.card.row', { hasText: 'declaration-remplacee' });
  await ficheVersion.getByText('Texte lu', { exact: false }).waitFor();
  await choisir('declaration-corrigee.txt', 'Arrivée à 22 h.');
  const deplier = () => ficheVersion.getByText('Menu', { exact: true }).click();
  await deplier();
  await ficheVersion.getByRole('button', { name: 'Remplacer par un autre fichier' }).click();
  await ficheVersion.getByText('Texte lu', { exact: false }).waitFor();
  await deplier();
  await audit('menu d’une pièce');
  await ficheVersion.getByRole('button', { name: 'Voir les anciens fichiers (1)' }).waitFor();
  await ficheVersion.getByText('Texte lu', { exact: false }).waitFor();
  await ficheVersion.getByRole('button', { name: 'Voir les anciens fichiers (1)' }).click();
  await audit('versions d’une pièce');
  await click('Comparer au fichier actuel');
  await page.locator('del', { hasText: '20 h' }).waitFor();
  await page.locator('ins', { hasText: '22 h' }).waitFor();

  // Annotation d'un PDF : lignes surlignées au clavier et à la souris, relevé.
  await click('Missions');
  await click('Ouvrir');
  await page.getByRole('button', { name: 'Pièces', exact: true }).click();
  await page.locator('.card.row', { hasText: 'P12 –' }).getByRole('button', { name: 'Lire et annoter' }).click();
  await page.locator('.feuille img').waitFor();
  const premiere = page.locator('.feuille .ligne').first();
  await premiere.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByText('2 ligne(s) choisie(s).').waitFor();
  // Changer de surligneur ne recolore pas les lignes déjà choisies.
  await page.getByRole('radio', { name: 'Les faits' }).check();
  assert.strictEqual(await premiere.getAttribute('data-couleur'), 'jaune');
  await page.getByRole('radio', { name: 'Général' }).check();
  await page.getByLabel('Commentaire').fill('Passage à recouper.');
  await click('Surligner');
  await toast('Surlignage enregistré.');
  assert.strictEqual(await page.locator('.feuille .marque').count(), 2);
  // Zone tracée en glissant, avec un autre surligneur, sur l'image agrandie.
  await click('Zoom +');
  await page.getByText('125 %').waitFor();
  await page.getByRole('radio', { name: 'Témoignages' }).check();
  await page.locator('.cadre').scrollIntoViewIfNeeded();
  const vue = await page.locator('.cadre').boundingBox();
  await page.mouse.move(vue.x + 60, vue.y + 60);
  await page.mouse.down();
  await page.mouse.move(vue.x + 260, vue.y + 160, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.outils textarea').value.length > 0, null, { timeout: 120000 });
  await click('Relever un extrait');
  await page.waitForFunction(() => document.querySelector('.outils [name=texte]')?.value.length > 0, null, { timeout: 120000 });
  await click('Surligner');
  await page.locator('.feuille .marque.vert').waitFor();
  await audit('lecture et annotation');
  await page.screenshot({ path: path.join(shots, 'annotation.png') });

  // Reconnaissance d'un PDF numérisé dans le logiciel lui-même, pas seulement sous Node.
  await click('Retour aux pièces');
  const numerise = page.locator('.card.row', { hasText: 'P12 –' });
  await numerise.getByText('Menu', { exact: true }).click();
  await numerise.getByRole('button', { name: 'Relire l’image des pages (OCR)' }).click();
  await numerise.getByText(/Texte lu : 2 page|Texte : échec/).waitFor({ timeout: 360000 });
  assert.match(await numerise.locator('[data-texte]').innerText(), /^Texte lu : 2 page/);

  // Correction d'une page de texte lu.
  await page.locator('.card.row', { hasText: 'P12 –' }).getByRole('button', { name: 'Voir le texte' }).click();
  // Annuler referme l'extrait et la correction ; un passage sélectionné se surligne.
  await click('Relever un extrait, page 1');
  await page.locator('#page-1 form [name=texte]').waitFor({ state: 'attached' });
  await page.locator('#page-1 .barre-page').getByRole('button', { name: 'Annuler' }).click();
  assert.strictEqual(await page.locator('#page-1 form').count(), 0);
  await page.locator('#page-1 .texte').evaluate((el) => {
    // Les douze premiers caractères, même si des mots sont soulignés.
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let node = walker.nextNode();
    range.setStart(node, 0);
    let left = 12;
    while (left > node.length) { left -= node.length; node = walker.nextNode(); }
    range.setEnd(node, left);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  await click('Surligner la sélection');
  await page.locator('#page-1 .texte mark').waitFor();
  await page.getByText(/^Passages surlignés de la page \(\d+\)/).click();
  await audit('texte surligné');
  await page.screenshot({ path: path.join(shots, 'texte.png') });
  // Les surlignages faits sur l'image de la page figurent aussi dans la liste.
  const retirer = page.locator('#page-1').getByRole('button', { name: 'Retirer le surlignage' });
  const avant = await retirer.count();
  await retirer.last().click();
  await page.waitForFunction((n) => document.querySelectorAll('#page-1 details .row').length === n - 1, avant);
  // L'image de la page accompagne le texte, et s'agrandit pendant la correction.
  await page.locator('#page-1 .image-page img').waitFor({ timeout: 120000 });
  await page.locator('#page-1 .douteux').first().waitFor({ state: 'attached' });
  await click('Corriger le texte, page 1');
  await page.locator('#page-1').getByRole('button', { name: 'Mot douteux suivant' }).click();
  assert.ok(await page.getByLabel('Texte de la page 1').evaluate((a) => a.selectionEnd > a.selectionStart));
  await page.locator('#page-1').getByRole('button', { name: 'Zoom +' }).click();
  await page.locator('#page-1').getByRole('button', { name: 'Zoom +' }).click();
  await page.locator('#page-1 .image-page').getByText('150 %').waitFor();
  await audit('correction avec image');
  await page.screenshot({ path: path.join(shots, 'correction.png') });
  await page.getByLabel('Texte de la page 1').fill('Coupure corrigée à la main.');
  await click('Enregistrer la correction');
  await toast('Texte corrigé.');
  // Page lue par reconnaissance : le texte d'une zone tracée est reconnu à la demande.
  await page.getByRole('heading', { name: 'Page 1 (texte corrigé par vous)' }).waitFor();
  await audit('texte corrigé');
  await page.screenshot({ path: path.join(shots, 'texte-corrige.png') });
  await click('Retour aux pièces');
  // Les deux rangements se choisissent, et la liste se filtre.
  await page.getByRole('button', { name: /^Reçues par les échanges \(\d+\)$/ }).click();
  await page.getByRole('heading', { name: 'Reçues par les échanges' }).waitFor();
  await page.getByRole('button', { name: /^Pièces du dossier \(\d+\)$/ }).click();
  await page.getByLabel('Filtrer les pièces').fill('parisien');
  await page.getByText(/^\d+ pièce\(s\) affichée\(s\)$/).waitFor();
  assert.equal(await page.locator('.card.row:visible', { hasText: 'P9 –' }).count(), 0);
  await page.getByLabel('Filtrer les pièces').fill('');
  await audit('liste des pièces');
  // La fiche d'une pièce montre le document à côté de la saisie.
  await page.locator('.card.row', { hasText: 'P12 –' }).getByRole('button', { name: 'Modifier' }).click();
  await page.locator('.apercu img').waitFor({ timeout: 120000 });
  await audit('fiche d’une pièce');
  await page.screenshot({ path: path.join(shots, 'fiche-piece.png') });
  await click('Annuler');
  await page.locator('.card.row', { hasText: 'P12 –' }).getByRole('button', { name: 'Lire et annoter' }).click();
  await page.locator('.feuille img').waitFor();
  assert.strictEqual(await page.locator('.feuille .ligne').count(), 0, 'Aucune ligne proposée sur une page reconnue.');
  await page.locator('.cadre').scrollIntoViewIfNeeded();
  const reconnu = await page.locator('.cadre').boundingBox();
  await page.mouse.move(reconnu.x + 20, reconnu.y + 20);
  await page.mouse.down();
  await page.mouse.move(reconnu.x + reconnu.width - 40, reconnu.y + 260, { steps: 6 });
  await page.mouse.up();
  await page.getByText(/Texte relevé sur l’image|Aucun texte reconnu/).waitFor({ timeout: 120000 });
  await click('Retour aux pièces');

  // Classement proposé puis validé.
  await click('Pièces');
  await choisir('certificat-medical.txt', 'Certificat médical du 3 mai.');
  await click('Importer des fichiers');
  await page.locator('.card.row', { hasText: 'certificat-medical' }).getByText('Texte lu', { exact: false }).waitFor();
  await click('Proposer des étiquettes');
  await page.getByRole('heading', { name: 'Classement proposé' }).waitFor();
  await page.locator('fieldset input[type=checkbox]').first().check();
  await audit('pièces et classement proposé');
  await page.screenshot({ path: path.join(shots, 'pieces.png') });
  await click('Appliquer les propositions cochées');
  await toast('1 pièce(s) classée(s).');

  // Éditeur : gras et puces au clavier, enregistrés en texte balisé, repris en OpenDocument.
  const odtCible = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-odt-')), 'rapport.odt');
  await app.evaluate(({ dialog }, cible) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: cible }); }, odtCible);
  await click('Missions');
  await click('Ouvrir');
  await click('Rapport');
  await rediger('discussion', 'Début.');
  await cadre('discussion').press('End');
  await cadre('discussion').press('Enter');
  await cadre('discussion').press('Control+b');
  await cadre('discussion').pressSequentially('Important');
  await page.waitForFunction(() => document.querySelector('textarea[name="discussion"]').value === 'Début.\n**Important**');
  await audit('rapport avec éditeur');
  await page.screenshot({ path: path.join(shots, 'editeur.png'), fullPage: true });
  await page.locator('form:has(textarea[name="discussion"]) button[type="submit"]').click();
  await toast('Enregistré.');
  await click('Exporter le rapport OpenDocument (.odt)');
  await toast('Rapport exporté.');
  assert.strictEqual(fs.readFileSync(odtCible).subarray(30, 38).toString(), 'mimetype');

  // Enregistrement : lu dans le logiciel, repère et transcription, temps compté.
  const dossierSon = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-son-'));
  const son = path.join(dossierSon, 'audition-sonore.wav');
  const echantillons = 8000 * 20;
  const wav = Buffer.alloc(44 + echantillons);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + echantillons, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(echantillons, 40);
  wav.fill(128, 44);
  fs.writeFileSync(son, wav);
  await app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, son);
  await click('Pièces');
  await click('Importer des fichiers');
  await page.locator('.card.row', { hasText: 'audition-sonore' }).getByRole('button', { name: 'Écouter' }).click();
  await page.waitForFunction(() => document.querySelector('audio')?.duration === 20);
  await click('Avancer de 5 s');
  await click('Lecture ou pause');
  await page.waitForFunction(() => document.querySelector('audio').currentTime > 5.4);
  await click('Lecture ou pause');
  await page.getByLabel('Commentaire du repère').fill('Passage à réécouter');
  await click('Poser un repère');
  await toast('Repère posé.');
  await page.getByRole('button', { name: 'Aller à 00:05' }).waitFor();
  await rediger('transcription', 'Le témoin parle du tournesol.');
  await click('Enregistrer la transcription');
  await toast('Transcription enregistrée');
  await audit('lecteur audio');
  await page.screenshot({ path: path.join(shots, 'lecteur.png'), fullPage: true });

  // Documents d'essai : le fichier rejoint la pièce qui porte sa cote.
  const essaiCote = path.join(dossierSon, 'P1 - coupure.txt');
  fs.writeFileSync(essaiCote, 'Coupure retranscrite pour l’essai.');
  await app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, essaiCote);
  await click('Retour aux pièces');
  await click('Joindre aux pièces déjà inscrites (d’après la cote)');
  await toast('1 fichier(s) joint(s).');
  await click('Personnes');
  await page.getByRole('heading', { name: 'Fiches des personnes et intervenants' }).waitFor();
  await click('+ Ajouter une personne concernée');
  await page.getByLabel('Lieu de naissance').waitFor();
  assert.strictEqual(await page.locator('select[name="concernee"]').inputValue(), 'oui');
  await click('Annuler');
  await click('Léa Papin');
  await page.getByRole('heading', { name: 'Léa Papin', exact: true }).waitFor();
  await page.getByText('Propos relevés').waitFor();
  await audit('fiche d’une personne');
  await page.screenshot({ path: path.join(shots, 'fiche.png'), fullPage: true });
  await click('Modifier');
  await page.waitForFunction(() => document.querySelector('input[name="nom"]')?.value === 'Léa Papin');
  await click('Annuler');
  const everyone = page.getByLabel('Toutes les personnes du dossier, par rôle');
  const listed = await everyone.locator('option').allTextContents();
  assert.ok(listed.includes('Léa Papin (personne concernée)'), 'La liste des personnes est complète.');
  await everyone.selectOption({ label: 'Léonie Lancelin' });
  await page.getByRole('heading', { name: 'Léonie Lancelin', exact: true }).waitFor();
  await click('Retour à la liste');
  await audit('personnes');
  await page.screenshot({ path: path.join(shots, 'personnes.png') });
  await click('Pièces');

  // Propositions pour « Qui le dit ».
  await click('Extraits');
  await click('Ajouter');
  await page.getByLabel('Pièce source').selectOption({ label: 'P9 – Le Journal, 30 septembre 1933, page 4' });
  const auteurs = page.getByLabel(/^Liste pour « Qui le dit/);
  const propositions = await auteurs.locator('option').evaluateAll((list) => list.map((o) => o.value));
  assert.ok(propositions.includes('Le Journal') && propositions.includes('Léa Papin'), propositions.join(', '));
  await auteurs.selectOption('Léa Papin');
  assert.strictEqual(await page.locator('input[name="auteur"]').inputValue(), 'Léa Papin');
  // « Annuler » du formulaire, et non celui de la barre de l'éditeur.
  await page.locator('button:not(.tox-tbtn)', { hasText: /^Annuler$/ }).first().click();
  await click('Pièces');

  // Vidéo : un court film fabriqué sur place, lu par le même lecteur.
  const film = path.join(dossierSon, 'scene-filmee.webm');
  const octets = await page.evaluate(async () => {
    const toile = Object.assign(document.createElement('canvas'), { width: 64, height: 48 });
    const dessin = toile.getContext('2d');
    const recorder = new MediaRecorder(toile.captureStream(25), { mimeType: 'video/webm;codecs=vp8' });
    const morceaux = [];
    recorder.ondataavailable = (e) => morceaux.push(e.data);
    recorder.start();
    for (let i = 0; i < 25; i++) {
      dessin.fillStyle = i % 2 ? '#333' : '#999';
      dessin.fillRect(0, 0, 64, 48);
      await new Promise((r) => setTimeout(r, 40));
    }
    await new Promise((r) => { recorder.onstop = r; recorder.stop(); });
    return [...new Uint8Array(await new Blob(morceaux).arrayBuffer())];
  });
  fs.writeFileSync(film, Buffer.from(octets));
  await app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, film);
  await click('Importer des fichiers');
  await page.locator('.card.row', { hasText: 'scene-filmee' }).getByRole('button', { name: 'Regarder' }).click();
  await page.waitForFunction(() => document.querySelector('video')?.videoWidth === 64);
  await click('Lecture ou pause');
  await page.waitForFunction(() => document.querySelector('video').currentTime > 0.2);
  await audit('lecteur vidéo');

  // Export complet, clôture, réouverture.
  const sortie = fs.mkdtempSync(path.join(os.tmpdir(), 'crim-ui-export-'));
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, sortie);
  await click('Missions');
  await click('Ouvrir');
  await click('Clôture et export');
  await click('Exporter le dossier');
  await toast('Dossier exporté');
  assert.ok(fs.existsSync(path.join(sortie, fs.readdirSync(sortie)[0], 'index.html')));
  await audit('clôture');
  await page.screenshot({ path: path.join(shots, 'cloture.png'), fullPage: true });
  await page.getByLabel('Conserver jusqu’au').fill('2040-01-01');
  await click('Clore le dossier');
  await toast('Dossier clos.');
  await page.getByLabel('Motif de la réouverture').fill('Essai');
  await audit('dossier clos');
  await click('Rouvrir le dossier');
  await toast('Dossier rouvert.');

  // Acteurs, glisser-déposer, chronomètre, journal, tableau de bord et verrouillage rapide.
  await click('Missions');
  await click('Ouvrir');
  await audit('dossier');
  await click('Personnes');
  await page.getByText('Léonie Lancelin').filter({ visible: true }).first().waitFor();
  await audit('dossier');
  await click('Pièces');
  const dropped = path.join(data, 'audition-deposee.txt');
  fs.writeFileSync(dropped, 'contenu');
  // Un vrai fichier est nécessaire pour obtenir son chemin : on passe par un champ de fichier temporaire.
  await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'essai'; document.body.append(i); });
  await page.locator('#essai').setInputFiles(dropped);
  await page.evaluate(() => {
    const input = document.getElementById('essai');
    const transfer = new DataTransfer();
    transfer.items.add(input.files[0]);
    input.remove();
    document.querySelector('.drop').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  });
  await toast('1 fichier(s) importé(s).');
  await page.getByText('audition-deposee', { exact: true }).waitFor();
  await audit('pièces');

  await click('Temps et honoraires');
  await click('Démarrer le chronomètre');
  await click('Arrêter et enregistrer');
  await toast('Temps enregistré.');
  await click('Journal');
  await page.getByText('Rapport exporté en PDF').waitFor();

  await click('Accueil');
  await page.getByRole('heading', { name: 'Reprendre' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'tableau.png'), fullPage: true });
  await audit('tableau de bord');

  await click('Nouvelle mission');
  await page.getByLabel(/^Référence/).fill('BROUILLON');
  await page.keyboard.press('Control+l');
  await page.getByText('Écran verrouillé').waitFor();
  assert.strictEqual(await page.getByLabel(/^Référence/).isVisible(), false);
  await audit('verrouillage rapide');
  await page.getByLabel('Mot de passe').fill('mauvais');
  await click('Reprendre');
  await toast('Mot de passe incorrect.');
  await page.getByLabel('Mot de passe').fill('mot de passe d’essai');
  await click('Reprendre');
  assert.strictEqual(await page.getByLabel(/^Référence/).inputValue(), 'BROUILLON');
  await click('Annuler');

  // Expertise judiciaire : réponses aux questions et mémoire de frais.
  await click('Missions');
  await click('Ouvrir');
  await page.getByLabel('Type de mission').selectOption('Expertise criminologique judiciaire');
  await click('Enregistrer');
  await click('Rapport');
  await click('Reprendre les questions de la mission');
  await toast('2 question(s) reprise(s).');
  await audit('rapport judiciaire');
  await click('Mémoire de frais');
  await click('Ajouter');
  await page.getByLabel(/^Désignation/).fill('Examen de la personne');
  await page.getByLabel(/^Quantité/).fill('2');
  await page.getByLabel(/^Prix unitaire/).fill('150');
  await page.locator('form:has(input[name="libelle"]) button[type="submit"]').click();
  await page.getByText('Total à payer : 300,00').waitFor();
  const memo = path.join(shots, 'memoire.pdf');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, memo);
  await click('Exporter le mémoire en PDF');
  await toast('Mémoire exporté');
  assert.strictEqual(fs.readFileSync(memo).subarray(0, 4).toString(), '%PDF');
  await audit('mémoire');
  // Saisie guidée : fenêtre flottante, copie, fermeture au verrouillage.
  const [floating] = await Promise.all([app.waitForEvent('window'), click('Saisie guidée Portail')]);
  await floating.getByText('Saisie sur le portail').waitFor();
  await floating.getByRole('button', { name: /^Copier : Quantité/ }).click();
  await floating.getByText('Quantité copié.').waitFor();
  assert.strictEqual(await app.evaluate(({ clipboard }) => clipboard.readText()), '2');
  assert.strictEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isAlwaysOnTop())), true);
  await floating.screenshot({ path: path.join(shots, 'guide.png') });
  const closed = floating.waitForEvent('close');
  await page.keyboard.press('Control+l');
  await closed;
  await page.waitForTimeout(300);
  assert.strictEqual(await app.evaluate(({ clipboard }) => clipboard.readText()), '', 'presse-papiers vidé');
  await page.locator('main input[type="password"]').fill('mot de passe d’essai');
  await click('Reprendre');

  // Nouveaux modèles : onglets propres à chaque métier, audités.
  for (const [type, tab, screen] of [['Enquête privée', 'Enquête', 'enquête'], ['Expertise judiciaire technique', 'Contradictoire', 'contradictoire'], ['Note de conseil', 'Conseil', 'conseil']]) {
    await click('Missions');
    await click('Ouvrir');
    await page.getByLabel('Type de mission').selectOption(type);
    await click('Enregistrer');
    await click(tab);
    await page.getByRole('button', { name: 'Enregistrer' }).first().waitFor();
    await audit(screen);
  }

  // Les sources en ligne s'ouvrent dans le navigateur, jamais dans le logiciel.
  await app.evaluate(({ shell }) => { global.ouverts = []; shell.openExternal = async (url) => { global.ouverts.push(url); }; });
  await click('Missions');
  await click('Ouvrir');
  await click('Pièces');
  const source = page.getByRole('button', { name: 'Ouvrir le site source' }).first();
  if (await source.count()) {
    await source.click();
    await toast('Page ouverte dans votre navigateur.');
    assert.match((await app.evaluate(() => global.ouverts))[0], /^https:/);
  }

  // Version pseudonymisée : rien ne s'exporte avant relecture.
  await click('Missions');
  await click('Ouvrir');
  await click('Rapport');
  await click('Version pseudonymisée');
  await click('Proposer depuis le dossier');
  await click('Voir l’aperçu');
  await page.getByText('passage(s) modifié(s)').waitFor();
  assert.strictEqual(await page.getByRole('button', { name: 'Exporter en PDF' }).isDisabled(), true);
  await audit('pseudonymisation');
  const anonyme = path.join(shots, 'pseudonyme.pdf');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, anonyme);
  await page.getByRole('checkbox').check();
  await click('Exporter en PDF');
  await toast('Version pseudonymisée exportée.');
  assert.strictEqual(fs.readFileSync(anonyme).subarray(0, 4).toString(), '%PDF');

  // Lecture d'une image importée, puis recherche dans son contenu.
  const png = await app.evaluate(async ({ BrowserWindow }) => {
    const sheet = new BrowserWindow({ show: false, width: 900, height: 300 });
    await sheet.loadURL('data:text/html;charset=utf-8,<body style="font:40px sans-serif;padding:40px">Attestation du voisin concernant la boulangerie</body>');
    await new Promise((r) => setTimeout(r, 800));
    const image = (await sheet.webContents.capturePage()).toPNG().toString('base64');
    sheet.destroy();
    return image;
  });
  const scan = path.join(shots, 'attestation.png');
  fs.writeFileSync(scan, Buffer.from(png, 'base64'));
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, scan);
  await click('Missions');
  await click('Ouvrir');
  await page.getByLabel('Type de mission').selectOption('Évaluation criminologique');
  await click('Enregistrer');
  await click('Pièces');
  await click('Importer des fichiers');
  await page.locator('.card', { hasText: 'attestation.png' }).getByText('Texte lu : 1 page').waitFor({ timeout: 60000 });
  await audit('pièces lues');
  await click('Recherche');
  await page.getByLabel('Rechercher dans tous les dossiers').fill('boulangerie');
  await page.locator('form[role="search"] button[type="submit"]').click();
  await page.getByText('(texte reconnu)').waitFor();
  await audit('recherche dans les pièces');
  await page.getByRole('button', { name: 'Ouvrir' }).first().click();
  await page.getByText('vérifiez toute citation').waitFor();
  await page.getByText(/boulangerie/).first().waitFor();
  await audit('texte d’une pièce');

  // Extrait relevé depuis le texte, rattaché à un événement, puis lu dans la matrice.
  await page.evaluate(() => {
    const node = document.querySelector('#page-1 .texte').firstChild;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, 'Attestation du voisin'.length);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  await click('Relever un extrait, page 1');
  assert.strictEqual(await page.locator('textarea[name="texte"]').inputValue(), 'Attestation du voisin');
  await page.locator('input[name="auteur"]').fill('Voisin FICTIF');
  await page.locator('select[name="statut"]').selectOption('Déclaration d’une personne');
  await page.locator('select[name="evenement_id"]').selectOption({ index: 1 });
  await audit('relever un extrait');
  await page.locator('form:has(textarea[name="texte"]) button[type="submit"]').click();
  await toast('Enregistré');
  await click('Retour aux pièces');
  await click('Extraits');
  await page.getByText('« Attestation du voisin »').waitFor();
  await audit('extraits');
  await click('Matrice des faits');
  await page.getByRole('columnheader', { name: 'Voisin FICTIF' }).waitFor();
  await audit('matrice');
  await page.screenshot({ path: path.join(shots, 'matrice.png') });
  // La même matière, fait par fait, et une source masquée.
  await click('Fait par fait');
  await page.locator('section.fait').first().waitFor();
  await audit('matrice fait par fait');
  await page.screenshot({ path: path.join(shots, 'faits.png') });
  await page.getByText(/^Sources affichées/).click();
  const dits = await page.locator('section.fait .extrait').count();
  await page.locator('.grille-sources input').first().uncheck();
  assert.ok(await page.locator('section.fait .extrait').count() < dits);
  await page.locator('.grille-sources input').first().check();
  await click('Tableau');
  await page.getByRole('region', { name: 'Matrice des faits' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'texte.png') });

  // Le clavier seul permet de créer un élément, et le focus n'est pas perdu.
  await click('Missions');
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
