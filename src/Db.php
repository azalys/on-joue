<?php
declare(strict_types=1);

namespace OnJoue;

final class Db
{
    private const SCHEMA = <<<'SQL'
CREATE TABLE IF NOT EXISTS families (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  created_at {BIGINT} NOT NULL
);

-- Une partie : joueurs, jeu en cours et historique sont stockés en JSON.
CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY,
  family_id INTEGER NOT NULL REFERENCES families(id),
  code TEXT NOT NULL UNIQUE,
  is_demo INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at {BIGINT} NOT NULL,
  updated_at {BIGINT} NOT NULL
);

-- Registre générique des points : chaque jeu ne fait qu'ajouter des lignes ici.
CREATE TABLE IF NOT EXISTS score_events (
  id {AUTO_ID},
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  points INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at {BIGINT} NOT NULL
);
CREATE INDEX IF NOT EXISTS score_events_party ON score_events(party_id);

-- Téléphones rattachés à un joueur (aucun compte : un simple jeton).
CREATE TABLE IF NOT EXISTS devices (
  token TEXT PRIMARY KEY,
  party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  created_at {BIGINT} NOT NULL,
  last_seen {BIGINT} NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS capsules (
  id TEXT PRIMARY KEY,
  family_id INTEGER NOT NULL REFERENCES families(id),
  is_demo INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('draft', 'sealed', 'opened')),
  created_at {BIGINT} NOT NULL,
  sealed_at {BIGINT},
  opens_at {BIGINT},
  opened_at {BIGINT}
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
  seq {BIGINT} NOT NULL DEFAULT 0,
  created_at {BIGINT} NOT NULL
);
SQL;

    /**
     * Connexion selon la configuration : SQLite (par défaut, aucun serveur à installer)
     * ou PostgreSQL (production). Les tables sont créées au premier lancement.
     */
    public static function connect(array $cfg, string $dataDir): \PDO
    {
        $options = [
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
            \PDO::ATTR_TIMEOUT => 10,
        ];
        if (($cfg['driver'] ?? 'sqlite') === 'pgsql') {
            $dsn = sprintf('pgsql:host=%s;port=%d;dbname=%s', $cfg['host'], (int) ($cfg['port'] ?? 5432), $cfg['name']);
            $pdo = new \PDO($dsn, (string) $cfg['user'], (string) $cfg['password'], $options);
        } else {
            $file = ($cfg['file'] ?? '') !== '' ? $cfg['file'] : rtrim($dataDir, '/') . '/on-joue.sqlite';
            if ($file !== ':memory:' && !is_dir(dirname($file))) {
                mkdir(dirname($file), 0775, true);
            }
            $pdo = new \PDO('sqlite:' . $file, null, null, $options);
            $pdo->exec('PRAGMA busy_timeout = 10000');
            $pdo->exec('PRAGMA foreign_keys = ON');
        }
        self::install($pdo);
        return $pdo;
    }

    /** Base SQLite (tests et usage local). */
    public static function open(string $file): \PDO
    {
        return self::connect(['driver' => 'sqlite', 'file' => $file], sys_get_temp_dir());
    }

    public static function isPg(\PDO $pdo): bool
    {
        return $pdo->getAttribute(\PDO::ATTR_DRIVER_NAME) === 'pgsql';
    }

    /** Verrou de ligne pendant une modification (PostgreSQL ; SQLite verrouille toute la base). */
    public static function forUpdate(\PDO $pdo): string
    {
        return self::isPg($pdo) ? ' FOR UPDATE' : '';
    }

    private static function install(\PDO $pdo): void
    {
        $pg = self::isPg($pdo);
        $exists = $pg
            ? $pdo->query("SELECT to_regclass('capsule_entries') IS NOT NULL AS ok")->fetchColumn()
            : $pdo->query("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'capsule_entries'")->fetchColumn();
        if ($exists && $exists !== 'f') {
            return;
        }
        $sql = strtr(self::SCHEMA, [
            '{BIGINT}' => $pg ? 'BIGINT' : 'INTEGER',
            '{AUTO_ID}' => $pg ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT',
        ]);
        $pdo->beginTransaction();
        try {
            foreach (array_filter(array_map('trim', explode(';', preg_replace('/^--.*$/m', '', $sql)))) as $statement) {
                $pdo->exec($statement);
            }
            $pdo->prepare('INSERT INTO families (id, name, created_at) VALUES (1, ?, ?) ON CONFLICT (id) DO NOTHING')->execute(['Ma famille', Clock::now()]);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    /**
     * Transaction en écriture exclusive : deux téléphones qui jouent en même temps
     * sont traités l'un après l'autre, sans perdre d'action.
     */
    public static function tx(\PDO $pdo, callable $fn)
    {
        $pg = self::isPg($pdo);
        $pdo->exec($pg ? 'BEGIN' : 'BEGIN IMMEDIATE');
        try {
            $result = $fn();
            $pdo->exec('COMMIT');
            return $result;
        } catch (\Throwable $e) {
            $pdo->exec('ROLLBACK');
            throw $e;
        }
    }

    public static function one(\PDO $pdo, string $sql, array $params = []): ?array
    {
        $st = $pdo->prepare($sql);
        $st->execute($params);
        $row = $st->fetch();
        return $row === false ? null : $row;
    }

    public static function all(\PDO $pdo, string $sql, array $params = []): array
    {
        $st = $pdo->prepare($sql);
        $st->execute($params);
        return $st->fetchAll();
    }

    public static function run(\PDO $pdo, string $sql, array $params = []): int
    {
        $st = $pdo->prepare($sql);
        $st->execute($params);
        return $st->rowCount();
    }
}
