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
  toolbar: 'undo redo | blocks | bold italic forecolor backcolor | bullist numlist blockquote | table charmap nonbreaking insertdatetime searchreplace | visualblocks visualchars fullscreen help',
  toolbar_mode: 'wrap',
  // La barre qui paraît sur un passage sélectionné ; pas d'insertion d'images ni de liens.
  quickbars_selection_toolbar: 'bold italic forecolor backcolor blocks',
  quickbars_insert_toolbar: false,
  quickbars_image_toolbar: false,
  insertdatetime_formats: ['%d/%m/%Y', '%H:%M', '%d/%m/%Y à %H:%M', '%A %d %B %Y'],
  block_formats: 'Normal=p; Titre 1=h2; Titre 2=h3; Titre 3=h4; Titre 4=h5',
  // Seul ce que le rapport sait reprendre est permis.
  valid_elements: 'p,br,h2,h3,h4,h5,strong/b,em/i,span[style],ul,ol,li,blockquote,table,tbody,thead,tr,td,th',
  valid_styles: { span: 'color,background-color' },
  // Les couleurs de la palette seulement : elles sont reprises dans Word, ODT et PDF.
  color_map_foreground: Object.entries(Markup.PALETTE.c).flatMap(([nom, code]) => [code, nom]),
  color_map_background: Object.entries(Markup.PALETTE.s).flatMap(([nom, code]) => [code, nom]),
  custom_colors: false,
  formats: { underline: { inline: 'span' }, strikethrough: { inline: 'span' } },
  // Le collage perd sa mise en forme : rien d'inconnu n'entre dans le document.
  paste_as_text: true,
  browser_spellcheck: true,
  contextmenu: false,
  convert_urls: false,
  entity_encoding: 'raw',
  object_resizing: false,
  table_toolbar: 'tableinsertrowafter tableinsertcolafter tabledeleterow tabledeletecol tabledelete',
  table_appearance_options: false,
  min_height: 240,
  max_height: 640,
  content_style: 'body { font-family: system-ui, "Segoe UI", sans-serif; font-size: 15px; line-height: 1.5; } table { border-collapse: collapse; } td, th { border: 1px solid #666; padding: 3px 6px; }',
};

const actif = () => {
  minuteur.saisie = Date.now();
  resetIdle();
};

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
