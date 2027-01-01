'use strict';

// Temps compté automatiquement pendant le travail dans un dossier. Une ligne par dossier, jour
// et activité, marquée « automatique » et modifiable : elle entre dans les honoraires.

const enabled = (db) => db.prepare('SELECT suivi_auto FROM reglage WHERE id = 1').get().suivi_auto !== 0;
const setEnabled = (db, value) => { db.prepare('UPDATE reglage SET suivi_auto = ? WHERE id = 1').run(value ? 1 : 0); };

// Délai sans action au-delà duquel on ne compte plus (le logiciel se verrouille à 15 minutes).
const DELAIS = [5, 10, 15];
const delay = (db) => db.prepare('SELECT suivi_delai FROM reglage WHERE id = 1').get().suivi_delai || DELAIS[0];
const setDelay = (db, minutes) => { if (DELAIS.includes(minutes)) db.prepare('UPDATE reglage SET suivi_delai = ? WHERE id = 1').run(minutes); };

function add(db, missionId, activite, minutes, today = new Date().toLocaleDateString('sv-SE')) {
  const n = Math.trunc(Number(minutes));
  const label = String(activite || '').trim().slice(0, 80);
  if (!label || !(n >= 1 && n <= 60) || !enabled(db)) return false;
  // Le chronomètre lancé à la main prime : un même moment n'est pas compté deux fois.
  if (db.prepare('SELECT 1 FROM chrono').get()) return false;
  // Rien sur un dossier clos ou archivé.
  if (!db.prepare("SELECT 1 FROM mission WHERE id = ? AND cloture_le IS NULL AND statut <> 'Archivée'").get(missionId)) return false;
  const row = db.prepare('SELECT id FROM temps WHERE mission_id = ? AND date = ? AND activite = ? AND auto = 1 AND facture = 0').get(missionId, today, label);
  if (row) db.prepare('UPDATE temps SET minutes = minutes + ? WHERE id = ?').run(n, row.id);
  else db.prepare('INSERT INTO temps (mission_id, date, activite, minutes, auto) VALUES (?, ?, ?, ?, 1)').run(missionId, today, label, n);
  return true;
}

module.exports = { enabled, setEnabled, delay, setDelay, add };
