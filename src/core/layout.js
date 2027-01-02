'use strict';

// Mise en page d'une page numérisée : les blocs de texte, colonne par colonne. Le moteur de
// reconnaissance franchit souvent les filets d'un journal ; chaque bloc lui est donné seul.
const WIDTH = 1600;

// Seuil qui sépare au mieux l'encre du papier (Otsu).
function threshold(gray) {
  const count = new Array(256).fill(0);
  for (const v of gray) count[v]++;
  let total = 0;
  count.forEach((n, v) => { total += n * v; });
  let below = 0;
  let sum = 0;
  let best = 0;
  let at = 128;
  for (let v = 0; v < 256; v++) {
    below += count[v];
    if (!below || below === gray.length) continue;
    sum += v * count[v];
    const gap = sum / below - (total - sum) / (gray.length - below);
    const score = below * (gray.length - below) * gap * gap;
    if (score > best) { best = score; at = v; }
  }
  return at;
}

// Les blancs entre colonnes : des bandes presque sans encre sur une tranche de la page. Les
// chercher tranche par tranche laisse les grands titres s'étendre sur plusieurs colonnes, et ne
// dépend pas des filets, souvent pâles ou rompus.
function gutters(ink, width, height) {
  const wall = new Uint8Array(ink.length);
  const band = Math.round(height * 0.055);
  const count = new Int32Array(width);
  for (let top = 0; top < height; top += Math.round(band / 4)) {
    const bottom = Math.min(height, top + band);
    count.fill(0);
    for (let y = top; y < bottom; y++) for (let x = 0; x < width; x++) count[x] += ink[y * width + x];
    let from = -1;
    for (let x = 0; x <= width; x++) {
      if (x < width && count[x] <= (bottom - top) * 0.03) {
        if (from < 0) from = x;
      } else if (from >= 0) {
        if (x - from >= 3) for (let y = top; y < bottom; y++) wall.fill(1, y * width + from, y * width + x);
        from = -1;
      }
    }
  }
  return wall;
}

// Les traits plus longs qu'aucune lettre sont effacés : un filet souderait les colonnes entre
// elles. `at` donne l'indice du point `p` de la ligne `line`.
function erase(ink, lines, length, at, min) {
  for (let line = 0; line < lines; line++) {
    let start = -1;
    for (let p = 0; p <= length; p++) {
      if (p < length && (ink[at(line, p)] || (start >= 0 && p + 2 < length && ink[at(line, p + 2)]))) {
        if (start < 0) start = p;
      } else if (start >= 0) {
        if (p - start >= min) for (let k = start; k < p; k++) ink[at(line, k)] = 0;
        start = -1;
      }
    }
  }
}

// Réunit les points encrés proches, sans jamais franchir un filet.
function smear(ink, wall, lines, length, index, reach) {
  const out = ink.slice();
  for (let line = 0; line < lines; line++) {
    let last = -1;
    for (let p = 0; p < length; p++) {
      const i = index(line, p);
      if (wall[i]) last = -1;
      else if (ink[i]) {
        if (last >= 0 && p - last <= reach) for (let k = last + 1; k < p; k++) out[index(line, k)] = 1;
        last = p;
      }
    }
  }
  return out;
}

// Rectangles des amas de points voisins.
function components(mask, width, height) {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const boxes = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    seen[start] = 1;
    stack[0] = start;
    let size = 1;
    const box = { x0: width, y0: height, x1: 0, y1: 0, ink: 0 };
    while (size) {
      const i = stack[--size];
      const x = i % width;
      const y = (i - x) / width;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x + 1);
      box.y1 = Math.max(box.y1, y + 1);
      box.ink++;
      for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) {
        if (n >= 0 && mask[n] && !seen[n]) {
          seen[n] = 1;
          stack[size++] = n;
        }
      }
    }
    boxes.push(box);
  }
  return boxes;
}

// Ordre de lecture : ce qu'un blanc vertical sépare se lit de gauche à droite, sinon de haut en bas.
function order(boxes) {
  if (boxes.length < 2) return boxes;
  const split = (low, high) => {
    const sorted = [...boxes].sort((a, b) => a[low] - b[low]);
    const groups = [];
    let end = -Infinity;
    for (const box of sorted) {
      if (box[low] >= end - 3) groups.push([]);
      groups[groups.length - 1].push(box);
      end = Math.max(end, box[high]);
    }
    return groups;
  };
  // Un titre sur toute la largeur se détache d'abord : les colonnes se lisent dessous.
  const across = split('y0', 'y1');
  const columns = split('x0', 'x1');
  const groups = columns.length > 1 ? columns : across;
  if (groups.length < 2) return [...boxes].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  return groups.flatMap(order);
}

// Les mots d'un grand titre, très espacés, sont réunis en une ligne.
function joinWords(boxes, height) {
  for (let i = 0; i < boxes.length; i++) {
    for (let j = 0; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const high = Math.min(a.y1 - a.y0, b.y1 - b.y0);
      if (i === j || Math.max(a.y1 - a.y0, b.y1 - b.y0) > height * 0.025) continue;
      if (b.x0 < a.x1 || b.x0 - a.x1 > high * 1.2 || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < high * 0.7) continue;
      Object.assign(a, { y0: Math.min(a.y0, b.y0), x1: b.x1, y1: Math.max(a.y1, b.y1) });
      boxes.splice(j, 1);
      if (j < i) i--;
      j = -1;
    }
  }
}

// Deux blocs côte à côte, assez hauts : la page a des colonnes.
// De vraies colonnes de texte, larges et hautes : l'adresse en regard d'une signature n'en est pas.
function columned(boxes, width, height) {
  const tall = boxes.filter((b) => b.y1 - b.y0 > height * 0.12 && b.x1 - b.x0 > width * 0.08);
  return tall.some((a) => tall.some((b) => b.x0 >= a.x1 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > height * 0.1));
}

// Les blocs de texte de l'image, en fractions de la page : [x, y, largeur, hauteur, à effacer] ;
// null s'il n'y a pas de colonnes.
function columns(source) {
  // Un petit extrait ou une capture étroite se lit d'un bloc.
  if (source.width < 700 || source.height < 700) return null;
  const { createCanvas } = require('@napi-rs/canvas');
  const width = WIDTH;
  const height = Math.round(source.height * width / source.width);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = (data[4 * i] * 3 + data[4 * i + 1] * 6 + data[4 * i + 2]) / 10;
  // Un peu sous le seuil : le grain du papier ne doit pas combler les blancs entre colonnes.
  const level = threshold(gray) - 25;
  const ink = gray.map((v) => (v <= level ? 1 : 0));
  erase(ink, height, width, (y, x) => y * width + x, width * 0.055);
  erase(ink, width, height, (x, y) => y * width + x, height * 0.045);
  const wall = gutters(ink, width, height);
  const wide = smear(ink, wall, height, width, (y, x) => y * width + x, width * 0.011);
  // Une photo ou un dessin plein ne doit pas souder les colonnes qu'il surmonte : il est mis à part.
  for (const b of components(wide, width, height)) {
    if (b.y1 - b.y0 <= height * 0.04 || b.ink / ((b.x1 - b.x0) * (b.y1 - b.y0)) < 0.5) continue;
    for (let y = b.y0; y < b.y1; y++) {
      wide.fill(0, y * width + b.x0, y * width + b.x1);
      wall.fill(1, y * width + b.x0, y * width + b.x1);
    }
  }
  const filled = smear(wide, wall, width, height, (x, y) => y * width + x, height * 0.009);
  const found = components(filled, width, height)
    // Taches, points et restes de filets.
    .filter((b) => b.x1 - b.x0 > 20 && b.y1 - b.y0 > 9);
  joinWords(found, height);
  // Un bloc contenu dans un autre n'est pas lu deux fois.
  const boxes = found.filter((a) => !found.some((b) => b !== a && b.x0 <= a.x0 && b.y0 <= a.y0 && b.x1 >= a.x1 && b.y1 >= a.y1));
  if (!columned(boxes, width, height)) return null;
  const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
  const part = (b) => [b.x0 / width, b.y0 / height, (b.x1 - b.x0) / width, (b.y1 - b.y0) / height];
  // Un bloc en équerre en recouvre d'autres : ceux-là, plus petits, sont à effacer de sa lecture.
  const smaller = (a) => boxes.filter((b) => b !== a && area(b) < area(a) && b.x0 < a.x1 && a.x0 < b.x1 && b.y0 < a.y1 && a.y0 < b.y1);
  return order(boxes).map((b) => [...part(b), smaller(b).map(part)]);
}

module.exports = { columns, order };
