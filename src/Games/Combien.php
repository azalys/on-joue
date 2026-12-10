<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;
use OnJoue\GameError;
use OnJoue\Util;

/**
 * À combien près ? : chacun annonce une estimation, puis on compte pour de vrai.
 * 2 points à la personne la plus proche (ex æquo compris), sur plusieurs manches.
 */
final class Combien implements Game
{
    public const WIN_POINTS = 2;
    private const MAX_VALUE = 1000000;

    public function meta(): array
    {
        return [
            'id' => 'combien',
            'name' => 'À combien près ?',
            'emoji' => '🔢',
            'tagline' => 'Estime, puis on compte pour de vrai !',
            'minPlayers' => 2,
            'pointsLabel' => 'Le plus proche : 2 points (ex æquo compris)',
            'rules' => [
                'enfant' => [
                    'La tablette pose une question, par exemple « Combien de pas jusqu’à la porte ? ».',
                    'Chacun dit son chiffre.',
                    'Puis on compte pour de vrai, tous ensemble !',
                    'Le plus proche gagne 2 points.',
                ],
                'ado' => [
                    'Une estimation à faire sur la maison.',
                    'Chacun donne son chiffre (en secret sur son téléphone, ou à voix haute).',
                    'On vérifie pour de vrai : 2 points au plus proche.',
                ],
                'adulte' => [
                    'La tablette lance une estimation sur la maison ou la pièce.',
                    'Chacun annonce son chiffre, puis on mesure ou on compte pour de vrai.',
                    '2 points à la personne la plus proche, ex æquo compris. Trois manches.',
                ],
            ],
        ];
    }

    private function newRound(array &$s): void
    {
        $pool = array_values(array_diff(Cards::ESTIMATIONS[$s['youngest']], $s['used']));
        $s['question'] = Util::pick($pool ?: Cards::ESTIMATIONS[$s['youngest']]);
        $s['used'][] = $s['question'];
        $s['answers'] = [];
        $s['real'] = null;
        $s['phase'] = 'answers';
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $s = ['order' => array_column($players, 'id'), 'youngest' => Util::youngestAge($players), 'round' => 1, 'rounds' => 3, 'used' => [], 'history' => [], 'tally' => []];
        $this->newRound($s);
        return $s;
    }

    private static function number($raw): ?int
    {
        $n = Util::intOrNull(is_string($raw) ? trim($raw) : $raw);
        return $n !== null && $n >= 0 && $n <= self::MAX_VALUE ? $n : null;
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        switch ($a['type'] ?? '') {
            case 'answers':
                if ($s['phase'] !== 'answers') throw new GameError('Les réponses sont déjà fermées.');
                $values = is_array($a['values'] ?? null) ? $a['values'] : [];
                foreach ($values as $pid => $raw) {
                    $pid = (string) $pid;
                    if (!in_array($pid, $s['order'], true) || !$ctx->canActFor($pid)) throw new GameError('Ce n’est pas ta réponse.');
                    $n = self::number($raw);
                    if ($n === null) throw new GameError('Donne un nombre entier positif.');
                    $s['answers'][$pid] = $n;
                }
                return;
            case 'newQuestion':
                $ctx->requireHost();
                if ($s['phase'] !== 'answers' || $s['answers']) throw new GameError('Trop tard : des réponses sont déjà données.');
                $this->newRound($s);
                return;
            case 'reveal':
                $ctx->requireHost();
                if ($s['phase'] !== 'answers') throw new GameError('Ce n’est pas le moment.');
                foreach ($s['order'] as $id) {
                    if (!array_key_exists($id, $s['answers'])) throw new GameError('Tout le monde n’a pas encore répondu.');
                }
                $real = self::number($a['real'] ?? null);
                if ($real === null) throw new GameError('Indique le vrai nombre.');
                $s['real'] = $real;
                $best = min(array_map(fn ($id) => abs($s['answers'][$id] - $real), $s['order']));
                $winners = array_values(array_filter($s['order'], fn ($id) => abs($s['answers'][$id] - $real) === $best));
                foreach ($winners as $id) $s['tally'][$id] = ($s['tally'][$id] ?? 0) + self::WIN_POINTS;
                $s['history'][] = ['round' => $s['round'], 'question' => $s['question'], 'real' => $real, 'answers' => $s['answers'], 'winners' => $winners];
                if ($s['round'] < $s['rounds']) {
                    $s['phase'] = 'result';
                    return;
                }
                $s['phase'] = 'done';
                $awards = [];
                foreach ($s['order'] as $id) {
                    $n = $s['tally'][$id] ?? 0;
                    if ($n > 0) $awards[] = ['playerId' => $id, 'points' => $n, 'reason' => $n > self::WIN_POINTS ? ($n / self::WIN_POINTS) . ' estimations gagnantes' : 'Estimation la plus proche'];
                }
                $ctx->finish($awards);
                return;
            case 'nextRound':
                $ctx->requireHost();
                if ($s['phase'] !== 'result') throw new GameError('La manche n’est pas finie.');
                $s['round']++;
                $this->newRound($s);
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        $v = [
            'phase' => $s['phase'],
            'order' => $s['order'],
            'round' => $s['round'],
            'rounds' => $s['rounds'],
            'question' => $s['question'],
            'answered' => array_map('strval', array_keys($s['answers'])),
            'history' => $s['history'],
            'tally' => Util::obj($s['tally']),
        ];
        // Tant qu'on n'a pas compté, chacun ne voit que les estimations qu'il a le droit de voir.
        $visible = [];
        foreach ($s['answers'] as $id => $n) {
            if ($s['phase'] !== 'answers' || $ctx->canSee((string) $id)) $visible[(string) $id] = $n;
        }
        $v['answers'] = Util::obj($visible);
        return $v;
    }
}
