'use strict';

// Clé de secours. Le mot de passe est chiffré pour une clé publique et rangé à côté de la base ;
// seule la clé de secours, montrée une fois et jamais enregistrée, permet de le retrouver.
// La clé publique suffit à refaire ce fichier quand le mot de passe change.
const crypto = require('crypto');
const fs = require('fs');

// Les clés sont recopiées à la main : ni 0 ni O, ni 2 (pris pour un Z), ni 5 ni S, ni I, L ou U.
const ALPHABET = '1346789ABCDEFGHJKMNPQRTVWXYZ';
// Les clés déjà notées, d'avant ce choix, ouvrent toujours leur base.
const ANCIEN = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const BLOCK = 256;

const sidecar = (dbFile) => `${dbFile}.secours`;

const derive = (secret) => Buffer.from(crypto.hkdfSync('sha256', secret, 'criminologie-secours', 'v1', 32));
const privateKey = (secret) => crypto.createPrivateKey({ key: Buffer.concat([PKCS8, derive(secret)]), format: 'der', type: 'pkcs8' });
const publicKey = (hex) => crypto.createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(hex, 'hex')]), format: 'der', type: 'spki' });
const rawPublic = (key) => key.export({ format: 'der', type: 'spki' }).subarray(SPKI.length).toString('hex');
const shared = (priv, pub) => Buffer.from(crypto.hkdfSync('sha256', crypto.diffieHellman({ privateKey: priv, publicKey: pub }), 'criminologie-secours', 'chiffrement', 32));

// 152 bits en 32 caractères.
function encode(bytes) {
  const base = BigInt(ALPHABET.length);
  let value = BigInt(`0x${bytes.toString('hex')}`);
  let text = '';
  for (let i = 0; i < 32; i++) {
    text = ALPHABET[Number(value % base)] + text;
    value /= base;
  }
  return text.match(/.{4}/g).join('-');
}

function read(clean, alphabet, size) {
  if ([...clean].some((c) => !alphabet.includes(c))) return null;
  const value = [...clean].reduce((v, c) => v * BigInt(alphabet.length) + BigInt(alphabet.indexOf(c)), 0n);
  return value < 1n << BigInt(size * 8) ? Buffer.from(value.toString(16).padStart(size * 2, '0'), 'hex') : null;
}

// Les secrets qu'une saisie peut désigner : la clé actuelle, ou une clé de l'ancien format.
function decode(text) {
  const clean = String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1');
  if (clean.length !== 32) throw new Error('La clé de secours compte 32 caractères, par groupes de quatre.');
  return [read(clean, ALPHABET, 19), read(clean.replace(/O/g, '0'), ANCIEN, 20)].filter(Boolean);
}

function generate() {
  const secret = crypto.randomBytes(19);
  return { key: encode(secret), publicKey: rawPublic(crypto.createPublicKey(privateKey(secret))) };
}

function seal(publicHex, password) {
  const eph = crypto.generateKeyPairSync('x25519');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', shared(eph.privateKey, publicKey(publicHex)), iv);
  // Longueur fixe : le fichier ne dit rien de la longueur du mot de passe.
  const clear = Buffer.from(JSON.stringify(password), 'utf8');
  const padded = Buffer.alloc(Math.ceil((clear.length + 1) / BLOCK) * BLOCK, ' ');
  clear.copy(padded);
  const data = Buffer.concat([cipher.update(padded), cipher.final()]);
  return JSON.stringify({ v: 1, eph: rawPublic(eph.publicKey), iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex') });
}

function unseal(file, key) {
  const secrets = decode(key);
  if (!fs.existsSync(file)) throw new Error('Aucune clé de secours n’a été créée pour cette base.');
  for (const secret of secrets) {
    try {
      const s = JSON.parse(fs.readFileSync(file, 'utf8'));
      const decipher = crypto.createDecipheriv('aes-256-gcm', shared(privateKey(secret), publicKey(s.eph)), Buffer.from(s.iv, 'hex'));
      decipher.setAuthTag(Buffer.from(s.tag, 'hex'));
      return JSON.parse(Buffer.concat([decipher.update(Buffer.from(s.data, 'hex')), decipher.final()]).toString('utf8').trim());
    } catch { /* ce format ne convient pas : on essaie l'autre */ }
  }
  throw new Error('Cette clé de secours n’ouvre pas cette base.');
}

// Écrit à côté puis renomme : le fichier n'est jamais à moitié écrit.
function write(file, content) {
  fs.writeFileSync(`${file}.partiel`, content);
  fs.renameSync(`${file}.partiel`, file);
}

module.exports = { sidecar, generate, encode, decode, seal, unseal, write };
