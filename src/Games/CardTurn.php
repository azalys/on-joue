<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\GameError;
use OnJoue\Util;

/**
 * Base des jeux « une carte secrète, un joueur fait deviner, les autres cherchent »
 * (Mime minute, Le mot interdit). Chacun passe une fois.
 * Si quelqu'un trouve : 1 point pour celui qui fait deviner et 1 pour celui qui trouve.
 */
abstract class CardTurn implements Game
{
    /** Tire une carte pour un joueur de cet âge : ['key' => …, 'word' => …, 'forbidden' => [...]] */
    abstract protected function draw(string $age, array $used): array;

    abstract protected function seconds(string $age): int;

    /** Le jeu prévoit-il une faute (mot interdit prononcé) qui annule les points ? */
    protected function hasFoul(): bool
    {
        return false;
    }

    protected static function pickUnused(array $pool, array $used, callable $key): mixed
    {
        $free = array_values(array_filter($pool, fn ($c) => !in_array($key($c), $used, true)));
        return Util::pick($free ?: $pool);
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $order = array_column(Util::shuffle($players), 'id');
        $s = ['phase' => 'ready', 'order' => $order, 'index' => 0, 'used' => [], 'history' => [], 'tally' => []];
        $this->deal($s, $ctx);
        return $s;
    }

    private function deal(array &$s, Ctx $ctx): void
    {
        $actor = $ctx->player($s['order'][$s['index']]);
        $card = $this->draw($actor['age'], $s['used']);
        $s['used'][] = $card['key'];
        $s['card'] = $card;
        $s['changed'] = false;
        $s['startedAt'] = null;
        $s['phase'] = 'ready';
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        $actorId = $s['order'][$s['index']] ?? null;
        switch ($a['type'] ?? '') {
            case 'change':
                if ($s['phase'] !== 'ready') throw new GameError('Trop tard pour changer de carte.');
                if (!$ctx->canActFor($actorId)) throw new GameError('Ce n’est pas ta carte.');
                if ($s['changed']) throw new GameError('Une seule nouvelle carte par tour.');
                $card = $this->draw($ctx->player($actorId)['age'], $s['used']);
                $s['used'][] = $card['key'];
                $s['card'] = $card;
                $s['changed'] = true;
                return;

            case 'start':
                if ($s['phase'] !== 'ready') throw new GameError('Le chrono est déjà lancé.');
                if (!$ctx->isHost() && !$ctx->canActFor($actorId)) throw new GameError('Ce n’est pas ton tour.');
                $s['phase'] = 'playing';
                $s['startedAt'] = $ctx->now;
                return;

            case 'result':
                $ctx->requireHost();
                if ($s['phase'] !== 'playing') throw new GameError('Lance d’abord le chrono.');
                $guesser = $a['guesserId'] ?? null;
                $foul = $this->hasFoul() && !empty($a['foul']);
                if ($guesser !== null && (!$ctx->player($guesser) || $guesser === $actorId)) throw new GameError('Choisis qui a trouvé.');
                if ($foul) $guesser = null;
                $s['history'][] = ['actorId' => $actorId, 'card' => $s['card'], 'guesserId' => $guesser, 'foul' => $foul];
                if ($guesser !== null) {
                    $s['tally'][$actorId] = ($s['tally'][$actorId] ?? 0) + 1;
                    $s['tally'][$guesser] = ($s['tally'][$guesser] ?? 0) + 1;
                }
                $s['index']++;
                if ($s['index'] < count($s['order'])) {
                    $this->deal($s, $ctx);
                    return;
                }
                $s['phase'] = 'done';
                $s['card'] = null;
                $awards = [];
                foreach ($ctx->players as $p) {
                    $n = $s['tally'][$p['id']] ?? 0;
                    if ($n > 0) $awards[] = ['playerId' => $p['id'], 'points' => $n, 'reason' => $n > 1 ? "$n points en faisant deviner ou en trouvant" : '1 point en faisant deviner ou en trouvant'];
                }
                $ctx->finish($awards);
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        $actorId = $s['order'][$s['index']] ?? null;
        $v = [
            'phase' => $s['phase'],
            'order' => $s['order'],
            'index' => $s['index'],
            'actorId' => $actorId,
            'startedAt' => $s['startedAt'] ?? null,
            'seconds' => $actorId ? $this->seconds($ctx->player($actorId)['age']) : 0,
            'hasFoul' => $this->hasFoul(),
            'history' => $s['history'],
            'tally' => Util::obj($s['tally']),
        ];
        // La carte n'est envoyée qu'à l'écran de celui qui fait deviner.
        if ($s['phase'] !== 'done' && $ctx->canSee($actorId)) {
            $v['card'] = $s['card'];
            $v['changed'] = $s['changed'];
        }
        return $v;
    }
}
