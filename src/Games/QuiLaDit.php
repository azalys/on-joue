<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;
use OnJoue\GameError;
use OnJoue\Util;

/**
 * Qui l'a dit ? : chacun écrit en secret une anecdote vraie, la tablette les lit
 * dans le désordre et on devine l'auteur. 1 point par bonne réponse ;
 * l'auteur gagne 1 point si personne n'a trouvé.
 */
final class QuiLaDit implements Game
{
    public function meta(): array
    {
        return [
            'id' => 'quiladit',
            'name' => 'Qui l’a dit ?',
            'emoji' => '🙈',
            'tagline' => 'Des anecdotes secrètes… mais de qui ?',
            'minPlayers' => 3,
            'pointsLabel' => 'Bonne réponse : 1 point · Personne n’a trouvé : 1 point à l’auteur',
            'rules' => [
                'enfant' => [
                    'Chacun écrit en secret une petite histoire vraie sur lui.',
                    'La tablette les lit dans le désordre.',
                    'Devine qui l’a écrite ! 1 point si tu trouves.',
                ],
                'ado' => [
                    'Chacun écrit en secret une anecdote vraie (une idée est proposée).',
                    'Les anecdotes sont lues dans le désordre : devinez l’auteur.',
                    '1 point par bonne réponse ; si personne ne trouve, 1 point pour l’auteur.',
                ],
                'adulte' => [
                    'Chacun écrit discrètement une anecdote vraie sur lui-même.',
                    'La tablette les lit une par une ; chacun annonce son suspect, puis on révèle.',
                    '1 point par bonne réponse ; l’auteur marque 1 point si personne ne l’a démasqué.',
                ],
            ],
        ];
    }

    private function prompt(string $age, array $exclude = []): string
    {
        $pool = array_values(array_diff(Cards::ANECDOTES[$age], $exclude));
        return Util::pick($pool ?: Cards::ANECDOTES[$age]);
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $prompts = [];
        foreach ($players as $p) $prompts[$p['id']] = $this->prompt($p['age']);
        return ['phase' => 'write', 'order' => array_column($players, 'id'), 'prompts' => $prompts, 'texts' => [], 'queue' => [], 'index' => 0, 'revealed' => false, 'correct' => [], 'history' => [], 'tally' => []];
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        $pid = $a['playerId'] ?? null;
        switch ($a['type'] ?? '') {
            case 'newPrompt':
                if ($s['phase'] !== 'write' || !$ctx->canActFor($pid) || isset($s['texts'][$pid])) throw new GameError('Ce n’est pas le moment.');
                $s['prompts'][$pid] = $this->prompt($ctx->player($pid)['age'], [$s['prompts'][$pid]]);
                return;
            case 'write':
                if ($s['phase'] !== 'write') throw new GameError('Les anecdotes sont déjà écrites.');
                if (!$ctx->canActFor($pid)) throw new GameError('Ce n’est pas ton tour.');
                if (isset($s['texts'][$pid])) throw new GameError('Tu as déjà écrit ton anecdote.');
                $text = Util::cleanText($a['text'] ?? '', 300);
                if (mb_strlen($text) < 5) throw new GameError('Écris au moins une petite phrase.');
                $s['texts'][$pid] = $text;
                foreach ($s['order'] as $id) {
                    if (!isset($s['texts'][$id])) return;
                }
                $s['queue'] = Util::shuffle($s['order']);
                $s['phase'] = 'guess';
                return;
            case 'reveal':
                $ctx->requireHost();
                if ($s['phase'] !== 'guess' || $s['revealed']) throw new GameError('Ce n’est pas le moment.');
                $s['revealed'] = true;
                $s['correct'] = [];
                return;
            case 'toggle':
                $ctx->requireHost();
                $author = $s['queue'][$s['index']] ?? null;
                if ($s['phase'] !== 'guess' || !$s['revealed']) throw new GameError('Révèle d’abord l’auteur.');
                if (!$ctx->player($pid) || $pid === $author) throw new GameError('Ce joueur ne peut pas marquer.');
                $s['correct'] = in_array($pid, $s['correct'], true) ? array_values(array_diff($s['correct'], [$pid])) : [...$s['correct'], $pid];
                return;
            case 'next':
                $ctx->requireHost();
                if ($s['phase'] !== 'guess' || !$s['revealed']) throw new GameError('Révèle d’abord l’auteur.');
                $author = $s['queue'][$s['index']];
                foreach ($s['correct'] as $id) $s['tally'][$id] = ($s['tally'][$id] ?? 0) + 1;
                if (!$s['correct']) $s['tally'][$author] = ($s['tally'][$author] ?? 0) + 1;
                $s['history'][] = ['authorId' => $author, 'text' => $s['texts'][$author], 'correct' => $s['correct']];
                $s['index']++;
                $s['revealed'] = false;
                $s['correct'] = [];
                if ($s['index'] < count($s['queue'])) return;
                $s['phase'] = 'done';
                $awards = [];
                foreach ($s['order'] as $id) {
                    $n = $s['tally'][$id] ?? 0;
                    if ($n > 0) $awards[] = ['playerId' => $id, 'points' => $n, 'reason' => $n > 1 ? "$n points de détective (ou de mystère)" : '1 point de détective (ou de mystère)'];
                }
                $ctx->finish($awards);
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        $v = ['phase' => $s['phase'], 'order' => $s['order'], 'history' => $s['history'], 'tally' => Util::obj($s['tally'])];
        if ($s['phase'] === 'write') {
            $v['written'] = array_map('strval', array_keys($s['texts']));
            $prompts = [];
            foreach ($s['order'] as $id) {
                if ($ctx->canSee($id)) $prompts[$id] = $s['prompts'][$id];
            }
            $v['prompts'] = Util::obj($prompts);
        }
        if ($s['phase'] === 'guess') {
            $author = $s['queue'][$s['index']];
            $v += [
                'index' => $s['index'],
                'total' => count($s['queue']),
                'text' => $s['texts'][$author],
                'revealed' => $s['revealed'],
                // L'auteur n'est envoyé qu'une fois révélé (sauf à l'auteur lui-même).
                'authorId' => $s['revealed'] ? $author : null,
                'mine' => !$ctx->isHost() && $ctx->viewer === $author,
                'correct' => $s['correct'],
            ];
        }
        return $v;
    }
}
