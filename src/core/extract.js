'use strict';

// Texte d'une pièce, page par page, sur le poste : couche texte du fichier, sinon reconnaissance (OCR).
// Rien n'est écrit sur le disque et rien n'est téléchargé : la langue française est livrée avec le logiciel.
const path = require('path');

// Aucune limite de pages ; les essais peuvent en fixer une.
const MAX_PAGES = Infinity;
const MAX_PIXELS = 4000;
// Taille maximale du texte d'un document Word une fois décompressé.
const MAX_XML = 50 * 1024 * 1024;
const dirOf = (name) => path.dirname(require.resolve(`${name}/package.json`));

async function recognizer() {
  const { createWorker } = require('tesseract.js');
  return createWorker('fra', 1, {
    langPath: path.join(dirOf('@tesseract.js-data/fra'), '4.0.0_best_int'),
    gzip: true,
    cacheMethod: 'none',
    errorHandler: () => {},
  });
}

const tidy = (text) => String(text || '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function kind(data, name) {
  if (data.subarray(0, 5).toString() === '%PDF-') return 'pdf';
  if (data.length > 4 && (data.readUInt32BE(0) === 0x89504e47 || data.readUInt16BE(0) === 0xffd8)) return 'image';
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'image';
  if (/\.docx$/i.test(name)) return 'docx';
  if (/\.(txt|csv|md)$/i.test(name)) return 'texte';
  return null;
}

// Une coupure étroite ou un format inconnu de Tesseract : décodage et agrandissement avant lecture.
async function prepare(data) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const image = await loadImage(data);
  const webp = data.subarray(0, 4).toString() === 'RIFF';
  if (!webp && image.width >= 1200) return data;
  const scale = Math.max(1, Math.min(3, 1800 / image.width, MAX_PIXELS / Math.max(image.width, image.height)));
  const canvas = createCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toBuffer('image/png');
}

async function pdf(data, from, emit, ocr, force, maxPages) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = require('@napi-rs/canvas');
  // pdfjs exige des chemins terminés par « / », y compris sous Windows.
  const root = `${dirOf('pdfjs-dist').split(path.sep).join('/')}/`;
  const task = pdfjs.getDocument({
    data: new Uint8Array(data), verbosity: 0, isEvalSupported: false, disableFontFace: true,
    standardFontDataUrl: `${root}standard_fonts/`, cMapUrl: `${root}cmaps/`, wasmUrl: `${root}wasm/`,
  });
  const doc = await task.promise;
  try {
    // `total` reste le nombre réel : une lecture plafonnée doit se voir.
    const total = doc.numPages;
    for (let n = from; n <= Math.min(total, maxPages); n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = tidy(content.items.map((i) => (i.str || '') + (i.hasEOL ? '\n' : ' ')).join(''));
      let recognized = false;
      // Une page presque vide est sans doute une image : un simple tampon ne suffit pas à l'exclure.
      if (force || text.length < 200) {
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(200 / 72, MAX_PIXELS / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas, viewport }).promise;
        const read = tidy(await ocr(canvas.toBuffer('image/png')));
        // Relecture demandée : le texte reconnu remplace celui du fichier, sauf s'il ne trouve rien.
        if (force ? read : read.length > text.length) {
          text = read;
          recognized = true;
        }
      }
      page.cleanup();
      emit({ page: n, total, texte: text, ocr: recognized });
    }
  } finally {
    await task.destroy();
  }
}

// Lu par morceaux et arrêté au plafond : un fichier très compressé ne sature pas la mémoire.
function inflate(entry, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const stream = entry.nodeStream('nodebuffer');
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (size > max) {
        stream.pause();
        reject(new Error('Document Word trop volumineux pour être lu.'));
      } else chunks.push(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.resume();
  });
}

async function docx(data, maxXml) {
  const zip = await require('jszip').loadAsync(data);
  const entry = zip.file('word/document.xml');
  if (!entry) throw new Error('Document Word illisible.');
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return (await inflate(entry, maxXml))
    .replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (all, name) => entities[name]);
}

// `emit` reçoit chaque page ; `from` permet de reprendre une lecture interrompue ;
// `force` ignore le texte déjà présent dans un PDF.
// Renvoie false si le format n'est pas pris en charge.
async function extract(data, name, emit, from = 1, force = false, { maxPages = MAX_PAGES, maxXml = MAX_XML } = {}) {
  const type = kind(data, name);
  if (!type) return false;
  let worker = null;
  const ocr = async (image) => {
    worker ||= await recognizer();
    return (await worker.recognize(image)).data.text;
  };
  try {
    if (type === 'pdf') await pdf(data, from, emit, ocr, force, maxPages);
    else {
      const text = type === 'image' ? await ocr(await prepare(data)) : type === 'docx' ? await docx(data, maxXml) : data.toString('utf8');
      emit({ page: 1, total: 1, texte: tidy(text), ocr: type === 'image' });
    }
  } finally {
    await worker?.terminate();
  }
  return true;
}

module.exports = { extract };
