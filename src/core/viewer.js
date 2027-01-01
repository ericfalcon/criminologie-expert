'use strict';

// Processus séparé qui dessine les pages à la demande : un fichier reçu d'un tiers ne peut ni
// bloquer l'application ni l'emporter en plantant.
const { render, readZone } = require('./extract');
const vault = require('./vault');

const port = process.parentPort;
const post = (message) => (port ? port.postMessage(message) : process.send(message));

async function receive(job) {
  try {
    const input = job.coffre ? vault.source(job.coffre.file, job.coffre.key, job.coffre.size) : Buffer.from(job.data);
    post({ ticket: job.ticket, page: job.zone ? await readZone(input, job.page, job.zone) : await render(input, job.page) });
  } catch (err) {
    post({ ticket: job.ticket, error: err.message });
  }
}

if (port) port.on('message', ({ data }) => receive(data));
else {
  process.on('message', receive);
  process.on('disconnect', () => process.exit(0));
}
