'use strict';

// Processus séparé : la lecture des fichiers reçus de tiers ne bloque pas l'application,
// et un fichier qui la fait planter ne l'emporte pas avec lui.
// Lancé par Electron, ou par Node seul pour les très gros PDF.
const { extract } = require('./extract');
const vault = require('./vault');

const port = process.parentPort;
const post = (message) => (port ? port.postMessage(message) : process.send(message));
// Pas plus de quelques pages d'avance sur leur enregistrement.
let pending = 0;
let resume = null;

async function run(job) {
  const send = (message) => post({ id: job.id, ...message });
  try {
    const input = job.coffre ? vault.source(job.coffre.file, job.coffre.key, job.coffre.size) : Buffer.from(job.data);
    const supported = await extract(input, job.name, async (page) => {
      send({ page });
      if (++pending >= 20) await new Promise((done) => { resume = done; });
    }, job.from, job.force);
    send({ done: true, supported });
  } catch (err) {
    send({ error: err.message });
  }
}

const receive = (message) => {
  if (!message.ack) return run(message);
  pending--;
  if (pending < 20 && resume) {
    const done = resume;
    resume = null;
    done();
  }
};
if (port) port.on('message', ({ data }) => receive(data));
else process.on('message', receive);
// Si le logiciel s'arrête, le lecteur s'arrête avec lui.
if (!port) process.on('disconnect', () => process.exit(0));
