<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Objects;
use OnJoue\GameError;
use OnJoue\Util;

final class Plateau implements Game
{
    /** Réglages conseillés selon le joueur le plus jeune. */
    public const SUGGESTED = [
        'enfant' => ['count' => 5, 'seconds' => 45],
        'ado' => ['count' => 7, 'seconds' => 30],
        'adulte' => ['count' => 9, 'seconds' => 20],
    ];

    public function meta(): array
    {
        return [
            'id' => 'plateau',
            'name' => 'Le plateau disparu',
            'emoji' => '🧺',
            'tagline' => 'Observe bien… un objet va disparaître !',
            'minPlayers' => 2,
            'pointsLabel' => 'Bonne réponse : 1 point',
            'rules' => [
                'enfant' => [
                    'On pose des objets de la maison sur un plateau.',
                    'Regarde-les très fort pendant le chrono.',
                    'Ferme les yeux : quelqu’un enlève un objet.',
                    'Ouvre les yeux et trouve celui qui manque ! 1 point par bonne réponse.',
                ],
                'ado' => [
                    'Mémorisez les objets du plateau avant la fin du chrono.',
                    'Yeux fermés : un joueur retire un objet en secret.',
                    'Trouvez lequel a disparu : 1 point par bonne réponse.',
                ],
                'adulte' => [
                    'L’hôte dispose de 5 à 10 objets selon l’âge des joueurs.',
                    'Observation chronométrée, puis tout le monde ferme les yeux.',
                    'Un joueur retire un objet ; les autres doivent le nommer.',
                    '1 point par bonne réponse, validée sur la tablette.',
                ],
            ],
        ];
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $youngest = Util::youngestAge($players);
        return [
            'phase' => 'setup',
            'youngest' => $youngest,
            'objects' => [],
            'rounds' => min(3, count($players)),
            'round' => 0,
            'observeSeconds' => self::SUGGESTED[$youngest]['seconds'],
            'observeStartedAt' => null,
            'removerId' => null,
            'removedIndex' => null,
            'guesses' => [],
            'correct' => [],
            'tally' => [],
            'history' => [],
        ];
    }

    private function nextRemover(array $players, ?string $currentId): string
    {
        $ids = array_column($players, 'id');
        $i = $currentId === null ? count($ids) - 1 : (int) array_search($currentId, $ids, true);
        return $ids[($i + 1) % count($ids)];
    }

    private function objectIndex(array $s, $raw): int
    {
        $i = Util::intOrNull($raw);
        if ($i === null || $i < 0 || $i >= count($s['objects'])) throw new GameError('Objet inconnu.');
        return $i;
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        switch ($a['type'] ?? '') {
            case 'configure':
                $ctx->requireHost();
                if ($s['phase'] !== 'setup') throw new GameError('Le plateau est déjà prêt.');
                $objects = [];
                foreach ((is_array($a['objects'] ?? null) ? $a['objects'] : []) as $o) {
                    $o = Util::cleanText(is_string($o) ? $o : '', 30);
                    if ($o !== '') $objects[] = $o;
                }
                if (count($objects) < 5 || count($objects) > 10) throw new GameError('Choisis entre 5 et 10 objets.');
                $lower = array_map([Util::class, 'lower'], $objects);
                if (count(array_unique($lower)) !== count($lower)) throw new GameError('Deux objets portent le même nom.');
                $rounds = Util::intOrNull($a['rounds'] ?? $s['rounds']);
                if ($rounds === null || $rounds < 1 || $rounds > 6) throw new GameError('Entre 1 et 6 manches.');
                $seconds = Util::intOrNull($a['observeSeconds'] ?? $s['observeSeconds']);
                if ($seconds === null || $seconds < 10 || $seconds > 120) throw new GameError('Observation entre 10 et 120 secondes.');
                $s['objects'] = $objects;
                $s['rounds'] = $rounds;
                $s['observeSeconds'] = $seconds;
                $s['round'] = 1;
                $s['removerId'] = $ctx->players[0]['id'];
                $s['phase'] = 'ready';
                return;

            case 'setRemover':
                $ctx->requireHost();
                if ($s['phase'] !== 'ready') throw new GameError('Trop tard pour changer.');
                $rid = $a['removerId'] ?? null;
                if ($rid !== null && !$ctx->player($rid)) throw new GameError('Joueur inconnu.');
                $s['removerId'] = $rid;
                return;

            case 'startObserve':
                $ctx->requireHost();
                if ($s['phase'] !== 'ready') throw new GameError('Le chrono est déjà lancé.');
                $s['phase'] = 'observe';
                $s['observeStartedAt'] = $ctx->now;
                return;

            case 'closeEyes':
                $ctx->requireHost();
                if ($s['phase'] !== 'observe') throw new GameError('Lance d’abord l’observation.');
                $s['phase'] = 'hide';
                return;

            case 'removed':
                $ctx->requireHost();
                if ($s['phase'] !== 'hide') throw new GameError('Ce n’est pas le moment.');
                $s['removedIndex'] = $this->objectIndex($s, $a['index'] ?? null);
                $s['guesses'] = [];
                $s['phase'] = 'guess';
                return;

            case 'guess':
                $pid = $a['playerId'] ?? null;
                if ($s['phase'] !== 'guess') throw new GameError('Ce n’est pas le moment de répondre.');
                if (!$ctx->canActFor($pid)) throw new GameError('Ce n’est pas ta réponse.');
                if ($pid === $s['removerId']) throw new GameError('Tu as retiré l’objet : pas de réponse pour toi !');
                $s['guesses'][$pid] = $this->objectIndex($s, $a['index'] ?? null);
                return;

            case 'revealAnswer':
                $ctx->requireHost();
                if ($s['phase'] !== 'guess') throw new GameError('Ce n’est pas le moment.');
                $s['correct'] = [];
                foreach ($s['guesses'] as $id => $i) {
                    if ($i === $s['removedIndex']) $s['correct'][] = (string) $id;
                }
                $s['phase'] = 'answer';
                return;

            case 'toggleCorrect':
                $ctx->requireHost();
                $pid = $a['playerId'] ?? null;
                if ($s['phase'] !== 'answer') throw new GameError('Révèle d’abord la réponse.');
                if (!$ctx->player($pid) || $pid === $s['removerId']) throw new GameError('Ce joueur ne peut pas marquer.');
                if (in_array($pid, $s['correct'], true)) {
                    $s['correct'] = array_values(array_filter($s['correct'], fn ($id) => $id !== $pid));
                } else {
                    $s['correct'][] = $pid;
                }
                return;

            case 'validate':
                $ctx->requireHost();
                if ($s['phase'] !== 'answer') throw new GameError('Révèle d’abord la réponse.');
                foreach ($s['correct'] as $id) {
                    $s['tally'][$id] = ($s['tally'][$id] ?? 0) + 1;
                }
                $s['history'][] = ['round' => $s['round'], 'removerId' => $s['removerId'], 'removed' => $s['objects'][$s['removedIndex']], 'correct' => $s['correct']];
                if ($s['round'] < $s['rounds']) {
                    $s['phase'] = 'roundEnd';
                    return;
                }
                $s['phase'] = 'done';
                $awards = [];
                foreach ($ctx->players as $p) {
                    $n = $s['tally'][$p['id']] ?? 0;
                    if ($n > 0) {
                        $awards[] = ['playerId' => $p['id'], 'points' => $n, 'reason' => $n > 1 ? "$n bonnes réponses" : '1 bonne réponse'];
                    }
                }
                $ctx->finish($awards);
                return;

            case 'nextRound':
                $ctx->requireHost();
                if ($s['phase'] !== 'roundEnd') throw new GameError('La manche n’est pas finie.');
                $s['round']++;
                $s['removerId'] = $this->nextRemover($ctx->players, $s['removerId']);
                $s['removedIndex'] = null;
                $s['correct'] = [];
                $s['guesses'] = [];
                $s['observeStartedAt'] = null;
                $s['phase'] = 'ready';
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        $known = in_array($s['phase'], ['answer', 'roundEnd', 'done'], true);
        $v = [
            'phase' => $s['phase'],
            'youngest' => $s['youngest'],
            'suggested' => self::SUGGESTED[$s['youngest']],
            'ideas' => $s['phase'] === 'setup' ? Objects::IDEAS : null,
            'objects' => $s['objects'],
            'rounds' => $s['rounds'],
            'round' => $s['round'],
            'observeSeconds' => $s['observeSeconds'],
            'observeStartedAt' => $s['observeStartedAt'],
            'removerId' => $s['removerId'],
            // La réponse n'est envoyée qu'une fois révélée.
            'removedIndex' => $known ? $s['removedIndex'] : null,
            'correct' => $known ? $s['correct'] : [],
            'tally' => Util::obj($s['tally']),
            'history' => $s['history'],
        ];
        if ($s['phase'] === 'guess') {
            $v['answered'] = array_map('strval', array_keys($s['guesses']));
            if (!$ctx->isHost() && array_key_exists($ctx->viewer, $s['guesses'])) {
                $v['myGuess'] = $s['guesses'][$ctx->viewer];
            }
        } elseif ($known) {
            $v['guesses'] = Util::obj($s['guesses']);
        }
        return $v;
    }
}
