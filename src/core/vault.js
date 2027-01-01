'use strict';

// Fichiers trop gros pour la base : chiffrés par blocs dans un dossier à côté d'elle.
// Chaque fichier a sa clé, gardée dans la base : sans le mot de passe, il est illisible.
// Un fichier écrit ici n'est jamais modifié, ce qui permet de ne le sauvegarder qu'une fois.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CHUNK = 4 * 1024 * 1024;
const TAG = 16;
// Modifiables par les essais.
const LIMITS = { inline: 200 * 1024 * 1024, max: 10 * 1024 * 1024 * 1024, read: 1024 * 1024 * 1024,
  // Au-delà, un PDF dépasse ce qu'Electron peut adresser : il est lu par un Node séparé.
  electron: 1536 * 1024 * 1024 };
// Fichiers écrits mais pas encore inscrits dans la base.
const pending = new Set();

const dirOf = (dbPath) => `${dbPath}.fichiers`;
const count = (size) => Math.max(1, Math.ceil(size / CHUNK));
const nonce = (i) => { const n = Buffer.alloc(12); n.writeBigUInt64BE(BigInt(i), 4); return n; };
// La position et la fin sont authentifiées : un fichier tronqué ou réordonné est refusé.
const context = (i, total) => Buffer.from(`${i}/${total}`);

// Dossier de la base, dossier partagé des sauvegardes automatiques, ou base mise de côté à la restauration.
function locate(dbPath, id) {
  const base = dbPath.replace(/\.avant-restauration-\d+$/, '');
  const found = [path.join(dirOf(dbPath), id), path.join(path.dirname(dbPath), 'fichiers', id), path.join(dirOf(base), id)].find((f) => fs.existsSync(f));
  if (!found) throw new Error('Un grand fichier du dossier est introuvable.');
  return found;
}

// Lit exactement `length` octets, sauf fin du fichier.
async function fill(handle, buffer, length) {
  let done = 0;
  while (done < length) {
    const { bytesRead } = await handle.read(buffer, done, length - done, null);
    if (!bytesRead) break;
    done += bytesRead;
  }
  return done;
}

async function put(dbPath, source, progress = () => {}) {
  const size = fs.statSync(source).size;
  if (size > LIMITS.max) throw new Error('Fichier trop volumineux (10 Go au maximum).');
  const dir = dirOf(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const free = fs.statfsSync(dir);
  if (free.bavail * free.bsize < size * 1.02) throw new Error('Pas assez de place sur le disque pour ce fichier.');
  const id = crypto.randomBytes(16).toString('hex');
  const key = crypto.randomBytes(32);
  const target = path.join(dir, id);
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.alloc(CHUNK);
  const total = count(size);
  pending.add(id);
  let input;
  let output;
  try {
    input = await fs.promises.open(source, 'r');
    output = await fs.promises.open(`${target}.partiel`, 'wx');
    for (let i = 0; i < total; i++) {
      const length = Math.min(CHUNK, size - i * CHUNK);
      if (await fill(input, buffer, length) !== length) throw new Error('Le fichier a changé pendant sa lecture.');
      const clear = buffer.subarray(0, length);
      hash.update(clear);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce(i));
      cipher.setAAD(context(i, total));
      await output.write(Buffer.concat([cipher.update(clear), cipher.final(), cipher.getAuthTag()]));
      progress(Math.round(((i + 1) / total) * 100));
    }
    await output.sync();
    await output.close();
    output = null;
    fs.renameSync(`${target}.partiel`, target);
  } catch (err) {
    await output?.close();
    output = null;
    fs.rmSync(`${target}.partiel`, { force: true });
    pending.delete(id);
    throw err;
  } finally {
    await input?.close();
  }
  return { id, key: key.toString('hex'), size, hash: hash.digest('hex') };
}

// Appelle `fn` avec chaque bloc déchiffré.
function each(file, keyHex, size, fn) {
  const key = Buffer.from(keyHex, 'hex');
  const total = count(size);
  const descriptor = fs.openSync(file, 'r');
  const buffer = Buffer.alloc(CHUNK + TAG);
  try {
    if (fs.fstatSync(descriptor).size !== size + total * TAG) throw new Error('Fichier chiffré altéré.');
    for (let i = 0; i < total; i++) {
      const length = Math.min(CHUNK, size - i * CHUNK) + TAG;
      let done = 0;
      while (done < length) {
        const read = fs.readSync(descriptor, buffer, done, length - done, i * (CHUNK + TAG) + done);
        if (!read) throw new Error('Fichier chiffré altéré.');
        done += read;
      }
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce(i));
      decipher.setAAD(context(i, total));
      decipher.setAuthTag(buffer.subarray(length - TAG, length));
      const clear = decipher.update(buffer.subarray(0, length - TAG));
      decipher.final();
      fn(clear, i, total);
    }
  } finally {
    fs.closeSync(descriptor);
  }
}

// Accès au contenu sans tout déchiffrer : seuls les blocs demandés le sont.
function source(file, keyHex, size) {
  const key = Buffer.from(keyHex, 'hex');
  const total = count(size);
  // Le dernier bloc est gardé : le moteur PDF en demande plusieurs morceaux de suite.
  let last = { i: -1 };
  const chunk = (i) => {
    if (last.i === i) return last.clear;
    const length = Math.min(CHUNK, size - i * CHUNK) + TAG;
    const buffer = Buffer.alloc(length);
    const descriptor = fs.openSync(file, 'r');
    try {
      let done = 0;
      while (done < length) {
        const n = fs.readSync(descriptor, buffer, done, length - done, i * (CHUNK + TAG) + done);
        if (!n) throw new Error('Fichier chiffré altéré.');
        done += n;
      }
    } finally {
      fs.closeSync(descriptor);
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce(i));
    decipher.setAAD(context(i, total));
    decipher.setAuthTag(buffer.subarray(length - TAG));
    const clear = decipher.update(buffer.subarray(0, length - TAG));
    decipher.final();
    last = { i, clear };
    return clear;
  };
  const read = (begin, end) => {
    const stop = Math.min(end, size);
    const out = Buffer.allocUnsafeSlow(stop - begin);
    for (let at = begin; at < stop;) {
      const i = Math.floor(at / CHUNK);
      const part = chunk(i).subarray(at - i * CHUNK, Math.min(CHUNK, stop - i * CHUNK));
      part.copy(out, at - begin);
      at += part.length;
    }
    return out;
  };
  function* chunks() {
    for (let i = 0; i < total; i++) yield chunk(i);
  }
  return { size, head: chunk(0).subarray(0, 16), read, chunks };
}

function hashOf(file, key, size) {
  const hash = crypto.createHash('sha256');
  each(file, key, size, (chunk) => hash.update(chunk));
  return hash.digest('hex');
}

function read(file, key, size) {
  const parts = [];
  each(file, key, size, (chunk) => parts.push(chunk));
  return Buffer.concat(parts, size);
}

// Écrit le fichier en clair à l'emplacement voulu et renvoie son empreinte. Rien ne reste en cas d'échec.
function extract(file, key, size, destination) {
  const hash = crypto.createHash('sha256');
  const output = fs.openSync(`${destination}.partiel`, 'w');
  try {
    each(file, key, size, (chunk) => { hash.update(chunk); fs.writeFileSync(output, chunk); });
    fs.closeSync(output);
  } catch (err) {
    fs.closeSync(output);
    fs.rmSync(`${destination}.partiel`, { force: true });
    throw err;
  }
  fs.renameSync(`${destination}.partiel`, destination);
  return hash.digest('hex');
}

// Grands fichiers désignés par une base (absents des bases d'avant cette version).
const referenced = (db) => (db.pragma('table_info(piece)').some((c) => c.name === 'coffre')
  ? db.prepare(`SELECT coffre FROM piece WHERE coffre IS NOT NULL${db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'piece_version'").get() ? ' UNION SELECT coffre FROM piece_version WHERE coffre IS NOT NULL' : ''}`).all().map((r) => r.coffre)
  : []);

// Copie vers `dir` les fichiers qui n'y sont pas encore.
function copy(dbPath, ids, dir) {
  if (!ids.length) return;
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ids) {
    const source = locate(dbPath, id);
    const target = path.join(dir, id);
    if (fs.existsSync(target) && fs.statSync(target).size === fs.statSync(source).size) continue;
    fs.copyFileSync(source, `${target}.partiel`);
    if (fs.statSync(`${target}.partiel`).size !== fs.statSync(source).size) throw new Error('La copie d’un grand fichier est incomplète.');
    fs.renameSync(`${target}.partiel`, target);
  }
}

// Efface les fichiers qu'aucune pièce ne désigne plus, sauf si une base mise de côté peut encore les utiliser.
function sweep(db) {
  const dir = dirOf(db.name);
  if (!fs.existsSync(dir)) return;
  if (fs.readdirSync(path.dirname(db.name)).some((n) => n.startsWith(`${path.basename(db.name)}.avant-restauration-`))) return;
  const used = new Set(referenced(db));
  for (const id of fs.readdirSync(dir)) {
    if (/^[0-9a-f]{32}$/.test(id) && !used.has(id) && !pending.has(id)) fs.rmSync(path.join(dir, id), { force: true });
  }
}

module.exports = { LIMITS, pending, dirOf, locate, put, read, source, extract, hashOf, referenced, copy, sweep };
