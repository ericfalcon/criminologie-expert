'use strict';

// Écoute et visionnage d'une pièce dans le logiciel, avec repères horodatés et transcription.
const ENREGISTREMENT = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|mp4|m4v|webm|mov|mkv)$/i;
const VIDEO = /\.(mp4|m4v|webm|mov|mkv)$/i;
const horaire = (s) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function showPlayer(missionId, pieceId) {
  const [piece, notes] = await Promise.all([call('data:get', 'piece', pieceId), call('note:list', pieceId)]);
  const name = [piece.cote, piece.titre].filter(Boolean).join(' – ');
  const media = h(VIDEO.test(piece.fichier_nom) ? 'video' : 'audio', { controls: true, preload: 'metadata', src: `piece://media/${pieceId}`, 'aria-label': name });
  const position = h('p', { class: 'muted' }, 'Position : 00:00');
  media.addEventListener('timeupdate', () => { position.textContent = `Position : ${horaire(media.currentTime)}`; });
  const problem = h('p', { class: 'late', role: 'alert' });
  media.addEventListener('error', () => { problem.textContent = 'Ce format n’est pas lu par le lecteur intégré (codec inconnu). Exportez la pièce pour l’ouvrir avec un autre lecteur.'; });

  const jump = (delta) => { media.currentTime = Math.max(0, media.currentTime + delta); };
  const speed = h('select', {}, ['0.5', '0.75', '1', '1.25', '1.5', '2'].map((v) => h('option', { value: v }, `× ${v.replace('.', ',')}`)));
  speed.value = '1';
  speed.addEventListener('change', () => { media.playbackRate = Number(speed.value); });

  const comment = h('input', { type: 'text' });
  const marks = notes.filter((n) => n.genre === 'Repère' && !n.ancienne);
  const transcript = h('textarea', { name: 'transcription', class: 'large' });
  transcript.value = piece.transcription || '';
  const editor = h('form', { class: 'card', oninput: () => edited.add(editor) },
    h('div', { class: 'champ' }, h('label', {}, 'Transcription et notes d’écoute'), transcript),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, 'Enregistrer la transcription'),
      button(`Insérer la position dans le texte`, async () => {
        const ed = window.tinymce.get().find((x) => x.getElement() === transcript);
        if (!ed) return;
        ed.insertContent(`[${horaire(media.currentTime)}] `);
        ed.focus();
      })));
  editor.addEventListener('submit', guard(async () => {
    await call('note:transcribe', pieceId, transcript.value);
    edited.delete(editor);
    toast('Transcription enregistrée : elle est cherchable.');
  }));

  // L'enregistrement et ses repères d'un côté, la transcription de l'autre.
  ecranDossier(missionId, 'Entretiens', h('div', { class: 'titre-lecture' }, button('Retour aux pièces', async () => { if (leave()) await showMission(missionId, 'pieces'); }, 'retour'), h('h1', {}, name)),
    h('div', { class: 'ecoute' }, h('div', {}, h('div', { class: 'card lecteur' }, media, problem, position,
      h('div', { class: 'row' },
        button('Reculer de 5 s', async () => jump(-5)),
        button('Lecture ou pause', async () => { if (media.paused) await media.play(); else media.pause(); }, 'primary'),
        button('Avancer de 5 s', async () => jump(5)),
        h('label', {}, 'Vitesse', speed)),
      h('div', { class: 'row' },
        h('label', { class: 'grow' }, 'Commentaire du repère', comment),
        button('Poser un repère', async () => {
          if (!leave()) return;
          await call('note:add', pieceId, { page: Math.floor(media.currentTime), genre: 'Repère', commentaire: comment.value });
          const at = media.currentTime;
          await showPlayer(missionId, pieceId);
          document.querySelector('audio, video').currentTime = at;
          toast('Repère posé.');
        }))),
    h('h2', {}, `Repères (${marks.length})`),
    marks.length ? marks.map((n) => h('div', { class: 'card row' },
      h('div', { class: 'grow' }, h('strong', {}, horaire(n.page)), n.commentaire && ` · ${n.commentaire}`),
      button(`Aller à ${horaire(n.page)}`, async () => { media.currentTime = n.page; await media.play().catch(() => {}); }),
      button('Supprimer', async () => {
        if (!window.confirm('Supprimer ce repère ?') || !leave()) return;
        await call('note:remove', n.id);
        await showPlayer(missionId, pieceId);
      }, 'danger'))) : h('p', { class: 'vide' }, 'Aucun repère.')),
    editor));
}
