'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CHANNELS = [
  'session:state', 'session:create', 'session:open', 'session:lock', 'session:password', 'session:backup', 'session:restore',
  'data:list', 'data:get', 'data:save', 'data:remove', 'data:evaluate', 'data:demo', 'plan:get', 'plan:save', 'plan:reset', 'data:search', 'data:reviews', 'data:compare',
  'backup:state', 'backup:choose', 'backup:disable', 'report:pdf', 'session:verify', 'piece:choose', 'piece:match', 'journal:list', 'safety:state', 'safety:verify', 'safety:test-backup', 'safety:recovery-key', 'session:recover', 'pilot:overview', 'pilot:checklist', 'pilot:stage', 'mail:choose', 'mail:import', 'mail:draft', 'mail:sent', 'analyse:signals', 'analyse:synthesis', 'suivi:state', 'suivi:delay', 'note:transcribe', 'suivi:enable', 'suivi:add', 'classer:list', 'classer:apply', 'note:page', 'note:zone-text', 'edit:cut', 'edit:copy', 'edit:paste', 'note:list', 'note:add', 'note:remove', 'note:colors', 'note:set-colors', 'note:export', 'version:list', 'version:compare', 'version:forget', 'version:export', 'frozen:list', 'frozen:create', 'frozen:compare', 'frozen:forget', 'frozen:export', 'trace:state', 'trace:transmit', 'trace:export', 'dossier:export', 'dossier:checks', 'dossier:close', 'dossier:reopen', 'source:open', 'pseudo:suggest', 'pseudo:preview', 'pseudo:export', 'text:start', 'text:pending', 'text:get', 'text:retry', 'text:correct', 'chorus:lists', 'chorus:prestations', 'guide:open', 'guide:close', 'guide:data', 'guide:copy', 'reponse:generate', 'signature:choose', 'signature:remove', 'memoire:check', 'memoire:pdf', 'chrono:state', 'chrono:start', 'chrono:stop', 'data:touch', 'data:dashboard', 'piece:attach', 'piece:export', 'report:export',
];

async function invoke(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res.ok) throw new Error(res.error);
  return res.value;
}

contextBridge.exposeInMainWorld('api', {
  async call(channel, ...args) {
    if (!CHANNELS.includes(channel)) throw new Error('Action inconnue.');
    return invoke(channel, ...args);
  },
  // Avancement de la lecture des pièces.
  onText(listener) {
    ipcRenderer.on('text:changed', (event, piece) => listener(piece));
  },
  // Avancement du chiffrement d'un grand fichier.
  onImport(listener) {
    ipcRenderer.on('import:progress', (event, state) => listener(state));
  },
  // Fichiers glissés-déposés : les chemins sont tirés ici des fichiers réels, l'interface n'en fournit aucun.
  importDropped(missionId, files) {
    const paths = Array.from(files, (file) => webUtils.getPathForFile(file)).filter(Boolean);
    return invoke('piece:import', missionId, paths);
  },
  mailDropped(missionId, files) {
    const paths = Array.from(files, (file) => webUtils.getPathForFile(file)).filter(Boolean);
    return invoke('mail:preview', missionId, paths);
  },
});
