<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;
use OnJoue\GameError;
use OnJoue\Util;

/**
 * Même idée ? : deux joueurs complètent la même phrase sans se concerter,
 * répondent à voix haute « à trois ». 1 point chacun si les réponses se rejoignent.
 */
final class MemeIdee implements Game
{
    public function meta(): array
    {
        return [
            'id' => 'memeidee',
            'name' => 'Même idée ?',
            'emoji' => '🧠',
            'tagline' => 'Deux têtes, une seule réponse ?',
            'minPlayers' => 2,
            'pointsLabel' => 'Même réponse : 1 point à chacun des deux',
            'rules' => [
                'enfant' => [
                    'Deux joueurs lisent la même phrase à compléter.',
                    'Chacun réfléchit dans sa tête, sans rien dire.',
                    'À trois, vous répondez en même temps !',
                    'Même réponse : 1 point chacun.',
                ],
                'ado' => [
                    'Deux joueurs complètent la même phrase sans se concerter.',
                    'Réponse à voix haute, à trois.',
                    'Si vous dites la même chose (ou presque) : 1 point chacun.',
                ],
                'adulte' => [
                    'À chaque manche, deux joueurs complètent la même phrase sans se concerter.',
                    'Ils répondent ensemble à voix haute, au signal.',
                    'Le groupe juge si les réponses se rejoignent : 1 point chacun.',
                ],
            ],
        ];
    }

    private function newRound(array &$s): void
    {
        $n = count($s['order']);
        $i = ($s['round'] - 1) % $n;
        $s['pair'] = [$s['order'][$i], $s['order'][($i + 1) % $n]];
        $pool = array_values(array_diff(Cards::IDEES[$s['youngest']], $s['used']));
        $s['prompt'] = Util::pick($pool ?: Cards::IDEES[$s['youngest']]);
        $s['used'][] = $s['prompt'];
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $s = [
            'phase' => 'play',
            'order' => array_column(Util::shuffle($players), 'id'),
            'youngest' => Util::youngestAge($players),
            'round' => 1,
            'rounds' => max(3, count($players)),
            'used' => [],
            'history' => [],
            'tally' => [],
        ];
        $this->newRound($s);
        return $s;
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        $ctx->requireHost();
        if ($s['phase'] !== 'play') throw new GameError('Le jeu est terminé.');
        switch ($a['type'] ?? '') {
            case 'newPrompt':
                $pool = array_values(array_diff(Cards::IDEES[$s['youngest']], $s['used']));
                $s['prompt'] = Util::pick($pool ?: Cards::IDEES[$s['youngest']]);
                $s['used'][] = $s['prompt'];
                return;
            case 'judge':
                $same = !empty($a['same']);
                $s['history'][] = ['round' => $s['round'], 'pair' => $s['pair'], 'prompt' => $s['prompt'], 'same' => $same];
                if ($same) {
                    foreach ($s['pair'] as $id) $s['tally'][$id] = ($s['tally'][$id] ?? 0) + 1;
                }
                if ($s['round'] < $s['rounds']) {
                    $s['round']++;
                    $this->newRound($s);
                    return;
                }
                $s['phase'] = 'done';
                $awards = [];
                foreach ($s['order'] as $id) {
                    $n = $s['tally'][$id] ?? 0;
                    if ($n > 0) $awards[] = ['playerId' => $id, 'points' => $n, 'reason' => $n > 1 ? "$n fois la même idée" : 'La même idée'];
                }
                $ctx->finish($awards);
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        return [
            'phase' => $s['phase'],
            'round' => $s['round'],
            'rounds' => $s['rounds'],
            'pair' => $s['pair'],
            'prompt' => $s['prompt'],
            'history' => $s['history'],
            'tally' => Util::obj($s['tally']),
        ];
    }
}
