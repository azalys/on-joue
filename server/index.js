import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.ONJOUE_DATA_DIR ?? path.join(root, 'data'));
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const demoDelayMs = Number(process.env.ONJOUE_DEMO_CAPSULE_SECONDS ?? 120) * 1000;

const { server } = createApp({ dbFile: path.join(dataDir, 'on-joue.sqlite'), dataDir, demoDelayMs });

server.listen(port, host, () => {
  console.log(`\n🎲  On joue ! est prêt.`);
  console.log(`   Sur cet appareil : http://localhost:${port}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`   Sur le réseau de la maison (tablette, téléphones) : http://${a.address}:${port}`);
    }
  }
  console.log(`   Données sauvegardées dans ${dataDir}\n`);
});
