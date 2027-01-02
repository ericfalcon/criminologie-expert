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
// Une page de journal numérisée à 300 points par pouce : la réduire fait perdre les petits caractères.
const OCR_DPI = 300;
const OCR_PIXELS = 5000;
// Taille maximale du texte d'un document Word une fois décompressé.
const MAX_XML = 50 * 1024 * 1024;
const { columns } = require('./layout');
const dirOf = (name) => path.dirname(require.resolve(`${name}/package.json`));

async function recognizer() {
  const { createWorker, PSM } = require('tesseract.js');
  const worker = await createWorker('fra', 1, {
    langPath: path.join(dirOf('@tesseract.js-data/fra'), '4.0.0_best_int'),
    gzip: true,
    cacheMethod: 'none',
    errorHandler: () => {},
  });
  // Par défaut, la page est lue comme un seul bloc : les colonnes d'un journal s'entremêlent.
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
  return worker;
}

// Sous cette sûreté moyenne, une page numérisée est relue avec une image préparée.
const POOR = 75;
// Au-dessous, un mot est signalé à vérifier.
const DOUBT = 60;

const tidy = (text) => String(text || '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function kind(data, name) {
  if (data.subarray(0, 5).toString() === '%PDF-') return 'pdf';
  if (data.length > 4 && (data.readUInt32BE(0) === 0x89504e47 || data.readUInt16BE(0) === 0xffd8)) return 'image';
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'image';
  if (/\.(eml|msg)$/i.test(name)) return 'courriel';
  if (/\.docx$/i.test(name)) return 'docx';
  if (/\.odt$/i.test(name)) return 'odt';
  if (/\.(txt|csv|md)$/i.test(name)) return 'texte';
  return null;
}

const wordsOf = (data) => (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
const meanConfidence = (data) => {
  const words = wordsOf(data).filter((w) => /\p{L}{3}/u.test(w.text));
  return words.length ? words.reduce((sum, w) => sum + w.confidence, 0) / words.length : 0;
};

// Agrandie et plus contrastée, une petite image granuleuse (vieux journal, photocopie) se lit bien mieux.
function enhance(source) {
  const { createCanvas } = require('@napi-rs/canvas');
  const factor = Math.max(1, Math.min(3, 3072 / source.width, 5000 / source.height));
  const canvas = createCanvas(Math.round(source.width * factor), Math.round(source.height * factor));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.filter = 'contrast(1.6) brightness(1.1)';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// La page à la résolution de sa numérisation : l'agrandissement du moteur PDF brouille les lettres.
// Renvoie null pour une page qui n'est pas une image de toute la page.
async function scanned(pdfjs, page) {
  const { createCanvas } = require('@napi-rs/canvas');
  const base = page.getViewport({ scale: 1 });
  const ops = await page.getOperatorList();
  let native = 0;
  ops.fnArray.forEach((fn, i) => {
    if (fn !== pdfjs.OPS.paintImageXObject) return;
    const [, width, height] = ops.argsArray[i];
    if (width > native && width >= base.width * 0.9 && Math.abs(width / height - base.width / base.height) < 0.15) native = width;
  });
  if (!native) return null;
  const viewport = page.getViewport({ scale: Math.min(native / base.width, OCR_PIXELS / Math.max(base.width, base.height)) });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

// Une ligne faite de traits, de taches ou de signes isolés, sans rien de sûr.
const debris = (line) => line.confidence < 35 && !line.words.some((w) => w.confidence >= 40 && /[\p{L}\p{N}]{2}/u.test(w.text));
// Le filet entre deux colonnes, lu comme un signe au bout de la ligne.
const ruleMark = /^[|¦\[\]\\/_~=—–-]+$/u;

// Les lignes d'un paragraphe sont réunies et les mots coupés recollés. Une ligne nettement plus
// courte que les autres reste seule : titre, liste, adresse, fin de paragraphe.
function compose(data) {
  const paragraphs = [];
  const doubtful = new Set();
  for (const paragraph of (data.blocks || []).flatMap((b) => b.paragraphs)) {
    const lines = [];
    for (const line of paragraph.lines) {
      if (debris(line)) continue;
      const words = [...line.words];
      while (words.length && ruleMark.test(words[0].text) && words[0].confidence < 70) words.shift();
      while (words.length > 1 && ruleMark.test(words[words.length - 1].text) && words[words.length - 1].confidence < 70) words.pop();
      if (!words.length) continue;
      for (const w of words) {
        const bare = w.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        if (w.confidence < DOUBT && /\p{L}{2}/u.test(bare)) doubtful.add(bare);
      }
      lines.push({ text: words.map((w) => w.text).join(' '), left: line.bbox.x0, right: line.bbox.x1 });
    }
    if (!lines.length) continue;
    const left = Math.min(...lines.map((l) => l.left));
    const width = Math.max(...lines.map((l) => l.right)) - left;
    let text = '';
    lines.forEach((line, i) => {
      if (!i) text = line.text;
      else if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(line.text)) text = text.slice(0, -1) + line.text;
      else text += `${lines[i - 1].right - left > width * 0.8 ? ' ' : '\n'}${line.text}`;
    });
    paragraphs.push(text);
  }
  const text = tidy(paragraphs.join('\n\n'));
  return { texte: text, douteux: [...doubtful].filter((w) => text.includes(w)) };
}

// Page en colonnes : chaque bloc est lu seul, le moteur ne peut plus passer d'une colonne à l'autre.
// Renvoie null si la page n'a pas de colonnes.
async function byColumns(worker, source) {
  const { createCanvas } = require('@napi-rs/canvas');
  const sharp = enhance(source);
  const blocks = columns(source);
  if (!blocks) return null;
  const found = [];
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  const margin = 16;
  const pixels = ([x, y, w, h]) => [x * sharp.width, y * sharp.height, w * sharp.width, h * sharp.height].map(Math.round);
  for (const block of blocks) {
    const [left, top, width, height] = pixels(block);
    const canvas = createCanvas(width + 2 * margin, height + 2 * margin);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(sharp, left, top, width, height, margin, margin, width, height);
    for (const other of block[4]) {
      const [x, y, w, h] = pixels(other);
      context.fillRect(x - left + margin, y - top + margin, w, h);
    }
    const { data } = await worker.recognize(canvas.toBuffer('image/png'), {}, { text: true, blocks: true });
    found.push(...(data.blocks || []));
  }
  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  const read = compose({ blocks: found });
  // Un découpage qui ne donne rien est abandonné : la page est alors lue en entier.
  return read.texte ? read : null;
}

// `second` : une autre préparation de la même page, essayée seulement si la première lecture est
// mauvaise. La plus sûre des deux est gardée.
async function recognize(worker, image, second, page) {
  const split = page && await page().then((source) => source && byColumns(worker, source));
  if (split) return split;
  const read = async (png) => (await worker.recognize(png, {}, { text: true, blocks: true })).data;
  let data = await read(image);
  if (second && meanConfidence(data) < POOR) {
    const other = await second();
    if (other) {
      const again = await read(other.toBuffer('image/png'));
      if (certainty(wordsOf(again)) > certainty(wordsOf(data))) data = again;
    }
  }
  return compose(data);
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

// Dans un processus séparé d'Electron, pdfjs se croit dans un navigateur et cherche `document` :
// il ne peut alors plus dessiner de page. Le type du processus lui est caché le temps qu'il se charge.
let library = null;
function loadPdfjs() {
  library ||= (async () => {
    const type = process.versions.electron ? Object.getOwnPropertyDescriptor(process, 'type') : null;
    if (type) Object.defineProperty(process, 'type', { value: undefined, configurable: true, writable: true });
    try {
      return await import('pdfjs-dist/legacy/build/pdf.mjs');
    } finally {
      if (type) Object.defineProperty(process, 'type', type);
    }
  })();
  return library;
}

async function pdfEngine(input) {
  const pdfjs = await loadPdfjs();
  // pdfjs exige des chemins terminés par « / », y compris sous Windows.
  const root = `${dirOf('pdfjs-dist').split(path.sep).join('/')}/`;
  const options = {
    verbosity: 0, isEvalSupported: false, disableFontFace: true,
    standardFontDataUrl: `${root}standard_fonts/`, cMapUrl: `${root}cmaps/`, wasmUrl: `${root}wasm/`,
  };
  const engine = { pdfjs, loaded: 0, failure: null };
  // Un grand fichier n'est pas chargé en entier : le moteur demande les morceaux dont il a besoin.
  engine.open = () => {
    if (Buffer.isBuffer(input)) return pdfjs.getDocument({ ...options, data: new Uint8Array(input) });
    let task = null;
    class Ranges extends pdfjs.PDFDataRangeTransport {
      requestDataRange(begin, end) {
        try {
          const chunk = input.read(begin, end);
          engine.loaded += chunk.length;
          queueMicrotask(() => this.onDataRange(begin, chunk));
        } catch (err) {
          engine.failure = err;
          task.destroy();
        }
      }
    }
    task = pdfjs.getDocument({ ...options, range: new Ranges(input.size, null), length: input.size, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1024 * 1024 });
    return task;
  };
  return engine;
}

// Lignes de la couche texte, avec leur emplacement en fractions de la page : on surligne par ligne.
function textLines(pdfjs, items, viewport) {
  const lines = [];
  const boxes = items.filter((item) => item.str?.trim()).map((item) => {
    const m = pdfjs.Util.transform(viewport.transform, item.transform);
    const height = Math.hypot(m[2], m[3]);
    return { x: m[4], y: m[5] - height, right: m[4] + item.width * viewport.scale, bottom: m[5] + height * 0.25, height, texte: item.str };
  });
  // Les morceaux de texte rangés par bande horizontale, pour interroger vite le voisinage.
  const band = Math.max(1, viewport.height / 200);
  const bands = [];
  // Un filet imprimé entre deux colonnes est souvent reconnu comme de la ponctuation : il ne compte pas.
  const word = (b) => /[\p{L}\p{N}]/u.test(b.texte);
  for (const b of boxes.filter(word)) (bands[Math.max(0, Math.floor(b.bottom / band))] ||= []).push(b);
  // Une gouttière entre colonnes est un blanc qui se prolonge : dans les lignes voisines, aucun texte
  // ne le traverse. Un simple espace entre deux mots est, lui, recouvert par les lignes d'à côté.
  const gutter = (from, to, bottom, height) => {
    const middle = (from + to) / 2;
    let near = 0;
    let across = 0;
    for (let i = Math.max(0, Math.floor((bottom - 8 * height) / band)); i <= Math.floor((bottom + 8 * height) / band); i++) {
      for (const b of bands[i] || []) {
        const away = Math.abs(b.bottom - bottom);
        if (away < height * 0.5 || away > height * 8 || b.right < from - 8 * height || b.x > to + 8 * height) continue;
        near++;
        if (b.x < middle && b.right > middle) across++;
      }
    }
    return near >= 6 && across <= near * 0.03;
  };
  for (const box of boxes) {
    const { height } = box;
    const last = lines[lines.length - 1];
    // Même ligne : même hauteur et pas de grand blanc (deux colonnes restent séparées).
    if (last && Math.abs(last.bottom - box.bottom) < height * 0.5 && box.x - last.right < height * 2 && box.x >= last.x
      && !(box.x - last.end > height * 0.6 && gutter(last.end, box.x, box.bottom, height))) {
      last.texte += (box.x - last.right > height * 0.15 && !last.texte.endsWith(' ') ? ' ' : '') + box.texte;
      last.y = Math.min(last.y, box.y);
      last.right = Math.max(last.right, box.right);
      // Fin du dernier mot de la ligne : c'est de là que se mesure le blanc suivant.
      if (word(box)) last.end = Math.max(last.end, box.right);
    } else lines.push({ ...box, end: box.right });
  }
  const clamp = (n) => Math.min(1, Math.max(0, n));
  return lines.slice(0, 2000).map((l) => {
    const x = clamp(l.x / viewport.width);
    const y = clamp(l.y / viewport.height);
    return { texte: l.texte.trim(), zone: [x, y, clamp(l.right / viewport.width - x), clamp(l.bottom / viewport.height - y)] };
  });
}

// Image d'une page et emplacement de ses lignes.
// Une image reçue seule (photo, capture, pièce jointe) se lit comme une page numérisée.
const imageData = (input) => {
  const data = Buffer.isBuffer(input) ? input : input.read(0, input.size);
  return kind(data, '') === 'image' ? data : null;
};

// Le texte d'un courriel : ses en-têtes utiles, puis le message. Les pièces jointes sont versées à part.
async function mailText(data, name) {
  const mail = require('./mail');
  const m = /\.msg$/i.test(name) ? mail.parseMsg(data) : await mail.parseEml(data);
  return [`De : ${m.expediteur}`, `À : ${m.destinataires}`, `Date : ${m.date || 'inconnue'}`, `Objet : ${m.objet}`, '', m.texte.replace(/\r/g, '')].join('\n');
}

async function render(input, number) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const single = imageData(input);
  if (single) {
    const image = await loadImage(single);
    // Une petite image est agrandie, sans excès ; une très grande est réduite.
    const scale = Math.min(3, 2600 / image.width, 3600 / image.height, Math.max(1, 1200 / image.width));
    const canvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { number: 1, total: 1, scan: true, image: canvas.toBuffer('image/jpeg', 88).toString('base64'), lignes: [] };
  }
  const engine = await pdfEngine(input);
  const task = engine.open();
  try {
    const doc = await task.promise;
    const total = doc.numPages;
    const page = await doc.getPage(Math.min(Math.max(1, Math.trunc(number) || 1), total));
    const base = page.getViewport({ scale: 1 });
    // Assez fin pour rester lisible une fois agrandi à l'écran.
    const viewport = page.getViewport({ scale: Math.min(2600 / base.width, 3600 / base.height) });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas, viewport }).promise;
    const content = await page.getTextContent();
    // Une image aux dimensions de la page : c'est un document numérisé, dont la couche texte vient
    // d'une reconnaissance faite ailleurs, souvent fautive.
    const ops = await page.getOperatorList();
    const scan = ops.fnArray.some((fn, i) => fn === engine.pdfjs.OPS.paintImageXObject && ops.argsArray[i][1] >= base.width * 1.4 && ops.argsArray[i][2] >= base.height * 1.4);
    return { number: page.pageNumber, total, scan, image: canvas.toBuffer('image/jpeg', 88).toString('base64'), lignes: textLines(engine.pdfjs, content.items, viewport) };
  } catch (err) {
    throw engine.failure || err;
  } finally {
    await task.destroy();
  }
}

// Réglages essayés sur un passage : [points par pouce, mise en page]. Aucun n'est le meilleur
// partout, et les lignes ratées diffèrent d'un réglage à l'autre : pour chaque ligne d'une colonne,
// on garde la lecture dont le moteur est le plus sûr. Une zone large peut couvrir plusieurs
// colonnes : seules les lectures qui cherchent les colonnes sont alors faites, sans mélange.
const ZONE_TRIES = [[250, '3'], [200, '6'], [300, '6'], [400, '3']];
const COLUMN = 0.35;
// Sûreté d'une ligne : les mots douteux la font baisser, les mots sûrs la font monter.
const certainty = (words) => words.reduce((sum, w) => sum + (/\p{L}{2}/u.test(w.text) ? (w.confidence - 60) * Math.min(w.text.length, 8) : w.confidence < 40 ? -40 : 0), 0);
const linesOf = (data) => (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));

// `found` : les lignes de toutes les lectures, repérées dans la page par leur milieu et leur hauteur.
function bestLines(found) {
  // La hauteur ordinaire d'une ligne : une lecture qui a réuni deux lignes ne doit pas la fausser.
  const usual = found.map((l) => l.height).sort((a, b) => a - b)[Math.floor(found.length / 2)];
  const rows = [];
  // Les lectures les plus sûres se placent d'abord ; les autres ne remplissent que les vides.
  for (const line of found.sort((a, b) => b.score - a.score)) {
    if (line.height < usual * 2.2 && !rows.some((r) => Math.abs(r.middle - line.middle) < usual * 0.55)) rows.push(line);
  }
  rows.sort((a, b) => a.middle - b.middle);
  // Une ligne sans rien de sûr est du bruit : trait, tache, moitié de ligne coupée par le bord.
  return rows.filter((r) => r.score > 0).map((r) => r.texte).join('\n');
}

// Texte reconnu dans la seule zone tracée d'une page.
async function readZone(input, number, [x, y, w, h]) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const single = imageData(input);
  const engine = single ? null : await pdfEngine(input);
  const task = engine?.open();
  let worker = null;
  try {
    // `base` : les dimensions de la page en points ; `draw` peint la zone demandée à une échelle.
    let base;
    let draw;
    let sharp = null;
    if (single) {
      const image = await loadImage(single);
      base = { width: 595, height: 595 * image.height / image.width };
      draw = (canvas, scale, left, top) => canvas.getContext('2d').drawImage(image, left, top, base.width * scale, base.height * scale);
      sharp = enhance(image);
    } else {
      const doc = await task.promise;
      const page = await doc.getPage(Math.min(Math.max(1, Math.trunc(number) || 1), doc.numPages));
      base = page.getViewport({ scale: 1 });
      draw = (canvas, scale, left, top) => page.render({ canvas, viewport: page.getViewport({ scale, offsetX: left, offsetY: top }) }).promise;
      const source = await scanned(engine.pdfjs, page);
      if (source) sharp = enhance(source);
    }
    const margin = 12;
    worker = await recognizer();
    const found = [];
    let best = null;
    // Une grande zone est longue à lire : un seul essai par préparation.
    const tries = [...(w * h > 0.15 ? [[300, '3']] : ZONE_TRIES), ...(sharp ? [[0, '3'], [0, '6']] : [])];
    for (const [dpi, layout] of tries) {
      if (layout === '6' && w > COLUMN) continue;
      // Sans résolution : l'image préparée, à sa propre taille.
      const scale = Math.min(dpi ? dpi / 72 : sharp.width / base.width, OCR_PIXELS / Math.max(w * base.width, h * base.height));
      const full = { width: base.width * scale, height: base.height * scale };
      const canvas = createCanvas(Math.ceil(w * full.width) + 2 * margin, Math.ceil(h * full.height) + 2 * margin);
      if (dpi) await draw(canvas, scale, margin - x * full.width, margin - y * full.height);
      else canvas.getContext('2d').drawImage(sharp, margin - x * full.width, margin - y * full.height, full.width, full.height);
      // Ce qui dépasse de la zone est masqué.
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, margin);
      context.fillRect(0, canvas.height - margin, canvas.width, margin);
      context.fillRect(0, 0, margin, canvas.height);
      context.fillRect(canvas.width - margin, 0, margin, canvas.height);
      await worker.setParameters({ tessedit_pageseg_mode: layout });
      const { data } = await worker.recognize(canvas.toBuffer('image/png'), {}, { text: true, blocks: true });
      const read = linesOf(data);
      for (const line of read) {
        const height = (line.bbox.y1 - line.bbox.y0) / full.height;
        found.push({ middle: (line.bbox.y0 + line.bbox.y1) / 2 / full.height, height, score: certainty(line.words), texte: line.text.trim() });
      }
      const score = certainty(read.flatMap((line) => line.words));
      if (!best || score > best.score) best = { score, texte: data.text };
    }
    return tidy(w > COLUMN ? best.texte : bestLines(found));
  } catch (err) {
    throw engine?.failure || err;
  } finally {
    await worker?.terminate();
    await task?.destroy();
  }
}

async function pdf(input, from, emit, ocr, force, { maxPages, reload }) {
  const { createCanvas } = require('@napi-rs/canvas');
  const engine = await pdfEngine(input);
  let task = engine.open();
  try {
    let doc = await task.promise;
    // `total` reste le nombre réel : une lecture plafonnée doit se voir.
    const total = doc.numPages;
    for (let n = from; n <= Math.min(total, maxPages); n++) {
      if (engine.loaded > reload) {
        await task.destroy();
        engine.loaded = 0;
        task = engine.open();
        doc = await task.promise;
      }
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = tidy(content.items.map((i) => (i.str || '') + (i.hasEOL ? '\n' : ' ')).join(''));
      let recognized = false;
      let doubtful = [];
      // Une page presque vide est sans doute une image : un simple tampon ne suffit pas à l'exclure.
      if (force || text.length < 200) {
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(OCR_DPI / 72, OCR_PIXELS / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas, viewport }).promise;
        const found = await ocr(canvas.toBuffer('image/png'), async () => {
          const source = await scanned(engine.pdfjs, page);
          return source && enhance(source);
        }, () => scanned(engine.pdfjs, page));
        const read = found.texte;
        // Relecture demandée : le texte reconnu remplace celui du fichier, sauf s'il ne trouve rien.
        if (force ? read : read.length > text.length) {
          text = read;
          recognized = true;
          doubtful = found.douteux;
        }
      }
      page.cleanup();
      await emit({ page: n, total, texte: text, ocr: recognized, douteux: doubtful });
    }
  } catch (err) {
    throw engine.failure || err;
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

async function odt(data, maxXml) {
  const zip = await require('jszip').loadAsync(data);
  const entry = zip.file('content.xml');
  if (!entry) throw new Error('Document OpenDocument illisible.');
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return (await inflate(entry, maxXml))
    .replace(/<\/text:(p|h)>|<text:line-break\/>/g, '\n').replace(/<text:(tab|s)\b[^>]*\/>|<\/table:table-cell>/g, ' ').replace(/<[^>]+>/g, '')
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
  const ocr = async (image, second, page) => {
    worker ||= await recognizer();
    return recognize(worker, image, second, page);
  };
  try {
    if (type === 'pdf') await pdf(input, from, emit, ocr, force, { maxPages, reload });
    else if (type === 'courriel') await emit({ page: 1, total: 1, texte: tidy(await mailText(whole ? input : input.read(0, input.size), name)), ocr: false });
    else if (type === 'texte') await text(whole ? [input] : input.chunks(), emit, from, whole ? input.length : input.size);
    else {
      const data = whole ? input : input.read(0, input.size);
      if (type === 'image') {
        const picture = () => require('@napi-rs/canvas').loadImage(data);
        const found = await ocr(await prepare(data), async () => enhance(await picture()), picture);
        await emit({ page: 1, total: 1, ...found, ocr: true });
      } else await emit({ page: 1, total: 1, texte: tidy(await (type === 'odt' ? odt : docx)(data, maxXml)), ocr: false });
    }
  } finally {
    await worker?.terminate();
  }
  return true;
}

module.exports = { extract, kind, render, readZone, compose };
