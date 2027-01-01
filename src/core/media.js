'use strict';

// Sert un enregistrement au lecteur intégré, morceau par morceau et en mémoire : rien n'est
// écrit en clair sur le disque.
const vault = require('./vault');

const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska' };
const MAX = 4 * 1024 * 1024;

const typeOf = (name) => TYPES[String(name || '').split('.').pop().toLowerCase()] || null;

// `range` : l'en-tête HTTP « bytes=début-fin ». Renvoie { status, headers, body }.
function serve(db, pieceId, range) {
  const row = db.prepare('SELECT fichier_nom, coffre, coffre_cle, coalesce(taille, length(fichier)) AS size FROM piece WHERE id = ?').get(pieceId);
  const type = row && typeOf(row.fichier_nom);
  if (!type || !row.size) return { status: 404, headers: {}, body: null };
  const asked = String(range || '').match(/^bytes=(\d*)-(\d*)$/);
  let begin = 0;
  let end = row.size - 1;
  if (asked && asked[1]) {
    begin = Number(asked[1]);
    if (asked[2]) end = Math.min(end, Number(asked[2]));
  } else if (asked && asked[2]) begin = Math.max(0, row.size - Number(asked[2]));
  if (begin > end) return { status: 416, headers: { 'Content-Range': `bytes */${row.size}` }, body: null };
  end = Math.min(end, begin + MAX - 1);
  const body = row.coffre
    ? vault.source(vault.locate(db.name, row.coffre), row.coffre_cle, row.size).read(begin, end + 1)
    : db.prepare('SELECT substr(fichier, ?, ?) AS c FROM piece WHERE id = ?').get(begin + 1, end - begin + 1, pieceId).c;
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(body.length), 'Cache-Control': 'no-store' };
  if (!asked && body.length === row.size) return { status: 200, headers, body };
  return { status: 206, headers: { ...headers, 'Content-Range': `bytes ${begin}-${begin + body.length - 1}/${row.size}` }, body };
}

module.exports = { typeOf, serve };
