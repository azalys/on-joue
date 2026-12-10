<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\GameError;
use OnJoue\Util;

final class Trente implements Game
{
    public const TARGET_MS = 30000;
    public const WIN_POINTS = 2;

    /** Écart en centièmes de seconde : deux joueurs au même centième sont ex æquo. */
    public static function gapCs(int $ms): int
    {
        return abs((int) round($ms / 10) - intdiv(self::TARGET_MS, 10));
    }

    public function meta(): array
    {
        return [
            'id' => 'trente',
            'name' => 'Trente secondes pile',
            'emoji' => '⏱️',
            'tagline' => 'Arrête le chrono à 30 secondes… sans le voir !',
            'minPlayers' => 2,
            'pointsLabel' => 'Le plus proche de 30 s : 2 points (ex æquo compris)',
            'rules' => [
                'enfant' => [
                    'Appuie sur « Partez ! » : le chrono démarre puis se cache.',
                    'Compte dans ta tête : 1 crocodile, 2 crocodiles…',
                    'Appuie sur STOP quand tu penses qu’il y a 30 secondes.',
                    'Le plus proche gagne 2 points.',
                ],
                'ado' => [
                    'Lance le chrono : il disparaît au bout de 3 secondes.',
                    'Appuie sur STOP quand tu crois que 30 secondes sont passées.',
                    'Les écarts s’affichent après le dernier joueur. Le plus proche : 2 points.',
                ],
                'adulte' => [
                    'Chacun son tour, lancez le chrono puis arrêtez-le à 30 secondes, de tête.',
                    'Le compteur disparaît après 3 secondes.',
                    'Les écarts sont révélés à la fin. Le plus proche gagne 2 points, ex æquo compris.',
                ],
            ],
        ];
    }

    public function setup(array $players, Ctx $ctx): array
    {
        return ['phase' => 'turns', 'order' => array_column($players, 'id'), 'results' => []];
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        if (($a['type'] ?? '') !== 'record') throw new GameError('Action inconnue.');
        $pid = $a['playerId'] ?? null;
        if ($s['phase'] !== 'turns') throw new GameError('Tout le monde a déjà joué.');
        if (!in_array($pid, $s['order'], true) || !$ctx->canActFor($pid)) throw new GameError('Ce n’est pas ton tour.');
        if (array_key_exists($pid, $s['results'])) throw new GameError('Tu as déjà joué.');
        $raw = $a['ms'] ?? null;
        if (!is_int($raw) && !is_float($raw)) throw new GameError('Temps invalide.');
        $ms = (int) round($raw);
        if ($ms < 500 || $ms > 600000) throw new GameError('Temps invalide.');
        $s['results'][$pid] = $ms;
        foreach ($s['order'] as $id) {
            if (!array_key_exists($id, $s['results'])) return;
        }
        $s['phase'] = 'results';
        $best = min(array_map(fn ($id) => self::gapCs($s['results'][$id]), $s['order']));
        $awards = [];
        foreach ($s['order'] as $id) {
            if (self::gapCs($s['results'][$id]) === $best) {
                $awards[] = ['playerId' => $id, 'points' => self::WIN_POINTS, 'reason' => 'Le plus proche des 30 secondes'];
            }
        }
        $ctx->finish($awards);
    }

    public function view(array $s, Ctx $ctx): array
    {
        $done = array_values(array_filter($s['order'], fn ($id) => array_key_exists($id, $s['results'])));
        if ($s['phase'] === 'turns') {
            return ['phase' => 'turns', 'order' => $s['order'], 'done' => $done];
        }
        $ranking = [];
        foreach ($s['order'] as $id) {
            $ms = $s['results'][$id];
            $ranking[] = ['id' => $id, 'ms' => $ms, 'gapMs' => self::gapCs($ms) * 10, 'signedMs' => (int) round($ms / 10) * 10 - self::TARGET_MS];
        }
        usort($ranking, fn ($a, $b) => $a['gapMs'] <=> $b['gapMs']);
        $best = $ranking[0]['gapMs'];
        $winners = array_values(array_map(fn ($r) => $r['id'], array_filter($ranking, fn ($r) => $r['gapMs'] === $best)));
        return ['phase' => 'results', 'order' => $s['order'], 'done' => $done, 'ranking' => $ranking, 'winners' => $winners];
    }
}
