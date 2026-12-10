<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Phrases;
use OnJoue\GameError;
use OnJoue\Util;

/**
 * Le train des dessins : chaque contribution est un « wagon ».
 * Wagon 0 = phrase de départ, puis on alterne dessin / description.
 * Chaque joueur ne voit que le wagon précédent.
 */
final class Dessin implements Game
{
    /** Temps de dessin conseillé selon l'âge du dessinateur (limite douce). */
    public const DRAW_SECONDS = ['enfant' => 90, 'ado' => 75, 'adulte' => 60];
    private const MAX_DRAWING_CHARS = 900000;

    public function meta(): array
    {
        return [
            'id' => 'dessin',
            'name' => 'Le dessin qui déraille',
            'emoji' => '🚂',
            'tagline' => 'Phrase, dessin, phrase… jusqu’où ira le train ?',
            'minPlayers' => 2,
            'pointsLabel' => 'Le wagon qui a fait dérailler le train : 1 point',
            'rules' => [
                'enfant' => [
                    'Le premier joueur choisit une phrase.',
                    'Le suivant la dessine, le suivant devine le dessin… chacun son tour !',
                    'Tu ne vois que ce que la personne d’avant a fait.',
                    'À la fin, on regarde tout le train et on montre où ça a déraillé.',
                ],
                'ado' => [
                    'Une phrase de départ, puis on alterne : dessin, description, dessin…',
                    'Chacun ne voit que le wagon précédent.',
                    'À la fin, on rejoue le train et on désigne le wagon du déraillement : 1 point pour son auteur.',
                ],
                'adulte' => [
                    'Chaque contribution est un wagon : phrase, puis dessin, puis description…',
                    'Chacun ne voit que le wagon précédent, rien d’autre.',
                    'On rejoue tout le train, puis on désigne le passage où tout a déraillé.',
                    'Le wagon choisi rapporte 1 point à son auteur.',
                ],
            ],
        ];
    }

    private function ideas(string $age, array $exclude = []): array
    {
        $pool = array_values(array_diff(Phrases::LIST[$age], $exclude));
        return array_slice(Util::shuffle(count($pool) >= 3 ? $pool : Phrases::LIST[$age]), 0, 3);
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $n = count($players);
        $start = (int) floor(Util::rand() * $n);
        $order = [];
        for ($i = 0; $i < $n; $i++) {
            $order[] = $players[($start + $i) % $n]['id'];
        }
        $contributions = $n >= 3 ? $n : 4;
        $slots = [['kind' => 'phrase', 'authorId' => $order[0], 'content' => null]];
        for ($k = 1; $k <= $contributions; $k++) {
            $slots[] = ['kind' => $k % 2 === 1 ? 'drawing' : 'text', 'authorId' => $order[$k % $n], 'content' => null];
        }
        $firstAge = $ctx->player($order[0])['age'];
        return ['phase' => 'chain', 'slots' => $slots, 'current' => 0, 'ideas' => $this->ideas($firstAge), 'replayIndex' => 0, 'derailed' => null];
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        switch ($a['type'] ?? '') {
            case 'ideas':
                if ($s['phase'] !== 'chain' || $s['current'] !== 0) throw new GameError('La phrase est déjà choisie.');
                $author = $s['slots'][0]['authorId'];
                if (!$ctx->canActFor($author)) throw new GameError('Ce n’est pas ton tour.');
                $s['ideas'] = $this->ideas($ctx->player($author)['age'], $s['ideas']);
                return;

            case 'submit':
                if ($s['phase'] !== 'chain') throw new GameError('Le train est complet.');
                $slot = &$s['slots'][$s['current']];
                if (($a['playerId'] ?? null) !== $slot['authorId'] || !$ctx->canActFor($slot['authorId'])) {
                    throw new GameError('Ce n’est pas ton tour.');
                }
                $content = $a['content'] ?? null;
                if ($slot['kind'] === 'drawing') {
                    if (!is_string($content) || !preg_match('#^data:image/(png|jpeg|webp);base64,#', $content)) throw new GameError('Dessin invalide.');
                    if (strlen($content) > self::MAX_DRAWING_CHARS) throw new GameError('Dessin trop lourd.');
                } else {
                    $content = Util::cleanText(is_string($content) ? $content : '', 1000);
                    if (mb_strlen($content) < 2) throw new GameError('Écris au moins quelques lettres.');
                    if (mb_strlen($content) > 120) throw new GameError('120 caractères maximum.');
                }
                $slot['content'] = $content;
                unset($slot);
                $s['current']++;
                if ($s['current'] >= count($s['slots'])) {
                    $s['phase'] = 'replay';
                    $s['replayIndex'] = 0;
                }
                return;

            case 'next':
                $ctx->requireHost();
                if ($s['phase'] !== 'replay') throw new GameError('Pas de rediffusion en cours.');
                if ($s['replayIndex'] < count($s['slots']) - 1) {
                    $s['replayIndex']++;
                } else {
                    $s['phase'] = 'vote';
                }
                return;

            case 'derail':
                $ctx->requireHost();
                if ($s['phase'] !== 'vote') throw new GameError('Regardez d’abord tout le train.');
                $k = Util::intOrNull($a['slot'] ?? null);
                if ($k === null || $k < 1 || $k >= count($s['slots'])) throw new GameError('Choisis un passage du train.');
                $s['derailed'] = $k;
                $s['phase'] = 'done';
                $ctx->finish([['playerId' => $s['slots'][$k]['authorId'], 'points' => 1, 'reason' => 'A fait dérailler le train (wagon ' . ($k + 1) . ')']]);
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        $outline = [];
        foreach ($s['slots'] as $i => $sl) {
            $outline[] = ['kind' => $sl['kind'], 'authorId' => $sl['authorId'], 'done' => $i < $s['current']];
        }
        if ($s['phase'] === 'chain') {
            $i = $s['current'];
            $slot = $s['slots'][$i];
            $visible = $ctx->canSee($slot['authorId']);
            $prev = null;
            if ($visible && $i > 0) {
                $prev = ['kind' => $s['slots'][$i - 1]['kind'], 'content' => $s['slots'][$i - 1]['content']];
            }
            return [
                'phase' => 'chain',
                'outline' => $outline,
                'current' => $i,
                'turn' => [
                    'index' => $i,
                    'authorId' => $slot['authorId'],
                    'kind' => $slot['kind'],
                    'visible' => $visible,
                    'seconds' => self::DRAW_SECONDS[$ctx->player($slot['authorId'])['age']],
                    // Seule la contribution précédente est envoyée, et seulement à son destinataire.
                    'prev' => $prev,
                    'ideas' => $visible && $i === 0 ? $s['ideas'] : null,
                ],
            ];
        }
        $upto = $s['phase'] === 'replay' ? $s['replayIndex'] : count($s['slots']) - 1;
        $slots = [];
        foreach (array_slice($s['slots'], 0, $upto + 1) as $sl) {
            $slots[] = ['kind' => $sl['kind'], 'authorId' => $sl['authorId'], 'content' => $sl['content']];
        }
        return ['phase' => $s['phase'], 'outline' => $outline, 'replayIndex' => $s['replayIndex'], 'slots' => $slots, 'derailed' => $s['derailed']];
    }
}
