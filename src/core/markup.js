'use strict';

// Mise en forme des textes rédigés, écrite en texte simple : la recherche, la comparaison de
// versions et la pseudonymisation restent possibles, et aucun HTML n'est conservé.
//   ## Titre    ### Sous-titre    - puce    1. numéro    > citation    | cellule | cellule |
//   **gras**    __italique__
(function (root) {
  const INLINE = /\*\*(?=\S)(.*?[^\s*])\*\*|__(?=[^_\s])(.*?[^_\s])__/;

  // Découpe une ligne en fragments { text, bold, italics }.
  function runs(text, style = {}) {
    const found = String(text).match(INLINE);
    if (!found) return text ? [{ text: String(text), ...style }] : [];
    const inner = found[1] !== undefined ? { ...style, bold: true } : { ...style, italics: true };
    return [...runs(text.slice(0, found.index), style), ...runs(found[1] ?? found[2], inner), ...runs(text.slice(found.index + found[0].length), style)];
  }

  const strip = (text) => runs(String(text ?? '')).map((r) => r.text).join('');

  function blocks(text) {
    const out = [];
    for (const line of String(text ?? '').split(/\r?\n/)) {
      let m;
      if ((m = line.match(/^(#{2,3}) (.*)$/))) out.push({ type: 'h', level: m[1].length, text: m[2] });
      else if ((m = line.match(/^- (.*)$/))) out.push({ type: 'ul', text: m[1] });
      else if ((m = line.match(/^([1-9]\d?)\. (.*)$/))) out.push({ type: 'ol', number: Number(m[1]), text: m[2] });
      else if ((m = line.match(/^> ?(.*)$/))) out.push({ type: 'quote', text: m[1] });
      else if (/^\|.*\|$/.test(line)) {
        const cells = line.slice(1, -1).split('|').map((c) => c.trim());
        const last = out[out.length - 1];
        if (last?.type === 'table') last.rows.push(cells);
        else out.push({ type: 'table', rows: [cells] });
      } else out.push({ type: 'p', text: line });
    }
    return out;
  }

  const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const inline = (text) => runs(text).map((r) => {
    let html = escape(r.text);
    if (r.italics) html = `<em>${html}</em>`;
    return r.bold ? `<strong>${html}</strong>` : html;
  }).join('');

  // Pour l'éditeur : tout est échappé, seules les balises écrites ici existent.
  function toHtml(text) {
    if (!text) return '';
    let html = '';
    let list = '';
    const close = (next) => {
      if (list && list !== next) html += `</${list}>`;
      if (next && list !== next) html += `<${next}>`;
      list = next;
    };
    for (const b of blocks(text)) {
      const isList = b.type === 'ul' || b.type === 'ol';
      close(isList ? b.type : '');
      if (isList) html += `<li>${inline(b.text)}</li>`;
      else if (b.type === 'h') html += `<h${b.level}>${inline(b.text)}</h${b.level}>`;
      else if (b.type === 'quote') html += `<blockquote><p>${inline(b.text)}</p></blockquote>`;
      else if (b.type === 'table') html += `<table><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c) || '<br>'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      else html += `<p>${inline(b.text) || '&nbsp;'}</p>`;
    }
    close('');
    return html;
  }

  // Depuis le document de l'éditeur (ou tout arbre de même forme).
  const name = (node) => (node.nodeName || '').toLowerCase();
  const children = (node) => Array.from(node.childNodes || []);
  const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'table']);

  function text(node) {
    if (node.nodeType === 3) return node.nodeValue.replace(/\u00a0/g, ' ').replace(/[\r\n\t]+/g, ' ');
    if (node.nodeType !== 1) return '';
    if (name(node) === 'br') return '\n';
    const inner = children(node).filter((c) => !['ul', 'ol'].includes(name(c))).map(text).join('');
    const mark = { strong: '**', b: '**', em: '__', i: '__' }[name(node)];
    if (!mark || !inner.trim()) return inner;
    // Les espaces restent hors des marques, sinon elles ne seraient pas reconnues.
    return inner.replace(/^(\s*)([\s\S]*?)(\s*)$/, (all, before, core, after) => `${before}${mark}${core}${mark}${after}`);
  }

  // Les marques ne franchissent pas un retour à la ligne.
  const linesOf = (node) => text(node).replace(/\n$/, '').split('\n').map((l) => l.trim());

  function fromDom(body) {
    const out = [];
    const items = (list, type) => {
      let n = 0;
      for (const li of children(list).filter((c) => name(c) === 'li')) {
        const value = linesOf(li).join(' ').trim();
        if (value) out.push(`${type === 'ol' ? `${Math.min(99, ++n)}. ` : '- '}${value}`);
        for (const sub of children(li).filter((c) => ['ul', 'ol'].includes(name(c)))) items(sub, name(sub));
      }
    };
    const walk = (node) => {
      const tag = name(node);
      if (tag === 'ul' || tag === 'ol') items(node, tag);
      else if (/^h[1-6]$/.test(tag)) out.push(`${tag <= 'h2' ? '##' : '###'} ${linesOf(node).join(' ')}`);
      else if (tag === 'blockquote') {
        const parts = children(node).some((c) => BLOCKS.has(name(c))) ? children(node).filter((c) => c.nodeType === 1) : [node];
        for (const p of parts) for (const l of linesOf(p)) out.push(`> ${l}`);
      } else if (tag === 'table') {
        const rows = (n) => (name(n) === 'tr' ? [n] : children(n).flatMap(rows));
        for (const tr of rows(node)) out.push(`| ${children(tr).filter((c) => ['td', 'th'].includes(name(c))).map((c) => linesOf(c).join(' ').replace(/\|/g, '/')).join(' | ')} |`);
      } else if (children(node).some((c) => BLOCKS.has(name(c)))) children(node).forEach(walk);
      else out.push(...linesOf(node));
    };
    for (const node of children(body)) {
      if (node.nodeType === 3 && !node.nodeValue.trim()) continue;
      walk(node);
    }
    return out.join('\n').replace(/\n+$/, '');
  }

  const api = { runs, strip, blocks, toHtml, fromDom };
  if (typeof module === 'object') module.exports = api;
  else root.Markup = api;
})(this);
