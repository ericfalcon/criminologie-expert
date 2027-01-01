'use strict';

// Mise en forme des textes rédigés, écrite en texte simple : la recherche, la comparaison de
// versions et la pseudonymisation restent possibles, et aucun HTML n'est conservé.
//   ## Titre 1 … ##### Titre 4    - puce    1. numéro    > citation    | cellule | cellule |
//   ⟦p=centre:1⟧ (en tête de ligne : alignement et retrait)    ⟦t=grand|taille du texte⟧    ⟦u=souligne|souligné⟧
//   **gras**    __italique__    ⟦c=rouge|texte en couleur⟧    ⟦s=jaune|texte surligné⟧
(function (root) {
  const INLINE = /\*\*(?=\S)(.*?[^\s*])\*\*|__(?=[^_\s])(.*?[^_\s])__/;

  // Couleurs permises : texte (c) et surligneur (s). Rien d'autre n'est conservé.
  const PALETTE = {
    c: { rouge: 'B00020', bleu: '1D4ED8', vert: '1B6E1B', violet: '6A1B9A' },
    s: { jaune: 'FFF24D', vert: '8DFF6A', rose: 'FF8AD0', orange: 'FFBB55', bleu: '8FE9FF' },
    t: { petit: '10PT', grand: '14PT', enorme: '18PT' },
    u: { souligne: 'UNDERLINE' },
  };
  // Alignement et retrait d'un paragraphe ou d'un titre, notés en tête de ligne.
  const PARA = /⟦p=(centre|droite|justifie|):([0-4])⟧/;
  const ALIGN = { center: 'centre', right: 'droite', justify: 'justifie' };
  const CSS_ALIGN = { centre: 'center', droite: 'right', justifie: 'justify' };

  // Première marque de couleur complète ; les marques peuvent s'imbriquer.
  function colored(text) {
    const open = /⟦([cstu])=([a-z]+)\|/g;
    let found;
    while ((found = open.exec(text))) {
      if (!Object.hasOwn(PALETTE[found[1]], found[2])) continue;
      let depth = 1;
      for (let i = open.lastIndex; i < text.length; i++) {
        if (text[i] === '⟦') depth++;
        else if (text[i] === '⟧' && !--depth) {
          return { index: found.index, end: i + 1, key: { c: 'color', s: 'highlight', t: 'size', u: 'underline' }[found[1]], value: PALETTE[found[1]][found[2]], inner: text.slice(open.lastIndex, i) };
        }
      }
    }
    return null;
  }

  // Découpe une ligne en fragments { text, bold, italics, color, highlight }.
  function runs(text, style = {}) {
    const found = String(text).match(INLINE);
    const tag = colored(String(text));
    if (tag && (!found || tag.index < found.index)) {
      return [...runs(text.slice(0, tag.index), style), ...runs(tag.inner, { ...style, [tag.key]: tag.value }), ...runs(text.slice(tag.end), style)];
    }
    if (!found) return text ? [{ text: String(text), ...style }] : [];
    const inner = found[1] !== undefined ? { ...style, bold: true } : { ...style, italics: true };
    return [...runs(text.slice(0, found.index), style), ...runs(found[1] ?? found[2], inner), ...runs(text.slice(found.index + found[0].length), style)];
  }

  const strip = (text) => runs(String(text ?? '').replace(new RegExp(PARA, 'g'), '')).map((r) => r.text).join('');

  // Un paragraphe ou un titre, avec son alignement et son retrait s'il en a.
  const placed = (block, text) => {
    const m = text.match(PARA);
    if (!m || m.index !== 0) return { ...block, text };
    return { ...block, text: text.slice(m[0].length), ...(m[1] ? { align: m[1] } : {}), ...(Number(m[2]) ? { indent: Number(m[2]) } : {}) };
  };

  function blocks(text) {
    const out = [];
    for (const line of String(text ?? '').split(/\r?\n/)) {
      let m;
      if ((m = line.match(/^(#{2,5}) (.*)$/))) out.push(placed({ type: 'h', level: m[1].length }, m[2]));
      else if ((m = line.match(/^((?: {2}){0,3})- (.*)$/))) out.push({ type: 'ul', text: m[2], ...(m[1] ? { depth: m[1].length / 2 } : {}) });
      else if ((m = line.match(/^((?: {2}){0,3})([1-9]\d?)\. (.*)$/))) out.push({ type: 'ol', number: Number(m[2]), text: m[3], ...(m[1] ? { depth: m[1].length / 2 } : {}) });
      else if ((m = line.match(/^> ?(.*)$/))) out.push({ type: 'quote', text: m[1] });
      else if (/^\|.*\|$/.test(line)) {
        const cells = line.slice(1, -1).split('|').map((c) => c.trim());
        const last = out[out.length - 1];
        if (last?.type === 'table') last.rows.push(cells);
        else out.push({ type: 'table', rows: [cells] });
      } else out.push(placed({ type: 'p' }, line));
    }
    return out;
  }

  const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const inline = (text) => runs(text).map((r) => {
    let html = escape(r.text);
    if (r.underline) html = `<span style="text-decoration: underline;">${html}</span>`;
    if (r.size) html = `<span style="font-size: ${r.size.toLowerCase()};">${html}</span>`;
    if (r.color) html = `<span style="color: #${r.color.toLowerCase()};">${html}</span>`;
    if (r.highlight) html = `<span style="background-color: #${r.highlight.toLowerCase()};">${html}</span>`;
    if (r.italics) html = `<em>${html}</em>`;
    return r.bold ? `<strong>${html}</strong>` : html;
  }).join('');

  // Pour l'éditeur : tout est échappé, seules les balises écrites ici existent.
  function toHtml(text) {
    if (!text) return '';
    let html = '';
    const lists = []; // listes ouvertes, de la plus extérieure à la plus intérieure
    const closeTo = (depth) => { while (lists.length > depth) html += `</li></${lists.pop()}>`; };
    const style = (b) => {
      const css = [b.align && `text-align: ${CSS_ALIGN[b.align]};`, b.indent && `padding-left: ${b.indent * 40}px;`].filter(Boolean).join(' ');
      return css ? ` style="${css}"` : '';
    };
    for (const b of blocks(text)) {
      if (b.type === 'ul' || b.type === 'ol') {
        const depth = Math.min(b.depth || 0, lists.length);
        closeTo(depth + 1);
        if (lists.length === depth + 1 && lists[depth] !== b.type) closeTo(depth);
        if (lists.length === depth + 1) html += '</li>';
        else {
          html += `<${b.type}>`;
          lists.push(b.type);
        }
        html += `<li>${inline(b.text)}`;
        continue;
      }
      closeTo(0);
      if (b.type === 'h') html += `<h${b.level}${style(b)}>${inline(b.text)}</h${b.level}>`;
      else if (b.type === 'quote') html += `<blockquote><p>${inline(b.text)}</p></blockquote>`;
      else if (b.type === 'table') html += `<table><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c) || '<br>'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      else html += `<p${style(b)}>${inline(b.text) || '&nbsp;'}</p>`;
    }
    closeTo(0);
    return html;
  }

  // Depuis le document de l'éditeur (ou tout arbre de même forme).
  const name = (node) => (node.nodeName || '').toLowerCase();
  const children = (node) => Array.from(node.childNodes || []);
  const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'table']);

  // « rgb(176, 0, 32) » ou « #b00020 » : le nom de la couleur de la palette, s'il en est une.
  function nameOf(kind, css) {
    if (!css) return null;
    const rgb = css.match(/^rgb\((\d+), *(\d+), *(\d+)\)$/);
    const hex = rgb ? rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : css.replace('#', '');
    return Object.keys(PALETTE[kind]).find((k) => PALETTE[kind][k] === hex.toUpperCase()) || null;
  }
  const declared = (node, property) => (node.getAttribute?.('style') || '').match(new RegExp(`(?:^|;) *${property} *: *([^;]+?) *(?:;|$)`, 'i'))?.[1];

  // Les espaces restent hors des marques, et les marques ne franchissent pas un retour à la ligne.
  const wrap = (inner, before, after) => inner.split('\n')
    .map((line) => line.replace(/^(\s*)([\s\S]*?)(\s*)$/, (all, a, core, b) => (core ? `${a}${before}${core}${after}${b}` : all))).join('\n');

  function text(node) {
    if (node.nodeType === 3) return node.nodeValue.replace(/(?<!«)\u00a0(?![;:!?»%€])/g, ' ').replace(/[\r\n\t]+/g, ' ');
    if (node.nodeType !== 1) return '';
    if (name(node) === 'br') return '\n';
    let inner = children(node).filter((c) => !['ul', 'ol'].includes(name(c))).map(text).join('');
    for (const [kind, property] of [['c', 'color'], ['s', 'background-color'], ['t', 'font-size'], ['u', 'text-decoration']]) {
      const key = nameOf(kind, declared(node, property));
      if (key) inner = wrap(inner, `⟦${kind}=${key}|`, '⟧');
    }
    const mark = { strong: '**', b: '**', em: '__', i: '__' }[name(node)];
    return mark ? wrap(inner, mark, mark) : inner;
  }

  // Les marques ne franchissent pas un retour à la ligne.
  const linesOf = (node) => text(node).replace(/\n$/, '').split('\n').map((l) => l.trim());

  const paragraphMark = (node) => {
    const align = ALIGN[declared(node, 'text-align')] || '';
    const indent = Math.min(4, Math.max(0, Math.round(parseInt(declared(node, 'padding-left') || '0', 10) / 40)));
    return align || indent ? `⟦p=${align}:${indent}⟧` : '';
  };

  function fromDom(body) {
    const out = [];
    const items = (list, type, depth = 0) => {
      let n = 0;
      for (const li of children(list).filter((c) => name(c) === 'li')) {
        const value = linesOf(li).join(' ').trim();
        if (value) out.push(`${'  '.repeat(Math.min(3, depth))}${type === 'ol' ? `${Math.min(99, ++n)}. ` : '- '}${value}`);
        for (const sub of children(li).filter((c) => ['ul', 'ol'].includes(name(c)))) items(sub, name(sub), depth + 1);
      }
    };
    const walk = (node) => {
      const tag = name(node);
      if (tag === 'ul' || tag === 'ol') items(node, tag);
      else if (/^h[1-6]$/.test(tag)) out.push(`${'#'.repeat(Math.min(5, Math.max(2, Number(tag[1]))))} ${paragraphMark(node)}${linesOf(node).join(' ')}`);
      else if (tag === 'blockquote') {
        const parts = children(node).some((c) => BLOCKS.has(name(c))) ? children(node).filter((c) => c.nodeType === 1) : [node];
        for (const p of parts) for (const l of linesOf(p)) out.push(`> ${l}`);
      } else if (tag === 'table') {
        const rows = (n) => (name(n) === 'tr' ? [n] : children(n).flatMap(rows));
        for (const tr of rows(node)) out.push(`| ${children(tr).filter((c) => ['td', 'th'].includes(name(c))).map((c) => linesOf(c).join(' ').replace(/\|/g, '/')).join(' | ')} |`);
      } else if (children(node).some((c) => BLOCKS.has(name(c)))) children(node).forEach(walk);
      else {
        const mark = tag === 'p' ? paragraphMark(node) : '';
        out.push(...linesOf(node).map((l) => (l ? mark + l : l)));
      }
    };
    for (const node of children(body)) {
      if (node.nodeType === 3 && !node.nodeValue.trim()) continue;
      walk(node);
    }
    return out.join('\n').replace(/\n+$/, '');
  }

  const api = { runs, strip, blocks, toHtml, fromDom, PALETTE };
  if (typeof module === 'object') module.exports = api;
  else root.Markup = api;
})(this);
