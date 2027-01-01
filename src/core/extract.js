'use strict';

// Texte d'une pièce, page par page, sur le poste : couche texte du fichier, sinon reconnaissance (OCR).
// Rien n'est écrit sur le disque et rien n'est téléchargé : la langue française est livrée avec le logiciel.
const path = require('path');

// Aucune limite de pages ; les essais peuvent en fixer une.
const MAX_PAGES = Infinity;
// Un long fichier texte est découpé en pages de cette taille, coupées à une fin de ligne.
const TEXT_PAGE = 20000;
// Au-delà de ce volume chargé, le PDF est rouvert pour rendre la mémoire.
const RELOAD = 1024 * 1024 * 1024;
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

async function pdf(input, from, emit, ocr, force, { maxPages, reload }) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = require('@napi-rs/canvas');
  // pdfjs exige des chemins terminés par « / », y compris sous Windows.
  const root = `${dirOf('pdfjs-dist').split(path.sep).join('/')}/`;
  const options = {
    verbosity: 0, isEvalSupported: false, disableFontFace: true,
    standardFontDataUrl: `${root}standard_fonts/`, cMapUrl: `${root}cmaps/`, wasmUrl: `${root}wasm/`,
  };
  let loaded = 0;
  let failure = null;
  // Un grand fichier n'est pas chargé en entier : le moteur demande les morceaux dont il a besoin.
  const open = () => {
    if (Buffer.isBuffer(input)) return pdfjs.getDocument({ ...options, data: new Uint8Array(input) });
    class Ranges extends pdfjs.PDFDataRangeTransport {
      requestDataRange(begin, end) {
        try {
          const chunk = input.read(begin, end);
          loaded += chunk.length;
          queueMicrotask(() => this.onDataRange(begin, chunk));
        } catch (err) {
          failure = err;
          task.destroy();
        }
      }
    }
    return pdfjs.getDocument({ ...options, range: new Ranges(input.size, null), length: input.size, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1024 * 1024 });
  };
  let task = open();
  try {
    let doc = await task.promise;
    // `total` reste le nombre réel : une lecture plafonnée doit se voir.
    const total = doc.numPages;
    for (let n = from; n <= Math.min(total, maxPages); n++) {
      if (loaded > reload) {
        await task.destroy();
        loaded = 0;
        task = open();
        doc = await task.promise;
      }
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
      await emit({ page: n, total, texte: text, ocr: recognized });
    }
  } catch (err) {
    throw failure || err;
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

// Fichier texte de toute taille, lu par morceaux : la mémoire ne dépend pas de sa longueur.
// UTF-8, ou UTF-16 tel que l'écrivent certains exports sous Windows.
async function text(chunks, emit, from, size) {
  let decoder = null;
  let rest = '';
  let page = 0;
  let done = 0;
  const send = async (content) => {
    page++;
    // Le nombre de pages n'est connu qu'à la fin : il est estimé d'après ce qui reste à lire.
    if (page >= from) await emit({ page, total: done >= size ? page : Math.max(page + 1, Math.ceil((page * size) / Math.max(done, 1))), texte: tidy(content), ocr: false });
  };
  for (const chunk of chunks) {
    decoder ||= new TextDecoder(chunk[0] === 0xff && chunk[1] === 0xfe ? 'utf-16le' : chunk[0] === 0xfe && chunk[1] === 0xff ? 'utf-16be' : 'utf-8');
    for (let at = 0; at < chunk.length; at += TEXT_PAGE) {
      const part = chunk.subarray(at, at + TEXT_PAGE);
      done += part.length;
      rest += decoder.decode(part, { stream: done < size });
      while (rest.length > TEXT_PAGE || (done >= size && rest.length === TEXT_PAGE)) {
        const line = rest.lastIndexOf('\n', TEXT_PAGE);
        const space = line > TEXT_PAGE / 2 ? line : rest.lastIndexOf(' ', TEXT_PAGE);
        const cut = space > TEXT_PAGE / 2 ? space + 1 : TEXT_PAGE;
        await send(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
    }
  }
  if (rest || !page) await send(rest);
}

// `input` : le contenu, ou une source qui le déchiffre à la demande ({ size, head, read, chunks }).
// `emit` reçoit chaque page ; `from` permet de reprendre une lecture interrompue ;
// `force` ignore le texte déjà présent dans un PDF.
// Renvoie false si le format n'est pas pris en charge.
async function extract(input, name, emit, from = 1, force = false, { maxPages = MAX_PAGES, maxXml = MAX_XML, reload = RELOAD } = {}) {
  const whole = Buffer.isBuffer(input);
  const type = kind(whole ? input : input.head, name);
  if (!type) return false;
  let worker = null;
  const ocr = async (image) => {
    worker ||= await recognizer();
    return (await worker.recognize(image)).data.text;
  };
  try {
    if (type === 'pdf') await pdf(input, from, emit, ocr, force, { maxPages, reload });
    else if (type === 'texte') await text(whole ? [input] : input.chunks(), emit, from, whole ? input.length : input.size);
    else {
      const data = whole ? input : input.read(0, input.size);
      const content = type === 'image' ? await ocr(await prepare(data)) : await docx(data, maxXml);
      await emit({ page: 1, total: 1, texte: tidy(content), ocr: type === 'image' });
    }
  } finally {
    await worker?.terminate();
  }
  return true;
}

module.exports = { extract, kind };
