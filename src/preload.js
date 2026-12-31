'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = [
  'session:state', 'session:create', 'session:open', 'session:lock', 'session:password', 'session:backup', 'session:restore',
  'data:list', 'data:get', 'data:save', 'data:remove', 'data:evaluate', 'data:demo', 'plan:get', 'plan:save', 'plan:reset', 'data:search', 'data:reviews', 'data:compare',
  'backup:state', 'backup:choose', 'backup:disable', 'report:pdf', 'piece:attach', 'piece:export', 'report:export',
];

contextBridge.exposeInMainWorld('api', {
  async call(channel, ...args) {
    if (!CHANNELS.includes(channel)) throw new Error('Action inconnue.');
    const res = await ipcRenderer.invoke(channel, ...args);
    if (!res.ok) throw new Error(res.error);
    return res.value;
  },
});
