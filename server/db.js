import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS families (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Une partie : joueurs, jeu en cours et historique sont stockés en JSON.
CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY,
  family_id INTEGER NOT NULL REFERENCES families(id),
  code TEXT NOT NULL UNIQUE,
  is_demo INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Registre générique des points : chaque jeu ne fait qu'ajouter des lignes ici.
CREATE TABLE IF NOT EXISTS score_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  points INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS score_events_party ON score_events(party_id);

-- Téléphones rattachés à un joueur (aucun compte : un simple jeton).
CREATE TABLE IF NOT EXISTS devices (
  token TEXT PRIMARY KEY,
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS capsules (
  id TEXT PRIMARY KEY,
  family_id INTEGER NOT NULL REFERENCES families(id),
  is_demo INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('draft', 'sealed', 'opened')),
  created_at INTEGER NOT NULL,
  sealed_at INTEGER,
  opens_at INTEGER,
  opened_at INTEGER
);
-- Une seule capsule en cours (brouillon ou scellée) par famille, la démo à part.
CREATE UNIQUE INDEX IF NOT EXISTS capsules_one_active
  ON capsules(family_id, is_demo) WHERE status IN ('draft', 'sealed');

CREATE TABLE IF NOT EXISTS capsule_entries (
  id TEXT PRIMARY KEY,
  capsule_id TEXT NOT NULL REFERENCES capsules(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('message', 'photo', 'prediction')),
  text TEXT,
  photo_file TEXT,
  created_at INTEGER NOT NULL
);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  db.prepare('INSERT OR IGNORE INTO families (id, name, created_at) VALUES (1, ?, ?)').run('Ma famille', Date.now());
  return db;
}

export function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
