'use strict';

// Les mêmes documents que pour Word, au format OpenDocument (LibreOffice, OpenOffice).
const JSZip = require('jszip');
const markup = require('./markup');

const esc = (s) => String(s ?? '')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Espaces multiples, tabulations et retours à la ligne ont leurs propres éléments.
const inline = (s) => esc(s).replace(/\n/g, '<text:line-break/>').replace(/\t/g, '<text:tab/>').replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`);

const COLORS = Object.values(markup.PALETTE.c);
const MARKERS = Object.values(markup.PALETTE.s);
const wrapped = (style, body) => `<text:span text:style-name="${style}">${body}</text:span>`;

const span = (r, italics) => {
  const style = r.bold && (r.italics || italics) ? 'GrasItalique' : r.bold ? 'Gras' : r.italics || italics ? 'Italique' : '';
  let out = style ? wrapped(style, inline(r.text)) : inline(r.text);
  if (r.underline) out = wrapped('Souligne', out);
  if (r.size) out = wrapped(`T${parseInt(r.size, 10)}`, out);
  if (r.color) out = wrapped(`C${r.color}`, out);
  return r.highlight ? wrapped(`S${r.highlight}`, out) : out;
};
const content = (b) => (b.runs || [{ text: b.text }]).map((r) => span(r, b.italics)).join('');
const p = (body, style = 'Standard') => `<text:p text:style-name="${style}">${body}</text:p>`;
// Alignement et retrait : un style par combinaison, dérivé du style de base.
const ALIGNMENTS = { '': '', centre: 'center', droite: 'end', justifie: 'justify' };
const placedName = (b, base) => (b.align || b.indent ? `${base}_${b.align || ''}_${b.indent || 0}` : base);

const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.2"';

const paragraph = (name, text = '', para = '', parent = 'Standard', extra = '') => `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}"${extra}>${para ? `<style:paragraph-properties ${para}/>` : ''}${text ? `<style:text-properties ${text}/>` : ''}</style:style>`;
const character = (name, props) => `<style:style style:name="${name}" style:family="text"><style:text-properties ${props}/></style:style>`;
const BORDER = 'fo:border="0.75pt solid #111111" fo:padding="4pt"';

const styles = (report) => `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${NS}>
<office:styles>
<style:default-style style:family="paragraph"><style:text-properties style:font-name="Calibri" fo:font-family="Calibri" fo:font-size="11pt" fo:language="fr" fo:country="FR"/></style:default-style>
${paragraph('Standard', '', 'fo:margin-bottom="4pt"', '')}
${paragraph('Titre', 'fo:font-size="18pt" fo:font-weight="bold"', 'fo:text-align="center" fo:margin-bottom="10pt"', 'Standard', ' style:class="chapter"')}
${[1, 2, 3, 4, 5, 6].map((n) => paragraph(`Heading_20_${n}`, `fo:font-size="${[14, 12, 11, 11, 11, 11][n - 1]}pt" fo:font-weight="bold"`, 'fo:margin-top="12pt" fo:margin-bottom="6pt" fo:keep-with-next="always"', 'Standard', ` style:display-name="Heading ${n}" style:default-outline-level="${n}"`)).join('')}
${paragraph('Droite', '', 'fo:text-align="end" fo:margin-bottom="0pt"')}
${paragraph('Centre', '', 'fo:text-align="center"')}
${paragraph('Bandeau', 'fo:font-weight="bold"', `fo:text-align="center" fo:margin-bottom="10pt" ${BORDER}`)}
${paragraph('Cadre', '', `fo:margin-top="18pt" fo:margin-bottom="60pt" ${BORDER}`)}
${paragraph('Signature', '', 'fo:margin-top="30pt"')}
${paragraph('Entete', 'fo:font-size="9pt"', 'fo:text-align="end"')}
${paragraph('Pied', 'fo:font-size="9pt"', 'fo:text-align="center"')}
${paragraph('Cellule', '', 'fo:margin-bottom="0pt"')}
${paragraph('CelluleTitre', 'fo:font-weight="bold"', 'fo:margin-bottom="0pt"')}
${['Standard', 1, 2, 3, 4, 5, 6].flatMap((base) => Object.entries(ALIGNMENTS).flatMap(([a, css]) => [0, 1, 2, 3, 4].filter((n) => a || n).map((n) => {
  const parent = base === 'Standard' ? base : `Heading_20_${base}`;
  return paragraph(`${parent}_${a}_${n}`, '', `${css ? `fo:text-align="${css}" ` : ''}fo:margin-left="${n * 0.5}in"`, parent);
}))).join('')}
${[10, 14, 18].map((n) => character(`T${n}`, `fo:font-size="${n}pt"`)).join('')}
${character('Souligne', 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"')}
${character('Gras', 'fo:font-weight="bold"')}
${character('Italique', 'fo:font-style="italic"')}
${character('GrasItalique', 'fo:font-weight="bold" fo:font-style="italic"')}
${COLORS.map((c) => character(`C${c}`, `fo:color="#${c}"`)).join('')}${MARKERS.map((c) => character(`S${c}`, `fo:background-color="#${c}"`)).join('')}
<text:list-style style:name="Puces">${[1, 2, 3, 4].map((n) => `<text:list-level-style-bullet text:level="${n}" text:bullet-char="•"><style:list-level-properties text:space-before="${n * 0.25}in" text:min-label-width="0.2in"/></text:list-level-style-bullet>`).join('')}</text:list-style>
</office:styles>
<office:automatic-styles><style:page-layout style:name="A4"><style:page-layout-properties fo:page-width="210mm" fo:page-height="297mm" fo:margin="20mm"/><style:header-style/><style:footer-style/></style:page-layout></office:automatic-styles>
<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="A4">${report.header ? `<style:header>${p(inline(report.header), 'Entete')}</style:header>` : ''}<style:footer>${p(`${inline(report.footer)} – page <text:page-number text:select-page="current">1</text:page-number>`, 'Pied')}</style:footer></style:master-page></office:master-styles>
</office:document-styles>`;

const size = (bytes, maxWidth, maxHeight, width, height) => {
  const scale = Math.min(1, maxWidth / (width || 1), maxHeight / (height || 1));
  return { width: ((width || 1) * scale / 96).toFixed(2), height: ((height || 1) * scale / 96).toFixed(2) };
};

function body(report, pictures) {
  const image = (data, type, alt, { width, height }) => {
    const name = `Pictures/image${pictures.length + 1}.${type}`;
    pictures.push({ name, data, type: `image/${type === 'jpg' ? 'jpeg' : type}` });
    return p(`<draw:frame draw:name="image${pictures.length}" text:anchor-type="as-char" svg:width="${width}in" svg:height="${height}in"><draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/><svg:title>${esc(alt)}</svg:title></draw:frame>`);
  };
  const out = [];
  let items = [];
  let tables = 0;
  const flush = () => {
    if (items.length) out.push(`<text:list text:style-name="Puces">${items.join('')}</text:list>`);
    items = [];
  };
  for (const b of report.blocks) {
    if (b.kind === 'bullet') {
      let item = p(content(b));
      for (let i = 0; i < (b.depth || 0); i++) item = `<text:list><text:list-item>${item}</text:list-item></text:list>`;
      items.push(`<text:list-item>${item}</text:list-item>`);
      continue;
    }
    flush();
    if (b.kind === 'letterhead') out.push(p(inline(b.text), 'Droite'));
    else if (b.kind === 'title') out.push(p(inline(b.text), 'Titre'));
    else if (b.kind === 'heading') out.push(`<text:h text:style-name="${placedName(b, `Heading_20_${b.level}`)}" text:outline-level="${b.level}">${inline(b.text)}</text:h>`);
    else if (b.kind === 'text') out.push(p(content(b), placedName(b, 'Standard')));
    else if (b.kind === 'field') out.push(p(`<text:span text:style-name="Gras">${inline(b.label)} : </text:span>${inline(b.text)}`));
    else if (b.kind === 'band') out.push(p(inline(b.text), 'Bandeau'));
    else if (b.kind === 'box') out.push(p(inline(b.text), 'Cadre'));
    else if (b.kind === 'table') {
      const row = (cells, style) => `<table:table-row>${cells.map((c) => `<table:table-cell table:style-name="Case" office:value-type="string">${p(inline(c), style)}</table:table-cell>`).join('')}</table:table-row>`;
      out.push(`<table:table table:name="Tableau${++tables}"><table:table-column table:number-columns-repeated="${Math.max(1, b.head.length)}"/><table:table-header-rows>${row(b.head, 'CelluleTitre')}</table:table-header-rows>${b.rows.map((r) => row(r, 'Cellule')).join('')}</table:table>`);
    } else if (b.kind === 'image') out.push(image(b.data, b.type, b.alt, size(b.data, 560, 420, b.width, b.height)));
    else if (b.kind === 'signature') {
      out.push(p(inline(`Fait à ${b.place || '____________'}, le ${b.date || '____________'}`), 'Signature'));
      out.push(p(inline(`Signature et cachet${b.signer ? ` ${b.signer}` : ''} :`)));
      if (b.image) out.push(image(b.image, 'png', 'Signature de l’expert', size(b.image, 220, 110, b.image.readUInt32BE(16), b.image.readUInt32BE(20))));
    } else throw new Error(`Bloc inconnu : ${b.kind}`);
  }
  flush();
  return out.join('\n');
}

async function toBuffer(report) {
  const pictures = [];
  const text = body(report, pictures);
  const zip = new JSZip();
  const MIME = 'application/vnd.oasis.opendocument.text';
  // Exigé par le format : en premier et sans compression.
  zip.file('mimetype', MIME, { compression: 'STORE' });
  zip.file('content.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${NS}><office:automatic-styles><style:style style:name="Case" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #555555" fo:padding="3pt"/></style:style></office:automatic-styles><office:body><office:text>${text}</office:text></office:body></office:document-content>`);
  zip.file('styles.xml', styles(report));
  zip.file('meta.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta ${NS}><office:meta><dc:title>${esc(report.title)}</dc:title><dc:language>fr-FR</dc:language></office:meta></office:document-meta>`);
  for (const picture of pictures) zip.file(picture.name, picture.data);
  const entry = (path, type) => `<manifest:file-entry manifest:full-path="${path}" manifest:media-type="${type}"/>`;
  zip.file('META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">${[['/', MIME], ['content.xml', 'text/xml'], ['styles.xml', 'text/xml'], ['meta.xml', 'text/xml'], ...pictures.map((x) => [x.name, x.type])].map(([a, b]) => entry(a, b)).join('')}</manifest:manifest>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { toBuffer };
