'use strict';

// Clé de secours. Le mot de passe est chiffré pour une clé publique et rangé à côté de la base ;
// seule la clé de secours, montrée une fois et jamais enregistrée, permet de le retrouver.
// La clé publique suffit à refaire ce fichier quand le mot de passe change.
const crypto = require('crypto');
const fs = require('fs');

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const BLOCK = 256;

const sidecar = (dbFile) => `${dbFile}.secours`;

const derive = (secret) => Buffer.from(crypto.hkdfSync('sha256', secret, 'criminologie-secours', 'v1', 32));
const privateKey = (secret) => crypto.createPrivateKey({ key: Buffer.concat([PKCS8, derive(secret)]), format: 'der', type: 'pkcs8' });
const publicKey = (hex) => crypto.createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(hex, 'hex')]), format: 'der', type: 'spki' });
const rawPublic = (key) => key.export({ format: 'der', type: 'spki' }).subarray(SPKI.length).toString('hex');
const shared = (priv, pub) => Buffer.from(crypto.hkdfSync('sha256', crypto.diffieHellman({ privateKey: priv, publicKey: pub }), 'criminologie-secours', 'chiffrement', 32));

// 160 bits en 32 caractères, sans I, L, O ni U pour éviter les confusions à la recopie.
function encode(bytes) {
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let text = '';
  for (let i = 0; i < 32; i++) text = ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)] + text;
  return text.match(/.{4}/g).join('-');
}

function decode(text) {
  const clean = String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== 32 || [...clean].some((c) => !ALPHABET.includes(c))) throw new Error('La clé de secours compte 32 caractères, par groupes de quatre.');
  let bits = 0n;
  for (const c of clean) bits = (bits << 5n) | BigInt(ALPHABET.indexOf(c));
  return Buffer.from(bits.toString(16).padStart(40, '0'), 'hex');
}

function generate() {
  const secret = crypto.randomBytes(20);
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
  const priv = privateKey(decode(key));
  if (!fs.existsSync(file)) throw new Error('Aucune clé de secours n’a été créée pour cette base.');
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', shared(priv, publicKey(s.eph)), Buffer.from(s.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(s.tag, 'hex'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(s.data, 'hex')), decipher.final()]).toString('utf8').trim());
  } catch {
    throw new Error('Cette clé de secours n’ouvre pas cette base.');
  }
}

// Écrit à côté puis renomme : le fichier n'est jamais à moitié écrit.
function write(file, content) {
  fs.writeFileSync(`${file}.partiel`, content);
  fs.renameSync(`${file}.partiel`, file);
}

module.exports = { sidecar, generate, seal, unseal, write };
