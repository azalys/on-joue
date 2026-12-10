<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;
use OnJoue\GameError;
use OnJoue\Util;

/**
 * Le petit bac express : une lettre, trois catégories, un chrono court.
 * Une réponse vaut 1 point si elle commence par la lettre et que personne d'autre n'a la même.
 */
final class PetitBac implements Game
{
    public const SECONDS = ['enfant' => 60, 'ado' => 45, 'adulte' => 30];
    public const CATEGORIES = 3;

    public function meta(): array
    {
        return [
            'id' => 'petitbac',
            'name' => 'Le petit bac express',
            'emoji' => '🔤',
            'tagline' => 'Une lettre, trois catégories, top chrono !',
            'minPlayers' => 2,
            'pointsLabel' => 'Réponse juste et unique : 1 point',
            'rules' => [
                'enfant' => [
                    'La tablette tire une lettre et trois catégories.',
                    'Trouve un mot pour chaque catégorie qui commence par la lettre.',
                    'Si quelqu’un a écrit le même mot que toi, il ne compte pas !',
                    '1 point par bon mot.',
                ],
                'ado' => [
                    'Une lettre, trois catégories, quelques secondes pour tout remplir (en secret).',
                    'Les réponses en double ne comptent pas.',
                    '1 point par réponse juste et unique. Deux manches.',
                ],
                'adulte' => [
                    'Une lettre, trois catégories, 30 secondes (plus si des jeunes jouent).',
                    'Chacun remplit en secret, sur son téléphone ou à son tour sur la tablette.',
                    'Doublons et mots hors lettre écartés ; l’hôte peut refuser une réponse douteuse.',
                    '1 point par réponse juste et unique. Deux manches.',
                ],
            ],
        ];
    }

    /** Forme comparable : minuscules, sans accents ni article ni ponctuation. */
    public static function norm(string $s): string
    {
        $s = mb_strtolower(trim($s), 'UTF-8');
        $s = strtr($s, [
            'à' => 'a', 'â' => 'a', 'ä' => 'a', 'á' => 'a', 'ã' => 'a', 'ç' => 'c', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
            'î' => 'i', 'ï' => 'i', 'í' => 'i', 'ô' => 'o', 'ö' => 'o', 'ó' => 'o', 'ù' => 'u', 'û' => 'u', 'ü' => 'u', 'ú' => 'u',
            'ÿ' => 'y', 'œ' => 'oe', 'æ' => 'ae', '’' => "'",
        ]);
        $s = preg_replace("/^(le |la |les |l'|un |une |des |du |de la |de l')/", '', $s) ?? $s;
        return preg_replace('/[^a-z0-9]/', '', $s) ?? '';
    }

    private function newRound(array &$s): void
    {
        $letters = array_values(array_diff(Cards::LETTRES, $s['usedLetters']));
        $s['letter'] = Util::pick($letters ?: Cards::LETTRES);
        $s['usedLetters'][] = $s['letter'];
        $s['categories'] = array_slice(Util::shuffle(Cards::PETITBAC[$s['youngest']]), 0, self::CATEGORIES);
        $s['answers'] = [];
        $s['rejected'] = [];
        $s['phase'] = 'write';
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $youngest = Util::youngestAge($players);
        $s = ['order' => array_column($players, 'id'), 'youngest' => $youngest, 'seconds' => self::SECONDS[$youngest], 'round' => 1, 'rounds' => 2, 'usedLetters' => [], 'history' => [], 'tally' => []];
        $this->newRound($s);
        return $s;
    }

    /** Statut de chaque réponse : ok, empty (vide), letter (mauvaise lettre), dup (doublon), refused (refusée par l'hôte). */
    private function statuses(array $s): array
    {
        $out = [];
        for ($i = 0; $i < self::CATEGORIES; $i++) {
            $count = [];
            foreach ($s['order'] as $id) {
                $n = self::norm($s['answers'][$id][$i] ?? '');
                if ($n !== '' && !in_array($i, $s['rejected'][$id] ?? [], true) && strtolower($n[0]) === strtolower($s['letter'])) $count[$n] = ($count[$n] ?? 0) + 1;
            }
            foreach ($s['order'] as $id) {
                $raw = $s['answers'][$id][$i] ?? '';
                $n = self::norm($raw);
                if ($n === '') $st = 'empty';
                elseif (in_array($i, $s['rejected'][$id] ?? [], true)) $st = 'refused';
                elseif (strtolower($n[0]) !== strtolower($s['letter'])) $st = 'letter';
                elseif ($count[$n] > 1) $st = 'dup';
                else $st = 'ok';
                $out[$id][$i] = $st;
            }
        }
        return $out;
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        $pid = $a['playerId'] ?? null;
        switch ($a['type'] ?? '') {
            case 'submit':
                if ($s['phase'] !== 'write') throw new GameError('Le temps est écoulé pour cette manche.');
                if (!in_array($pid, $s['order'], true) || !$ctx->canActFor($pid)) throw new GameError('Ce n’est pas ton tour.');
                if (isset($s['answers'][$pid])) throw new GameError('Tes réponses sont déjà envoyées.');
                $list = is_array($a['answers'] ?? null) ? array_values($a['answers']) : [];
                $s['answers'][$pid] = array_map(fn ($i) => Util::cleanText(is_string($list[$i] ?? null) ? $list[$i] : '', 40), range(0, self::CATEGORIES - 1));
                foreach ($s['order'] as $id) {
                    if (!isset($s['answers'][$id])) return;
                }
                $s['phase'] = 'check';
                return;
            case 'toggle':
                $ctx->requireHost();
                $i = Util::intOrNull($a['index'] ?? null);
                if ($s['phase'] !== 'check' || !isset($s['answers'][$pid]) || $i === null || $i < 0 || $i >= self::CATEGORIES) throw new GameError('Réponse inconnue.');
                $r = $s['rejected'][$pid] ?? [];
                $s['rejected'][$pid] = in_array($i, $r, true) ? array_values(array_diff($r, [$i])) : [...$r, $i];
                return;
            case 'validate':
                $ctx->requireHost();
                if ($s['phase'] !== 'check') throw new GameError('Les réponses ne sont pas toutes arrivées.');
                $points = [];
                foreach ($this->statuses($s) as $id => $list) {
                    $points[$id] = count(array_filter($list, fn ($st) => $st === 'ok'));
                    if ($points[$id]) $s['tally'][$id] = ($s['tally'][$id] ?? 0) + $points[$id];
                }
                $s['history'][] = ['round' => $s['round'], 'letter' => $s['letter'], 'points' => Util::obj($points)];
                if ($s['round'] < $s['rounds']) {
                    $s['phase'] = 'roundEnd';
                    return;
                }
                $s['phase'] = 'done';
                $awards = [];
                foreach ($s['order'] as $id) {
                    $n = $s['tally'][$id] ?? 0;
                    if ($n > 0) $awards[] = ['playerId' => $id, 'points' => $n, 'reason' => $n > 1 ? "$n réponses uniques" : '1 réponse unique'];
                }
                $ctx->finish($awards);
                return;
            case 'nextRound':
                $ctx->requireHost();
                if ($s['phase'] !== 'roundEnd') throw new GameError('La manche n’est pas finie.');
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
            'letter' => $s['letter'],
            'categories' => $s['categories'],
            'seconds' => $s['seconds'],
            'submitted' => array_map('strval', array_keys($s['answers'])),
            'history' => $s['history'],
            'tally' => Util::obj($s['tally']),
        ];
        // Pendant l'écriture, les réponses restent secrètes ; ensuite tout le monde les voit.
        if ($s['phase'] !== 'write') {
            $v['answers'] = Util::obj($s['answers']);
            $v['statuses'] = Util::obj($this->statuses($s));
        }
        return $v;
    }
}
