'use strict';

// Mémoire de frais de justice : PDF récapitulatif à saisir sur Chorus Pro.
// Aucun tarif n'est inscrit ici : les montants sont ceux que saisit le praticien.
const repo = require('./repo');
const { amountInWords, cents, format } = require('./money');
const { frDate, toPrint } = require('./report');

const CERTIFICATION = 'Certifié sincère et véritable, et n’avoir reçu aucune avance sur les frais ci-dessus détaillés.';

function totals(lines, vatRate = 0) {
  const rows = lines.map((l) => ({ ...l, total: cents(l.quantite * l.prix_unitaire) }));
  const ht = rows.reduce((sum, r) => sum + r.total, 0);
  const vat = Math.round(ht * (Number(vatRate) || 0) / 100);
  return { rows, ht, vat, ttc: ht + vat };
}

function load(db, missionId) {
  const m = repo.get(db, 'mission', missionId);
  if (!m) throw new Error('Mission introuvable.');
  return { m, expert: repo.get(db, 'cabinet', 1), lines: repo.list(db, 'frais', missionId) };
}

// Ce qui manque avant de pouvoir déposer le mémoire.
function missing(db, missionId) {
  const { m, expert, lines } = load(db, missionId);
  return [
    ['Au moins une ligne de frais', lines.length],
    ['Nom de l’expert (Paramètres, Modèles de rapport)', expert.nom],
    ['SIRET (Paramètres, Modèles de rapport)', expert.siret],
    ['Adresse (Paramètres, Modèles de rapport)', expert.adresse],
    ['IBAN (Paramètres, Modèles de rapport)', expert.iban],
    ['Mention de TVA ou taux', expert.tva_mention || expert.tva_taux],
    ['Juridiction', m.juridiction],
    ['Numéro de parquet ou d’instruction', m.numero],
    ['Magistrat signataire', m.magistrat],
    ['Nature de l’acte', m.acte_nature],
    ['Date de l’acte', m.acte_date],
    ['Code service Chorus Pro', m.code_service],
  ].filter(([, value]) => !value).map(([label]) => label);
}

function content(db, missionId) {
  const { m, expert, lines } = load(db, missionId);
  if (!lines.length) throw new Error('Ajoutez au moins une ligne de frais.');
  const { rows, ht, vat, ttc } = totals(lines, expert.tva_taux);
  const field = (label, value) => ({ kind: 'field', label, text: value || 'à compléter' });
  const heading = (text) => ({ kind: 'heading', level: 1, text });

  const blocks = [
    { kind: 'title', text: 'Mémoire de frais de justice' },
    heading('Prestataire'),
    field('Nom ou raison sociale', expert.nom),
    field('SIRET', expert.siret),
    field('Adresse', expert.adresse),
    field('IBAN', expert.iban),
    field('BIC', expert.bic),
    field('TVA', expert.tva_mention || (expert.tva_taux ? `Taux de ${expert.tva_taux} %` : '')),
    heading('Autorité requérante'),
    field('Juridiction', m.juridiction),
    field('Code service Chorus Pro', m.code_service),
    heading('Acte générateur'),
    field('Nature', m.acte_nature),
    field('Date de l’acte', frDate(m.acte_date)),
    field('Magistrat signataire', m.magistrat),
    field('Numéro de parquet ou d’instruction', m.numero),
    field('Référence du dossier', m.reference),
    heading('Détail des prestations'),
    {
      kind: 'table',
      head: ['Nature', 'Désignation', 'Quantité', 'Prix unitaire', 'Montant'],
      rows: rows.map((r) => [r.categorie, r.libelle, r.quantite.toLocaleString('fr-FR'), `${r.prix_unitaire.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} €`, format(r.total)]),
    },
    ...(vat ? [field('Total hors taxes', format(ht)), field(`TVA (${expert.tva_taux} %)`, format(vat))] : []),
    field('Total à payer', format(ttc)),
    { kind: 'text', text: `Arrêté le présent mémoire à la somme de ${format(ttc)} (${amountInWords(ttc)}).` },
    { kind: 'text', text: CERTIFICATION },
    { kind: 'signature' },
    { kind: 'box', text: 'Cadre réservé au magistrat taxateur' },
  ];
  return { title: `Mémoire de frais – ${m.reference}`, header: `${expert.nom || ''} – ${m.reference}`, footer: 'Mémoire de frais', blocks };
}

const printable = (db, missionId) => toPrint(content(db, missionId), '');

module.exports = { totals, missing, content, printable };
