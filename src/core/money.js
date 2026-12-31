'use strict';

// Montants en centimes pour éviter les erreurs d'arrondi, et écriture en toutes lettres.
const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

function below100(n) {
  if (n < 20) return UNITS[n];
  const t = Math.floor(n / 10);
  let u = n % 10;
  if (t === 7 || t === 9) u += 10; // soixante-dix, quatre-vingt-dix
  if (u === 0) return t === 8 ? 'quatre-vingts' : TENS[t];
  if ((u === 1 || u === 11) && t < 8) return `${TENS[t]} et ${UNITS[u]}`;
  return `${TENS[t]}-${UNITS[u]}`;
}

function below1000(n) {
  const c = Math.floor(n / 100);
  const rest = n % 100;
  if (!c) return below100(rest);
  const head = c === 1 ? 'cent' : `${UNITS[c]} cent${rest ? '' : 's'}`;
  return rest ? `${head} ${below100(rest)}` : head;
}

function words(n) {
  if (!Number.isInteger(n) || n < 0 || n >= 1e9) throw new Error('Montant hors limites.');
  const millions = Math.floor(n / 1e6);
  const thousands = Math.floor(n / 1000) % 1000;
  const rest = n % 1000;
  const parts = [];
  if (millions) parts.push(`${below1000(millions)} million${millions > 1 ? 's' : ''}`);
  // « mille » est invariable, et « cent » ou « vingt » ne prennent pas de s devant lui.
  if (thousands) parts.push(thousands === 1 ? 'mille' : `${below1000(thousands).replace(/(cent|vingt)s$/, '$1')} mille`);
  if (rest || !parts.length) parts.push(below1000(rest));
  return parts.join(' ');
}

const cents = (value) => Math.round((Number(value) + Number.EPSILON) * 100);

function amountInWords(total) {
  const euros = Math.floor(total / 100);
  const c = total % 100;
  const unit = euros >= 1e6 && euros % 1e6 === 0 ? 'd’euros' : euros > 1 ? 'euros' : 'euro';
  return `${words(euros)} ${unit}${c ? ` et ${words(c)} centime${c > 1 ? 's' : ''}` : ''}`;
}

const format = (total) => `${(total / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

module.exports = { words, amountInWords, cents, format };
