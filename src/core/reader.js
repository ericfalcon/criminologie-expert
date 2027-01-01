'use strict';

// Processus séparé : la lecture des fichiers reçus de tiers ne bloque pas l'application,
// et un fichier qui la fait planter ne l'emporte pas avec lui.
const { extract } = require('./extract');

process.parentPort.on('message', async ({ data: job }) => {
  const send = (message) => process.parentPort.postMessage({ id: job.id, ...message });
  try {
    const supported = await extract(Buffer.from(job.data), job.name, (page) => send({ page }), job.from, job.force);
    send({ done: true, supported });
  } catch (err) {
    send({ error: err.message });
  }
});
