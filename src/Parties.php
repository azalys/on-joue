<?php
declare(strict_types=1);

namespace OnJoue;

use OnJoue\Games\Ctx;
use OnJoue\Games\Registry;

final class Parties
{
    /** Un téléphone est « connecté » s'il a donné signe de vie depuis moins de 12 s. */
    private const ONLINE_MS = 12000;
    private const DEMO_PLAYERS = [
        ['name' => 'Léa', 'age' => 'enfant'],
        ['name' => 'Noé', 'age' => 'ado'],
        ['name' => 'Maman', 'age' => 'adulte'],
        ['name' => 'Papa', 'age' => 'adulte'],
    ];

    private \PDO $db;
    /** Famille connectée (tablette). null pour les téléphones, qui passent par leur jeton. */
    private ?int $familyId;

    public function __construct(\PDO $db, ?int $familyId = null)
    {
        $this->db = $db;
        $this->familyId = $familyId;
    }

    private function familyId(): int
    {
        if ($this->familyId === null) throw new HttpError(401, 'Connecte-toi à ta famille.', ['needFamily' => true]);
        return $this->familyId;
    }

    // ---------- joueurs ----------

    private function cleanPlayers($list, array $previous = []): array
    {
        if (!is_array($list) || count($list) < 2) throw new HttpError(400, 'Il faut au moins 2 joueurs.');
        if (count($list) > 12) throw new HttpError(400, '12 joueurs maximum.');
        $prevById = [];
        foreach ($previous as $p) $prevById[$p['id']] = $p;
        $seen = [];
        $out = [];
        foreach ($list as $p) {
            $p = is_array($p) ? $p : [];
            $name = Util::cleanText($p['name'] ?? '', 20);
            if ($name === '') throw new HttpError(400, 'Chaque joueur a besoin d’un prénom.');
            $key = Util::lower($name);
            if (isset($seen[$key])) throw new HttpError(400, "Deux joueurs s’appellent « $name ». Ajoutez une initiale !");
            $seen[$key] = true;
            if (!in_array($p['age'] ?? null, Util::AGES, true)) throw new HttpError(400, "Choisis Enfant, Ado ou Adulte pour $name.");
            $prev = isset($p['id']) && is_string($p['id']) ? ($prevById[$p['id']] ?? null) : null;
            // Préfixe « p » : un identifiant n'est jamais un nombre (clé de tableau PHP sûre).
            $out[] = ['id' => $prev ? $prev['id'] : 'p' . Util::uid(8), 'name' => $name, 'age' => $p['age'], 'device' => $prev['device'] ?? 'tablet'];
        }
        return $out;
    }

    // ---------- chargement / sauvegarde ----------

    /**
     * Charge une partie. Côté tablette ($ofFamily), une partie d'une autre famille
     * répond « introuvable » : on ne révèle même pas qu'elle existe.
     */
    private function load(string $id, bool $lock = false, bool $ofFamily = true): array
    {
        $row = Db::one($this->db, 'SELECT data, family_id FROM parties WHERE id = ?' . ($lock ? Db::forUpdate($this->db) : ''), [$id]);
        if (!$row || ($ofFamily && (int) $row['family_id'] !== $this->familyId())) throw new HttpError(404, 'Partie introuvable.');
        return json_decode($row['data'], true, 512, JSON_THROW_ON_ERROR);
    }

    private function save(array $party, ?array $awards = null): void
    {
        $now = Clock::now();
        Db::run($this->db, 'UPDATE parties SET status = ?, data = ?, updated_at = ? WHERE id = ?', [$party['status'], Util::json($party), $now, $party['id']]);
        foreach ($awards ?? [] as $a) {
            Db::run(
                $this->db,
                'INSERT INTO score_events (party_id, run_id, game_id, player_id, points, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [$party['id'], $party['run']['id'], $party['run']['gameId'], $a['playerId'], $a['points'], $a['reason'], $now],
            );
        }
    }

    /** Charge, modifie et sauvegarde une partie dans une transaction exclusive. */
    private function mutate(string $id, callable $fn, bool $ofFamily = true): array
    {
        return Db::tx($this->db, function () use ($id, $fn, $ofFamily) {
            $party = $this->load($id, true, $ofFamily);
            $awards = $fn($party);
            $this->save($party, is_array($awards) ? $awards : null);
            return $party;
        });
    }

    // ---------- scores (génériques, indépendants des jeux) ----------

    private function scoreSummary(array $party): array
    {
        $totals = [];
        foreach ($party['players'] as $p) $totals[$p['id']] = 0;
        $runs = [];
        foreach ($party['history'] as $h) {
            $runs[$h['runId']] = ['runId' => $h['runId'], 'gameId' => $h['gameId'], 'finishedAt' => $h['finishedAt'], 'points' => [], 'details' => []];
        }
        foreach (Db::all($this->db, 'SELECT run_id, player_id, points, reason FROM score_events WHERE party_id = ? ORDER BY id', [$party['id']]) as $r) {
            $pid = $r['player_id'];
            $totals[$pid] = ($totals[$pid] ?? 0) + (int) $r['points'];
            if (isset($runs[$r['run_id']])) {
                $runs[$r['run_id']]['points'][$pid] = ($runs[$r['run_id']]['points'][$pid] ?? 0) + (int) $r['points'];
                $runs[$r['run_id']]['details'][] = ['playerId' => $pid, 'points' => (int) $r['points'], 'reason' => $r['reason']];
            }
        }
        $list = [];
        foreach ($runs as $run) {
            $run['points'] = Util::obj($run['points']);
            $list[] = $run;
        }
        return ['totals' => Util::obj($totals), 'runs' => $list];
    }

    private function validateAwards(array $party, array $list): array
    {
        $ids = array_column($party['players'], 'id');
        $out = [];
        foreach ($list as $a) {
            if (!in_array($a['playerId'] ?? null, $ids, true)) throw new \LogicException('Joueur inconnu dans les points');
            if (!is_int($a['points']) || $a['points'] < 1 || $a['points'] > 100) throw new \LogicException('Points invalides');
            $out[] = ['playerId' => $a['playerId'], 'points' => $a['points'], 'reason' => (string) ($a['reason'] ?? '')];
        }
        return $out;
    }

    // ---------- vues ----------

    private function onlinePlayers(string $partyId): array
    {
        $rows = Db::all($this->db, 'SELECT player_id FROM devices WHERE party_id = ? AND last_seen > ?', [$partyId, Clock::now() - self::ONLINE_MS]);
        return array_column($rows, 'player_id');
    }

    private function runView(array $party, string $viewer): ?array
    {
        if (!$party['run']) return null;
        $game = Registry::get($party['run']['gameId']);
        return [
            'id' => $party['run']['id'],
            'gameId' => $party['run']['gameId'],
            'finished' => $party['run']['finished'],
            'view' => $game->view($party['run']['state'], new Ctx($party['players'], $viewer, Clock::now())),
        ];
    }

    private function hostView(array $party): array
    {
        $online = $this->onlinePlayers($party['id']);
        $players = array_map(fn ($p) => $p + ['online' => in_array($p['id'], $online, true)], $party['players']);
        return [
            'id' => $party['id'],
            'code' => $party['code'],
            'name' => $party['name'],
            'isDemo' => $party['isDemo'],
            'status' => $party['status'],
            'screen' => $party['screen'],
            'plan' => $party['plan'],
            'players' => $players,
            'run' => $this->runView($party, 'host'),
            'scores' => $this->scoreSummary($party),
        ];
    }

    private function playerView(array $party, string $playerId): array
    {
        $me = null;
        $players = [];
        foreach ($party['players'] as $p) {
            if ($p['id'] === $playerId) $me = $p;
            $players[] = ['id' => $p['id'], 'name' => $p['name'], 'age' => $p['age']];
        }
        $scores = $this->scoreSummary($party);
        return [
            'id' => $party['id'],
            'code' => $party['code'],
            'name' => $party['name'],
            'status' => $party['status'],
            'screen' => $party['screen'],
            'plan' => $party['plan'],
            'me' => $me,
            'players' => $players,
            'run' => $this->runView($party, $playerId),
            'scores' => ['totals' => $scores['totals'], 'runs' => array_map(fn ($r) => ['runId' => $r['runId'], 'gameId' => $r['gameId'], 'points' => $r['points']], $scores['runs'])],
        ];
    }

    /**
     * Ajoute l'heure serveur et une empreinte de la vue : quand l'écran renvoie la même
     * empreinte, on répond « rien de neuf » sans renvoyer toute la vue (dessins compris).
     */
    public static function withHash(array $view, ?string $known = null): array
    {
        $hash = md5(Util::json($view));
        if ($known !== null && hash_equals($hash, $known)) {
            return ['unchanged' => true, 'h' => $hash, 'serverNow' => Clock::now()];
        }
        return $view + ['h' => $hash, 'serverNow' => Clock::now()];
    }

    // ---------- déroulé d'une partie ----------

    private function startRun(array &$party, string $gameId): void
    {
        $game = Registry::get($gameId);
        if (!$game) throw new HttpError(400, 'Jeu inconnu.');
        $min = $game->meta()['minPlayers'];
        if (count($party['players']) < $min) throw new GameError("Il faut au moins $min joueurs.");
        $party['run'] = [
            'id' => Util::uid(10),
            'gameId' => $gameId,
            'state' => $game->setup($party['players'], new Ctx($party['players'], 'host', Clock::now())),
            'finished' => false,
            'startedAt' => Clock::now(),
        ];
        $party['screen'] = 'game';
        $party['status'] = 'playing';
    }

    private function gameAction(array &$party, string $actor, $action): ?array
    {
        $run = &$party['run'];
        if (!$run || $party['screen'] !== 'game') throw new GameError('Aucun jeu en cours.');
        if ($run['finished']) throw new GameError('Ce jeu est terminé.');
        $game = Registry::get($run['gameId']);
        $ctx = new Ctx($party['players'], $actor, Clock::now());
        $state = $run['state'];
        $game->act($state, is_array($action) ? $action : [], $ctx);
        $run['state'] = $state;
        if ($ctx->awards === null) return null;
        $awards = $this->validateAwards($party, $ctx->awards);
        $run['finished'] = true;
        $party['history'][] = ['runId' => $run['id'], 'gameId' => $run['gameId'], 'finishedAt' => Clock::now()];
        return $awards;
    }

    public function command(string $id, array $cmd): array
    {
        $party = $this->mutate($id, function (array &$party) use ($cmd) {
            $run = $party['run'];
            switch ($cmd['type'] ?? '') {
                case 'start':
                    if ($run && !$run['finished']) throw new GameError('Un jeu est déjà en cours.');
                    $games = is_array($cmd['games'] ?? null) ? array_values($cmd['games']) : [];
                    foreach ($games as $g) {
                        if (!is_string($g) || !Registry::get($g)) throw new HttpError(400, 'Jeu inconnu.');
                    }
                    $kind = $cmd['kind'] ?? '';
                    if ($kind === 'single') {
                        if (count($games) !== 1) throw new HttpError(400, 'Choisis un jeu.');
                    } elseif ($kind === 'soiree') {
                        if (count($games) !== 3 || count(array_unique($games)) !== 3) throw new HttpError(400, 'Une soirée, c’est 3 jeux différents.');
                    } else {
                        throw new HttpError(400, 'Type de partie inconnu.');
                    }
                    $party['plan'] = ['kind' => $kind, 'games' => $games, 'index' => 0];
                    $this->startRun($party, $games[0]);
                    return null;

                case 'game':
                    return $this->gameAction($party, 'host', $cmd['action'] ?? []);

                case 'showScores':
                    if (!($run['finished'] ?? false)) throw new GameError('Le jeu n’est pas fini.');
                    $party['screen'] = 'scores';
                    return null;

                case 'next':
                    $plan = $party['plan'];
                    if (!($run['finished'] ?? false) || ($plan['kind'] ?? '') !== 'soiree' || $plan['index'] >= count($plan['games']) - 1) {
                        throw new GameError('Pas de jeu suivant.');
                    }
                    $party['plan']['index']++;
                    $this->startRun($party, $plan['games'][$party['plan']['index']]);
                    return null;

                case 'replay':
                    if (!($run['finished'] ?? false)) throw new GameError('Le jeu n’est pas fini.');
                    $party['plan'] = ['kind' => 'single', 'games' => [$run['gameId']], 'index' => 0];
                    $this->startRun($party, $run['gameId']);
                    return null;

                case 'menu':
                    // Quitter un jeu non terminé l'annule sans attribuer de points.
                    $party['run'] = null;
                    $party['plan'] = null;
                    $party['screen'] = 'menu';
                    $party['status'] = 'playing';
                    return null;

                case 'recap':
                    $party['run'] = null;
                    $party['screen'] = 'recap';
                    $party['status'] = 'finished';
                    return null;

                case 'players':
                    if ($run && !$run['finished']) throw new GameError('Termine d’abord le jeu en cours.');
                    $next = $this->cleanPlayers($cmd['players'] ?? null, $party['players']);
                    $scored = array_column(Db::all($this->db, 'SELECT DISTINCT player_id FROM score_events WHERE party_id = ?', [$party['id']]), 'player_id');
                    $nextIds = array_column($next, 'id');
                    foreach ($party['players'] as $p) {
                        if (!in_array($p['id'], $nextIds, true) && in_array($p['id'], $scored, true)) {
                            throw new GameError("{$p['name']} a déjà des points : on ne peut pas le retirer.");
                        }
                    }
                    $party['players'] = $next;
                    return null;

                case 'useTablet':
                    $found = false;
                    foreach ($party['players'] as &$p) {
                        if ($p['id'] === ($cmd['playerId'] ?? null)) {
                            $p['device'] = 'tablet';
                            $found = true;
                        }
                    }
                    unset($p);
                    if (!$found) throw new HttpError(400, 'Joueur inconnu.');
                    Db::run($this->db, 'DELETE FROM devices WHERE party_id = ? AND player_id = ?', [$party['id'], $cmd['playerId']]);
                    return null;
            }
            throw new HttpError(400, 'Commande inconnue.');
        });
        return $this->hostView($party);
    }

    // ---------- API ----------

    public function create(array $body): array
    {
        $this->familyId();
        $demo = !empty($body['demo']);
        $players = $this->cleanPlayers($demo ? self::DEMO_PLAYERS : ($body['players'] ?? null));
        $now = Clock::now();
        do {
            $code = Util::partyCode();
        } while (Db::one($this->db, 'SELECT 1 FROM parties WHERE code = ?', [$code]));
        $name = $demo ? 'Partie démo' : Util::cleanText($body['name'] ?? '', 20);
        if ($name === '') {
            $months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
            $d = new \DateTimeImmutable('@' . intdiv($now, 1000));
            $d = $d->setTimezone(new \DateTimeZone(date_default_timezone_get()));
            $name = 'Soirée du ' . $d->format('j') . ' ' . $months[(int) $d->format('n') - 1];
        }
        $party = [
            'id' => Util::uid(10),
            'code' => $code,
            'name' => $name,
            'isDemo' => $demo,
            'status' => 'lobby',
            'screen' => 'menu',
            'players' => $players,
            'plan' => null,
            'run' => null,
            'history' => [],
            'createdAt' => $now,
        ];
        Db::run(
            $this->db,
            'INSERT INTO parties (id, family_id, code, is_demo, status, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [$party['id'], $this->familyId(), $code, $demo ? 1 : 0, $party['status'], Util::json($party), $now, $now],
        );
        return $this->hostView($party);
    }

    public function list(): array
    {
        $out = [];
        foreach (Db::all($this->db, 'SELECT data, updated_at FROM parties WHERE family_id = ? ORDER BY updated_at DESC LIMIT 30', [$this->familyId()]) as $row) {
            $p = json_decode($row['data'], true);
            $out[] = [
                'id' => $p['id'],
                'name' => $p['name'],
                'code' => $p['code'],
                'isDemo' => $p['isDemo'],
                'status' => $p['status'],
                'players' => array_column($p['players'], 'name'),
                'currentGame' => $p['run'] && !$p['run']['finished'] ? $p['run']['gameId'] : null,
                'updatedAt' => (int) $row['updated_at'],
            ];
        }
        return $out;
    }

    public function get(string $id): array
    {
        return $this->hostView($this->load($id));
    }

    public function remove(string $id): void
    {
        $this->load($id);
        Db::run($this->db, 'DELETE FROM parties WHERE id = ?', [$id]);
    }

    // ---------- téléphones ----------

    public function lookupCode($code): array
    {
        $row = Db::one($this->db, 'SELECT data FROM parties WHERE code = ?', [strtoupper(trim((string) $code))]);
        if (!$row) throw new HttpError(404, 'Aucune partie avec ce code.');
        $p = json_decode($row['data'], true);
        return [
            'partyId' => $p['id'],
            'name' => $p['name'],
            'players' => array_map(fn ($x) => ['id' => $x['id'], 'name' => $x['name'], 'age' => $x['age'], 'onPhone' => $x['device'] === 'phone'], $p['players']),
        ];
    }

    public function join($code, $playerId): array
    {
        $partyId = $this->lookupCode($code)['partyId'];
        $token = Util::uid(24);
        $this->mutate($partyId, function (array &$party) use ($playerId, $token) {
            $found = false;
            foreach ($party['players'] as &$p) {
                if ($p['id'] === $playerId) {
                    $p['device'] = 'phone';
                    $found = true;
                }
            }
            unset($p);
            if (!$found) throw new HttpError(400, 'Choisis ton prénom dans la liste.');
            // Un seul téléphone par joueur : le précédent est déconnecté.
            Db::run($this->db, 'DELETE FROM devices WHERE party_id = ? AND player_id = ?', [$party['id'], $playerId]);
            Db::run($this->db, 'INSERT INTO devices (token, party_id, player_id, created_at, last_seen) VALUES (?, ?, ?, ?, ?)', [$token, $party['id'], $playerId, Clock::now(), Clock::now()]);
            return null;
        }, false);
        return ['token' => $token, 'partyId' => $partyId, 'playerId' => $playerId];
    }

    public function device($token): array
    {
        $row = is_string($token) && $token !== '' ? Db::one($this->db, 'SELECT party_id, player_id FROM devices WHERE token = ?', [$token]) : null;
        if (!$row) throw new HttpError(401, 'Ce téléphone n’est plus relié à la partie.');
        return ['partyId' => $row['party_id'], 'playerId' => $row['player_id']];
    }

    public function playerState($token): array
    {
        $d = $this->device($token);
        Db::run($this->db, 'UPDATE devices SET last_seen = ? WHERE token = ?', [Clock::now(), $token]);
        return $this->playerView($this->load($d['partyId'], false, false), $d['playerId']);
    }

    public function playerAction($token, $action): array
    {
        $d = $this->device($token);
        $party = $this->mutate($d['partyId'], fn (array &$party) => $this->gameAction($party, $d['playerId'], $action), false);
        return $this->playerView($party, $d['playerId']);
    }

    public function leave($token): void
    {
        $d = $this->device($token);
        $this->mutate($d['partyId'], function (array &$party) use ($d) {
            foreach ($party['players'] as &$p) {
                if ($p['id'] === $d['playerId']) $p['device'] = 'tablet';
            }
            unset($p);
            Db::run($this->db, 'DELETE FROM devices WHERE party_id = ? AND player_id = ?', [$party['id'], $d['playerId']]);
            return null;
        }, false);
    }
}
