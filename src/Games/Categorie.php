<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;
use OnJoue\GameError;
use OnJoue\Util;

/**
 * La catégorie qui explose : chacun donne une réponse à son tour, sans répéter.
 * Un chrono caché (15 à 45 s) explose à un moment imprévisible :
 * 1 point pour tous, sauf pour la personne dont c'était le tour.
 */
final class Categorie implements Game
{
    public const MIN_MS = 15000;
    public const MAX_MS = 45000;

    public function meta(): array
    {
        return [
            'id' => 'categorie',
            'name' => 'La catégorie qui explose',
            'emoji' => '💥',
            'tagline' => 'Une réponse chacun… avant que ça explose !',
            'minPlayers' => 2,
            'pointsLabel' => 'Explosion : 1 point à tous sauf à qui avait la parole',
            'rules' => [
                'enfant' => [
                    'La tablette donne une catégorie, par exemple « Des fruits ».',
                    'Chacun son tour, dis une réponse, sans répéter celle d’un autre.',
                    'Une bombe cachée explose quand elle veut !',
                    'Tout le monde gagne 1 point… sauf celui qui parlait.',
                ],
                'ado' => [
                    'Une catégorie, une réponse chacun, sans répétition.',
                    'Le chrono est caché et explose à un moment imprévisible.',
                    '1 point pour tous sauf pour celui dont c’était le tour. Une répétition fait exploser tout de suite.',
                ],
                'adulte' => [
                    'Chacun à son tour donne une réponse dans la catégorie, sans répéter.',
                    'Un chrono invisible sonne entre 15 et 45 secondes.',
                    'Au « boum », 1 point pour tous sauf la personne dont c’était le tour. Plusieurs manches.',
                ],
            ],
        ];
    }

    private function newRound(array &$s): void
    {
        $pool = array_values(array_diff(Cards::CATEGORIES[$s['youngest']], $s['used']));
        $s['category'] = Util::pick($pool ?: Cards::CATEGORIES[$s['youngest']]);
        $s['used'][] = $s['category'];
        $s['turn'] = ($s['round'] - 1) % count($s['order']); // le premier à parler tourne à chaque manche
        $s['explodesAt'] = null;
        $s['phase'] = 'ready';
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $s = ['order' => array_column($players, 'id'), 'youngest' => Util::youngestAge($players), 'round' => 1, 'rounds' => 3, 'used' => [], 'history' => [], 'tally' => []];
        $this->newRound($s);
        return $s;
    }

    private function explode(array &$s, Ctx $ctx, bool $foul): void
    {
        $loser = $s['order'][$s['turn']];
        foreach ($s['order'] as $id) {
            if ($id !== $loser) $s['tally'][$id] = ($s['tally'][$id] ?? 0) + 1;
        }
        $s['history'][] = ['round' => $s['round'], 'category' => $s['category'], 'loserId' => $loser, 'foul' => $foul];
        $s['explodesAt'] = null;
        if ($s['round'] >= $s['rounds']) {
            $s['phase'] = 'done';
            $awards = [];
            foreach ($s['order'] as $id) {
                $n = $s['tally'][$id] ?? 0;
                if ($n > 0) $awards[] = ['playerId' => $id, 'points' => $n, 'reason' => $n > 1 ? "$n explosions évitées" : '1 explosion évitée'];
            }
            $ctx->finish($awards);
        } else {
            $s['phase'] = 'exploded';
        }
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        $ctx->requireHost();
        switch ($a['type'] ?? '') {
            case 'start':
                if ($s['phase'] !== 'ready') throw new GameError('La manche a déjà commencé.');
                $s['phase'] = 'playing';
                $s['explodesAt'] = $ctx->now + self::MIN_MS + (int) floor(Util::rand() * (self::MAX_MS - self::MIN_MS));
                return;
            case 'next':
                if ($s['phase'] !== 'playing') throw new GameError('Lance d’abord la manche.');
                if ($ctx->now >= $s['explodesAt']) {
                    $this->explode($s, $ctx, false);
                } else {
                    $s['turn'] = ($s['turn'] + 1) % count($s['order']);
                }
                return;
            case 'explode':
                if ($s['phase'] !== 'playing') throw new GameError('Lance d’abord la manche.');
                $foul = !empty($a['foul']);
                // Seule une répétition (ou une panne de réponse) fait exploser avant l'heure.
                if (!$foul && $ctx->now < $s['explodesAt'] - 1500) throw new GameError('Pas encore… la bombe tient toujours !');
                $this->explode($s, $ctx, $foul);
                return;
            case 'nextRound':
                if ($s['phase'] !== 'exploded') throw new GameError('La manche n’est pas finie.');
                $s['round']++;
                $this->newRound($s);
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        return [
            'phase' => $s['phase'],
            'order' => $s['order'],
            'round' => $s['round'],
            'rounds' => $s['rounds'],
            'category' => $s['category'],
            'turnId' => $s['order'][$s['turn']],
            // L'heure de l'explosion n'est envoyée qu'à la tablette, qui fait sonner la bombe.
            'explodesAt' => $ctx->isHost() ? $s['explodesAt'] : null,
            'history' => $s['history'],
            'tally' => Util::obj($s['tally']),
        ];
    }
}
