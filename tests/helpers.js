import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';

/** Application en mémoire avec une horloge serveur contrôlable. */
export function makeApp({ start = Date.UTC(2026, 11, 10, 19, 0), demoDelayMs = 60_000 } = {}) {
  const clock = { t: start };
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjoue-test-'));
  let seed = 42;
  const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const app = createApp({ dbFile: ':memory:', dataDir, now: () => clock.t, demoDelayMs, rng });
  return { ...app, clock, dataDir };
}

export const FAMILY = [
  { name: 'Léa', age: 'enfant' },
  { name: 'Noé', age: 'ado' },
  { name: 'Maman', age: 'adulte' },
];

export function newParty(app, players = FAMILY) {
  return app.parties.create({ players });
}

export const game = (app, id, action) => app.parties.hostCommand(id, { type: 'game', action });
