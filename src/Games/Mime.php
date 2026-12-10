<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;

final class Mime extends CardTurn
{
    public function meta(): array
    {
        return [
            'id' => 'mime',
            'name' => 'Mime minute',
            'emoji' => '🎭',
            'tagline' => '20 secondes pour mimer, sans un mot !',
            'minPlayers' => 2,
            'pointsLabel' => 'Mot trouvé : 1 point au mime, 1 à qui devine',
            'rules' => [
                'enfant' => [
                    'Chacun son tour, tu reçois un mot secret.',
                    'Tu as 20 secondes pour le mimer, sans parler !',
                    'Les autres crient leurs idées.',
                    'Si quelqu’un trouve : 1 point pour toi et 1 point pour lui.',
                ],
                'ado' => [
                    'À tour de rôle, un joueur reçoit un mot ou une scène à mimer.',
                    '20 secondes, aucun son, aucun mot.',
                    'Trouvé : 1 point au mime et 1 à celui qui devine.',
                ],
                'adulte' => [
                    'Chacun reçoit discrètement une scène à mimer, adaptée à son âge.',
                    '20 secondes de mime, sans parler ni montrer d’objet.',
                    'L’hôte désigne qui a trouvé : 1 point pour le mime, 1 pour la personne qui devine.',
                ],
            ],
        ];
    }

    protected function draw(string $age, array $used): array
    {
        $word = self::pickUnused(Cards::MIME[$age], $used, fn ($w) => $w);
        return ['key' => $word, 'word' => $word, 'forbidden' => []];
    }

    protected function seconds(string $age): int
    {
        return 20;
    }
}
