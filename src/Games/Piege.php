<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;
use OnJoue\GameError;
use OnJoue\Util;

/**
 * Question piège : pendant 20 secondes, un joueur répond aux questions du groupe
 * sans prononcer le mot interdit. 2 points s'il tient jusqu'au bout.
 */
final class Piege implements Game
{
    public const SECONDS = 20;
    public const POINTS = 2;

    public function meta(): array
    {
        return [
            'id' => 'piege',
            'name' => 'Question piège',
            'emoji' => '🗣️',
            'tagline' => '20 secondes sans dire le mot interdit',
            'minPlayers' => 2,
            'pointsLabel' => 'Tenir jusqu’au bout : 2 points',
            'rules' => [
                'enfant' => [
                    'Chacun son tour, tu dois répondre aux questions des autres…',
                    '… sans jamais dire « oui » !',
                    'Les autres essaient de te piéger pendant 20 secondes.',
                    'Si tu tiens jusqu’au bout : 2 points.',
                ],
                'ado' => [
                    'Pendant 20 secondes, réponds aux questions du groupe sans dire le mot interdit.',
                    'Réponds vite : pas le droit de rester muet.',
                    'Tenu jusqu’au bout : 2 points.',
                ],
                'adulte' => [
                    'Le joueur du tour répond 20 secondes aux questions du groupe en évitant un mot (« oui », « non », « euh »…).',
                    'Il doit répondre vite ; les autres enchaînent les pièges.',
                    'S’il tient jusqu’au bout : 2 points.',
                ],
            ],
        ];
    }

    private function deal(array &$s, Ctx $ctx): void
    {
        $actor = $ctx->player($s['order'][$s['index']]);
        $words = Cards::PIEGE_MOTS[$actor['age']];
        $s['word'] = $words[$s['index'] % count($words)];
        $questions = array_slice(Util::shuffle(Cards::PIEGE_QUESTIONS[$s['word']]), 0, 3);
        $s['questions'] = array_map(fn ($q) => str_replace('{nom}', $actor['name'], $q), $questions);
        $s['startedAt'] = null;
        $s['phase'] = 'ready';
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $s = ['order' => array_column(Util::shuffle($players), 'id'), 'index' => 0, 'history' => [], 'tally' => []];
        $this->deal($s, $ctx);
        return $s;
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        $ctx->requireHost();
        switch ($a['type'] ?? '') {
            case 'start':
                if ($s['phase'] !== 'ready') throw new GameError('Le chrono est déjà lancé.');
                $s['phase'] = 'playing';
                $s['startedAt'] = $ctx->now;
                return;
            case 'result':
                if ($s['phase'] !== 'playing') throw new GameError('Lance d’abord le chrono.');
                $held = !empty($a['held']);
                if ($held && $ctx->now < $s['startedAt'] + self::SECONDS * 1000 - 1500) throw new GameError('Les 20 secondes ne sont pas finies !');
                $actorId = $s['order'][$s['index']];
                $s['history'][] = ['actorId' => $actorId, 'word' => $s['word'], 'held' => $held];
                if ($held) $s['tally'][$actorId] = ($s['tally'][$actorId] ?? 0) + self::POINTS;
                $s['index']++;
                if ($s['index'] < count($s['order'])) {
                    $this->deal($s, $ctx);
                    return;
                }
                $s['phase'] = 'done';
                $awards = [];
                foreach ($s['order'] as $id) {
                    if (!empty($s['tally'][$id])) $awards[] = ['playerId' => $id, 'points' => $s['tally'][$id], 'reason' => 'A tenu 20 secondes sans tomber dans le piège'];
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
            'order' => $s['order'],
            'index' => $s['index'],
            'actorId' => $s['order'][$s['index']] ?? null,
            'word' => $s['phase'] === 'done' ? null : $s['word'],
            'questions' => $s['phase'] === 'done' ? [] : $s['questions'],
            'seconds' => self::SECONDS,
            'startedAt' => $s['startedAt'],
            'history' => $s['history'],
            'tally' => Util::obj($s['tally']),
        ];
    }
}
