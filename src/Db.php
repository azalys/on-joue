<?php
declare(strict_types=1);

namespace OnJoue;

final class Db
{
    private const SCHEMA = <<<'SQL'
-- Une famille = un compte : identifiant unique + code secret (haché). Tout le reste lui est rattaché.
CREATE TABLE IF NOT EXISTS families (
  id {AUTO_ID},
  name TEXT NOT NULL,
  login TEXT,
  code_hash TEXT,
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

-- Essais ratés (connexion, codes de partie) pour freiner les essais au hasard.
CREATE TABLE IF NOT EXISTS login_attempts (
  id {AUTO_ID},
  attempt_key TEXT NOT NULL,
  at {BIGINT} NOT NULL
);
CREATE INDEX IF NOT EXISTS login_attempts_key ON login_attempts(attempt_key, at);

CREATE TABLE IF NOT EXISTS onjoue_schema (
  version INTEGER NOT NULL
);
SQL;

    /** Version du schéma : à augmenter quand on ajoute une migration dans install(). */
    private const VERSION = 2;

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
        try {
            $version = (int) $pdo->query('SELECT MAX(version) FROM onjoue_schema')->fetchColumn();
        } catch (\PDOException $e) {
            $version = 0;
        }
        if ($version >= self::VERSION) {
            return;
        }
        $pg = self::isPg($pdo);
        $sql = strtr(self::SCHEMA, [
            '{BIGINT}' => $pg ? 'BIGINT' : 'INTEGER',
            '{AUTO_ID}' => $pg ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT',
        ]);
        $pdo->beginTransaction();
        try {
            if ($pg) {
                // Plusieurs requêtes peuvent arriver en même temps au premier lancement :
                // une seule installe, les autres attendent puis constatent que c'est fait.
                $pdo->query('SELECT pg_advisory_xact_lock(724315)');
                if ($pdo->query("SELECT to_regclass('onjoue_schema') IS NOT NULL")->fetchColumn()
                    && (int) $pdo->query('SELECT MAX(version) FROM onjoue_schema')->fetchColumn() >= self::VERSION) {
                    $pdo->commit();
                    return;
                }
            }
            foreach (array_filter(array_map('trim', explode(';', preg_replace('/^--.*$/m', '', $sql)))) as $statement) {
                $pdo->exec($statement);
            }
            // Migration v1 -> v2 : comptes famille sur une base créée avant leur arrivée.
            $columns = $pg
                ? array_column($pdo->query("SELECT column_name AS name FROM information_schema.columns WHERE table_name = 'families'")->fetchAll(), 'name')
                : array_column($pdo->query('PRAGMA table_info(families)')->fetchAll(), 'name');
            if (!in_array('login', $columns, true)) $pdo->exec('ALTER TABLE families ADD COLUMN login TEXT');
            if (!in_array('code_hash', $columns, true)) $pdo->exec('ALTER TABLE families ADD COLUMN code_hash TEXT');
            $pdo->exec('CREATE UNIQUE INDEX IF NOT EXISTS families_login ON families(login)');
            if ($pg) {
                // Les bases v1 avaient un id de famille sans numérotation automatique.
                $default = $pdo->query("SELECT column_default FROM information_schema.columns WHERE table_name = 'families' AND column_name = 'id'")->fetchColumn();
                if ($default === null || $default === false) {
                    $pdo->exec('CREATE SEQUENCE IF NOT EXISTS families_id_seq OWNED BY families.id');
                    $pdo->exec("SELECT setval('families_id_seq', GREATEST((SELECT COALESCE(MAX(id), 0) FROM families), 1))");
                    $pdo->exec("ALTER TABLE families ALTER COLUMN id SET DEFAULT nextval('families_id_seq')");
                }
            }
            $pdo->exec('DELETE FROM onjoue_schema');
            $pdo->prepare('INSERT INTO onjoue_schema (version) VALUES (?)')->execute([self::VERSION]);
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    /** Insère une ligne et renvoie son identifiant numérique (SQLite et PostgreSQL). */
    public static function insertId(\PDO $pdo, string $sql, array $params): int
    {
        if (self::isPg($pdo)) {
            $st = $pdo->prepare($sql . ' RETURNING id');
            $st->execute($params);
            return (int) $st->fetchColumn();
        }
        $pdo->prepare($sql)->execute($params);
        return (int) $pdo->lastInsertId();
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
