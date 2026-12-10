<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;

final class Interdit extends CardTurn
{
    public function meta(): array
    {
        return [
            'id' => 'interdit',
            'name' => 'Le mot interdit',
            'emoji' => '🚫',
            'tagline' => 'Fais deviner… sans dire les mots interdits !',
            'minPlayers' => 2,
            'pointsLabel' => 'Mot trouvé : 1 point à qui fait deviner, 1 à qui trouve',
            'rules' => [
                'enfant' => [
                    'Tu reçois un mot à faire deviner.',
                    'Explique-le avec tes mots… mais sans dire le mot interdit !',
                    'Si quelqu’un trouve : 1 point pour toi et 1 point pour lui.',
                ],
                'ado' => [
                    'Fais deviner un mot sans prononcer les 3 mots interdits.',
                    'Pas de geste, pas de « ça commence par… ».',
                    'Trouvé : 1 point pour toi, 1 pour celui qui trouve. Mot interdit dit : 0 point.',
                ],
                'adulte' => [
                    'Faites deviner le mot sans dire les 3 mots interdits (les plus jeunes n’en ont qu’un).',
                    'Les autres surveillent : un mot interdit prononcé et la carte est perdue.',
                    'Trouvé : 1 point à qui fait deviner, 1 à qui trouve.',
                ],
            ],
        ];
    }

    protected function draw(string $age, array $used): array
    {
        [$word, $forbidden] = self::pickUnused(Cards::INTERDIT[$age], $used, fn ($c) => $c[0]);
        // Pour les plus jeunes, un seul mot interdit.
        return ['key' => $word, 'word' => $word, 'forbidden' => $age === 'enfant' ? array_slice($forbidden, 0, 1) : $forbidden];
    }

    protected function seconds(string $age): int
    {
        return $age === 'enfant' ? 90 : 60;
    }

    protected function hasFoul(): bool
    {
        return true;
    }
}
