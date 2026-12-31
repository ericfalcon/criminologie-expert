'use strict';

// Fabrique le dossier d'essai : des pièces entièrement fictives et le guide remis aux testeurs.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { Document, Packer, Paragraph, HeadingLevel } = require('docx');

const OUT = path.join(__dirname, '..', 'essai');
const PIECES = path.join(OUT, 'pieces');
const FICTIF = 'DOCUMENT FICTIF — ESSAI D’UN LOGICIEL';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const paras = (list) => list.map((p) => `<p>${esc(p)}</p>`).join('');

const sheet = (title, body, extra = '') => `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: 794px; height: 1123px; font: 16px/1.55 "Liberation Serif", "Times New Roman", serif; color: #1b1b1b; background: #fff; position: relative; overflow: hidden; }
  main { padding: 70px 80px; }
  h1 { font-size: 19px; text-align: center; text-transform: uppercase; }
  .fictif { text-align: center; font: bold 13px sans-serif; letter-spacing: 1px; border: 2px solid #1b1b1b; padding: 4px; }
  .tampon { position: absolute; right: 70px; bottom: 150px; transform: rotate(-14deg); border: 4px double #2a3f8f; color: #2a3f8f; opacity: .65; font: bold 18px sans-serif; padding: 10px 16px; text-align: center; }
  .marge { position: absolute; left: 90px; bottom: 70px; font: 20px "Comic Sans MS", "DejaVu Serif", cursive; font-style: italic; color: #23358a; transform: rotate(-3deg); }
</style><main><div class="fictif">${FICTIF}</div><h1>${esc(title)}</h1>${body}</main>${extra}`;

const stamp = (text) => `<div class="tampon">${esc(text)}<br>PIÈCE FICTIVE</div>`;

const ORDONNANCE = sheet('Ordonnance de commission d’expert', paras([
  'Tribunal judiciaire de Valombre (juridiction imaginaire) – Cabinet de Mme Claire Aubertin, juge d’instruction.',
  'Numéro de parquet : 26 075 000 123. Numéro d’instruction : JI CAB2 26/45.',
  'Date de l’ordonnance : 2 avril 2026.',
  'Mis en cause : M. Noé VARLET, né le 8 septembre 1994. Partie civile : Mme Sandrine OBRY.',
  'Commettons en qualité d’expert en criminologie le professionnel soussigné, avec pour mission :',
  '1. Décrire le contexte relationnel entre M. Varlet et Mme Obry avant les faits du 14 mars 2026.',
  '2. Analyser les conditions du passage à l’acte allégué et les facteurs de protection.',
  '3. Apprécier les éléments susceptibles de favoriser ou de prévenir une réitération.',
  'Le rapport sera déposé avant le 30 juin 2026.',
]), stamp('CABINET 2'));

const AUDITIONS = [
  ['P2-audition-Lantier.pdf', 'Audition de M. Hervé LANTIER', 'Voisin', 1.3, [
    'Le 15 mars 2026. M. Hervé Lantier, retraité, demeurant au 4 rue des Tanneurs à Valombre. Téléphone : 06 39 98 12 34.',
    'Hier soir, vers 22 h 10, je fermais mes volets. J’ai vu M. Varlet et Mme Obry devant la boulangerie, en face de chez moi.',
    'Ils parlaient fort. J’ai entendu Mme Obry dire : « Laisse-moi tranquille, c’est fini. »',
    'M. Varlet l’a saisie par le bras puis l’a poussée contre la vitrine. Je n’ai pas vu de coup porté au visage.',
    'Il est parti à pied en direction de la gare. Je les connais de vue depuis environ deux ans.',
  ], 'lu et approuvé'],
  ['P3-audition-Ferrand.pdf', 'Audition de Mme Nadia FERRAND', 'Amie de la partie civile', -1.7, [
    'Le 17 mars 2026. Mme Nadia Ferrand, infirmière, amie de Mme Obry depuis le lycée.',
    'Le 14 mars, vers 21 h 40, Sandrine m’a appelée. Elle m’a dit que Noé l’attendait dans la cour de son immeuble.',
    'Pendant l’appel, j’ai entendu un bruit sec et Sandrine a crié qu’il venait de la gifler. Puis la communication a coupé.',
    'Depuis leur séparation en janvier, il lui envoyait de nombreux messages, surtout la nuit. Elle avait peur de rentrer seule.',
    'Elle n’avait pas déposé de plainte auparavant.',
  ], 'signé ce jour'],
  ['P4-audition-Varlet.pdf', 'Audition de M. Noé VARLET', 'Mis en cause', 2.1, [
    'Le 18 mars 2026. M. Noé Varlet, né le 8 septembre 1994, cariste.',
    'Je suis arrivé devant la boulangerie vers 22 h 30, pas avant. Je voulais récupérer des affaires à moi.',
    'On s’est disputés. Je l’ai tenue par le bras pour qu’elle m’écoute, mais je ne l’ai ni giflée ni poussée.',
    'Je traversais une mauvaise période : j’ai perdu mon poste en février et je buvais le soir.',
    'J’ai commencé à voir un médecin en mars. Ma sœur m’héberge depuis.',
  ], 'je maintiens mes déclarations'],
];

const PHOTO = sheet('Attestation', paras([
  'Je soussignée Lucie VARLET, sœur de Noé Varlet, atteste l’héberger depuis le 20 mars 2026.',
  'Il se rend à ses rendez-vous médicaux et a repris une mission d’intérim le 30 mars.',
  'Le soir du 14 mars, il a quitté mon domicile aux environs de 22 heures.',
  'Fait à Valombre, le 25 mars 2026.',
]), '<div class="marge">Lucie Varlet</div>');

// Une page « numérisée » : légèrement de travers, grisée et bruitée.
async function scan(page, html, angle, jpeg) {
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.setContent(html);
  const clean = await page.screenshot();
  await page.setContent(`<style>body{margin:0;background:#c9c7c2}img{width:794px;height:1123px;transform:rotate(${angle}deg) scale(.97);filter:grayscale(.55) contrast(.92) brightness(.97) blur(.35px)}
    svg{position:fixed;inset:0;opacity:.13}</style><img src="data:image/png;base64,${clean.toString('base64')}">
    <svg width="794" height="1123"><filter id="n"><feTurbulence baseFrequency=".8" numOctaves="2" seed="7"/></filter><rect width="794" height="1123" filter="url(#n)"/></svg>`);
  return page.screenshot({ type: 'jpeg', quality: jpeg });
}

async function main() {
  fs.mkdirSync(PIECES, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  const pdf = (target, html) => page.setContent(html).then(() => page.pdf({ path: target, format: 'A4', printBackground: true }));

  await pdf(path.join(PIECES, 'P1-ordonnance.pdf'), ORDONNANCE);
  for (const [file, title, role, angle, text, note] of AUDITIONS) {
    const html = sheet(title, `<p><em>Qualité : ${esc(role)}</em></p>${paras(text)}`, `${stamp('VALOMBRE')}<div class="marge">${esc(note)}</div>`);
    const image = await scan(page, html, angle, 68);
    await pdf(path.join(PIECES, file), `<style>body{margin:0}img{width:210mm;height:296mm;display:block}</style><img src="data:image/jpeg;base64,${image.toString('base64')}">`);
  }
  fs.writeFileSync(path.join(PIECES, 'P5-attestation-photo.jpg'), await scan(page, PHOTO, -3.2, 60));

  const note = new Document({ sections: [{ children: [
    new Paragraph({ text: FICTIF }),
    new Paragraph({ text: 'Certificat médical', heading: HeadingLevel.HEADING_1 }),
    ...[
      'Dr Paul Mercier (médecin imaginaire), le 15 mars 2026.',
      'Je certifie avoir examiné ce jour Mme Sandrine Obry. Je constate un hématome au bras gauche et une rougeur de la joue droite.',
      'La patiente rapporte des troubles du sommeil et une peur de sortir. Incapacité totale de travail évaluée à 3 jours.',
    ].map((t) => new Paragraph(t)),
  ] }] });
  fs.writeFileSync(path.join(PIECES, 'P6-certificat-medical.docx'), await Packer.toBuffer(note));

  // Le guide : le même texte que GUIDE.md, mis en page pour l'impression.
  const lines = fs.readFileSync(path.join(OUT, 'GUIDE.md'), 'utf8').split('\n');
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  let body = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const title = /^(#+) (.*)/.exec(l);
    if (title) body += `<h${title[1].length}>${inline(title[2])}</h${title[1].length}>`;
    else if (l.startsWith('|')) {
      const rows = [];
      while (lines[i]?.startsWith('|')) rows.push(lines[i++].split('|').slice(1, -1).map((c) => c.trim()));
      i--;
      body += `<table>${rows.filter((r) => !r.every((c) => /^-+$/.test(c))).map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`;
    } else if (/^(\d+\.|-) /.test(l)) body += `<p class="item">${inline(l.startsWith('- ') ? `• ${l.slice(2)}` : l)}</p>`;
    else if (l) body += `<p>${inline(l)}</p>`;
  }
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>body{font:11pt/1.45 "Liberation Sans",Arial,sans-serif;color:#111}h1{font-size:17pt}h2{font-size:13pt;margin-top:1.4em;break-after:avoid}
    .item{margin:.3em 0 .3em 1.2em;text-indent:-1em}table{border-collapse:collapse;width:100%}td{border:1px solid #777;padding:6px;vertical-align:top}tr{break-inside:avoid;height:20mm}tr:first-child{height:auto}td:first-child{width:45%}</style>${body}`);
  await page.pdf({ path: path.join(OUT, 'Guide-d-essai.pdf'), format: 'A4', margin: { top: '18mm', bottom: '18mm', left: '18mm', right: '18mm' } });
  await browser.close();
}

main().catch((err) => { console.error(err); process.exit(1); });
