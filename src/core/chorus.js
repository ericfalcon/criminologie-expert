'use strict';

// Saisie guidée sur le portail Chorus Pro. L'ordre des champs est celui du formulaire web,
// d'après le guide de l'AIFE « Comment saisir mon mémoire de frais de justice » (v2025.11).
const repo = require('./repo');
const ref = require('./chorus-ref.json');
const { totals } = require('./memoire');
const { frDate } = require('./report');

const amount = (cents) => (cents / 100).toFixed(2).replace('.', ',');
const label = (list, code) => list.find((x) => x[0] === code)?.[1] || '';
const HONORAIRES = /^Honoraires/;

// Prestations prévues pour ce texte, cette catégorie et cette autorité. Toutes tant que l'un manque ;
// aucune si la combinaison ne figure pas au référentiel.
function prestations(texte, categorie, autorite) {
  const codes = new Set(ref.combinaisons.filter((c) => c[0] === texte && c[1] === categorie && c[2] === autorite).map((c) => c[3]));
  if (!texte || !categorie || !autorite) return ref.prestations;
  return ref.prestations.filter((p) => codes.has(p[0]));
}

const lists = () => ({
  textes: ref.textes,
  categories: ref.categories,
  autorites: ref.autorites,
  juridictions: ref.juridictions.map(([code, name, city]) => [code, city && !name.includes(city) ? `${name} (${city})` : name]),
});

function guide(db, missionId) {
  const m = repo.get(db, 'mission', missionId);
  if (!m) throw new Error('Mission introuvable.');
  const expert = repo.get(db, 'cabinet', 1);
  const lines = repo.list(db, 'frais', missionId);
  const fees = lines.filter((l) => HONORAIRES.test(l.categorie));
  const others = totals(lines.filter((l) => !HONORAIRES.test(l.categorie))).ht;
  const warnings = [];
  // « portail » : valeur proposée par le portail lui-même, rien à coller.
  const field = (name, value, portail) => ({ label: name, value: value == null ? '' : String(value), portail });
  const juridiction = ref.juridictions.find((j) => j[0] === m.chorus_juridiction)?.[1] || '';
  const vat = Number(expert.tva_taux) || 0;

  const sections = [{
    titre: 'En-tête du mémoire',
    champs: [
      field('Juridiction', juridiction),
      field('Structure', expert.nom, 'à choisir dans la liste'),
      field('Service', m.code_service, 'à choisir dans la liste'),
      field('Catégorie de prestataire', label(ref.categories, expert.categorie_chorus)),
      field('Références bancaires', expert.iban, 'à choisir dans la liste'),
      field('Devise du mémoire', 'EUR - Euro européen', 'déjà remplie'),
      field('Type de TVA', vat ? expert.tva_type : 'Exonéré', 'case à cocher'),
      field('Texte de référence', label(ref.textes, m.texte_ref)),
      field('Numéro de facture', String(m.reference || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16)),
    ],
  }];

  if (!fees.length) warnings.push('Aucune ligne d’honoraires : ajoutez-en une dans le mémoire.');
  fees.forEach((l, i) => {
    const type = label(ref.prestations, l.prestation);
    if (l.prestation && !prestations(m.texte_ref, expert.categorie_chorus, m.autorite).some((p) => p[0] === l.prestation)) {
      warnings.push(`« ${l.libelle} » : ce type de prestation n’est pas prévu pour ce texte, cette catégorie et cette autorité.`);
    }
    sections.push({
      titre: `Ligne de prestation ${i + 1} : ${l.libelle}`,
      champs: [
        field('N° d’affaire', m.numero),
        field('Date de la réquisition', frDate(m.acte_date)),
        field('Autorité requérante', label(ref.autorites, m.autorite)),
        field('Type de la prestation', type),
        field('Quantité', String(l.quantite).replace('.', ',')),
        field('Tarif de la prestation HT', String(l.prix_unitaire).replace('.', ',')),
        field('Taux TVA', String(vat).replace('.', ',')),
        field('Date de la prestation', frDate(m.date_prestation)),
        ...(i === 0 && others ? [field('Frais divers', amount(others))] : []),
      ],
    });
  });

  if (m.acte_date && m.date_prestation && m.date_prestation < m.acte_date) warnings.push('La date de la prestation précède celle de la réquisition.');
  for (const s of sections) {
    for (const c of s.champs) if (!c.value) warnings.push(`À compléter : ${c.label}.`);
  }

  const pieces = ['L’acte à l’origine de la prestation (réquisition ou ordonnance)', 'L’attestation de service fait'];
  if (others) pieces.push('Le bordereau officiel des frais divers, avec les titres de transport, la carte grise et l’itinéraire, ou les factures');
  return { reference: m.reference, warnings: [...new Set(warnings)], sections, pieces };
}

module.exports = { guide, lists, prestations, source: ref.source };
