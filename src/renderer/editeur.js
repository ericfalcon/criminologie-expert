'use strict';

// Les grands champs de rédaction deviennent des éditeurs. Le champ d'origine reste la valeur
// enregistrée : il reçoit le texte balisé (voir core/markup.js), jamais de HTML.
const EDITEUR = {
  base_url: '../../node_modules/tinymce',
  suffix: '.min',
  language: 'fr_FR',
  language_url: 'vendor/tinymce-fr_FR.js',
  menubar: false,
  branding: false,
  elementpath: false, // ce fil des balises n'est pas accessible
  promotion: false,
  plugins: 'lists table searchreplace wordcount charmap visualblocks visualchars nonbreaking insertdatetime quickbars help fullscreen autoresize',
  toolbar: 'undo redo | couper copier coller | blocks fontsize | bold italic underline forecolor backcolor | alignleft aligncenter alignright alignjustify | outdent indent bullist numlist blockquote | table charmap nonbreaking insertdatetime searchreplace | visualblocks visualchars fullscreen help',
  toolbar_mode: 'wrap',
  // La barre qui paraît sur un passage sélectionné ; pas d'insertion d'images ni de liens.
  quickbars_selection_toolbar: 'bold italic underline forecolor backcolor blocks',
  quickbars_insert_toolbar: false,
  quickbars_image_toolbar: false,
  insertdatetime_formats: ['%d/%m/%Y', '%H:%M', '%d/%m/%Y à %H:%M', '%A %d %B %Y'],
  block_formats: 'Normal=p; Titre 1=h2; Titre 2=h3; Titre 3=h4; Titre 4=h5',
  font_size_formats: 'Petit=10pt Normal=12pt Grand=14pt Énorme=18pt',
  // Seul ce que le rapport sait reprendre est permis.
  valid_elements: 'p[style],br,h2[style],h3[style],h4[style],h5[style],strong/b,em/i,span[style],ul,ol,li,blockquote,table,tbody,thead,tr,td,th',
  valid_styles: { span: 'color,background-color,font-size,text-decoration', p: 'text-align,padding-left', h2: 'text-align,padding-left', h3: 'text-align,padding-left', h4: 'text-align,padding-left', h5: 'text-align,padding-left' },
  // Les couleurs de la palette seulement : elles sont reprises dans Word, ODT et PDF.
  color_map_foreground: Object.entries(Markup.PALETTE.c).flatMap(([nom, code]) => [code, nom]),
  color_map_background: Object.entries(Markup.PALETTE.s).flatMap(([nom, code]) => [code, nom]),
  custom_colors: false,
  formats: { underline: { inline: 'span', styles: { textDecoration: 'underline' } }, strikethrough: { inline: 'span' } },
  // Le collage perd sa mise en forme : rien d'inconnu n'entre dans le document.
  paste_as_text: true,
  browser_spellcheck: true,
  help_accessibility: false, // sa mention d'aide n'existe qu'en anglais et chevauchait le compteur
  contextmenu: false,
  convert_urls: false,
  entity_encoding: 'raw',
  object_resizing: false,
  table_toolbar: 'tableinsertrowafter tableinsertcolafter tabledeleterow tabledeletecol tabledelete',
  table_appearance_options: false,
  min_height: 240,
  max_height: 640,
  content_style: 'body { font-family: system-ui, "Segoe UI", sans-serif; font-size: 12pt; line-height: 1.5; } table { border-collapse: collapse; } td, th { border: 1px solid #666; padding: 3px 6px; }',
};

const actif = () => {
  minuteur.saisie = Date.now();
  resetIdle();
};

// La barre d'outils n'accompagne que le champ où l'on écrit.
function replier(sauf) {
  for (const editor of window.tinymce?.get() || []) {
    const box = editor.getContainer();
    if (editor === sauf || !box?.classList.contains('actif')) continue;
    box.classList.remove('actif');
    editor.execCommand('mceAutoResize');
  }
}
function deplier(editor) {
  const box = editor.getContainer();
  const text = box.querySelector('iframe');
  const before = text.getBoundingClientRect().top;
  replier(editor);
  box.classList.add('actif');
  editor.execCommand('mceAutoResize');
  // Le texte reste sous la souris malgré la barre qui paraît au-dessus.
  window.scrollBy(0, text.getBoundingClientRect().top - before);
}
// On ne replie qu'après le clic : replier plus tôt déplacerait le bouton visé.
let appui = false;
document.addEventListener('pointerdown', () => { appui = true; }, true);
document.addEventListener('pointerup', () => { appui = false; }, true);
document.addEventListener('click', (e) => { if (!e.target.closest?.('.tox')) replier(); });
document.addEventListener('focusin', (e) => { if (!appui && !e.target.closest?.('.tox')) replier(); });

function enrichir(area) {
  area.dataset.editeur = 'oui';
  const label = area.closest('.champ')?.querySelector('label')?.textContent || 'Texte';
  let interne = false;
  window.tinymce.init({
    ...EDITEUR,
    target: area,
    // Les rubriques d'une trame sont plus basses : la page reste courte.
    min_height: area.name.startsWith('rubrique') || area.classList.contains('court') ? 150 : EDITEUR.min_height,
    iframe_aria_text: `${label}. Alt F10 pour la barre d’outils.`,
    setup: (editor) => {
      // Le presse-papiers passe par le logiciel : le navigateur ne laisse pas la page coller seule.
      for (const [key, icon, text, call] of [['couper', 'cut', 'Couper', 'edit:cut'], ['copier', 'copy', 'Copier', 'edit:copy'], ['coller', 'paste', 'Coller', 'edit:paste']]) {
        editor.ui.registry.addButton(key, { icon, tooltip: text, onAction: () => { editor.focus(); window.api.call(call); } });
      }
      editor.on('init', () => {
        // Le contenu est posé sans marquer le formulaire comme modifié.
        editor.setContent(Markup.toHtml(area.value));
        editor.undoManager.clear();
        editor.on('input change undo redo ExecCommand', (e) => {
          // Les commandes de consultation (loupe, plein écran…) ne modifient rien.
          if (e.type === 'execcommand' && !editor.undoManager.hasUndo()) return;
          const value = Markup.fromDom(editor.getBody());
          if (value === area.value) return;
          area.value = value;
          interne = true;
          area.dispatchEvent(new Event('input', { bubbles: true }));
          interne = false;
        });
        // Un paragraphe type inséré dans le champ s'affiche dans l'éditeur.
        area.addEventListener('input', () => { if (!interne) editor.setContent(Markup.toHtml(area.value)); });
      });
      // La saisie dans l'éditeur compte comme activité : ni verrouillage, ni temps arrêté.
      editor.on('keydown mousedown mousemove scroll wheel', actif);
      editor.on('focus', () => deplier(editor));
      editor.addShortcut('meta+l', 'Verrouiller l’écran', () => { quickLock(); });
    },
  });
}

new MutationObserver(() => {
  if (!window.tinymce) return;
  for (const editor of [...window.tinymce.get()]) {
    if (!editor.getElement().isConnected) editor.remove();
  }
  for (const area of document.querySelectorAll('textarea.large:not([data-editeur])')) enrichir(area);
}).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
