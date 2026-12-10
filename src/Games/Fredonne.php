<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Cards;

final class Fredonne extends CardTurn
{
    public function meta(): array
    {
        return [
            'id' => 'fredonne',
            'name' => 'Fredonne-moi ça',
            'emoji' => '🎵',
            'tagline' => 'Fredonne une chanson… sans les paroles !',
            'minPlayers' => 2,
            'pointsLabel' => 'Chanson trouvée : 1 point à qui fredonne, 1 à qui trouve',
            'rules' => [
                'enfant' => [
                    'Tu reçois une chanson secrète.',
                    'Fredonne-la avec « mmm » ou « lalala », sans dire les paroles !',
                    'Si quelqu’un trouve : 1 point pour toi et 1 point pour lui.',
                ],
                'ado' => [
                    'Une chanson ou un générique secret à fredonner, sans les paroles.',
                    '30 secondes pour la faire reconnaître.',
                    'Trouvé : 1 point pour toi, 1 pour celui qui trouve.',
                ],
                'adulte' => [
                    'Chacun reçoit un titre à fredonner, adapté à son âge, sans prononcer les paroles.',
                    '30 secondes ; « mmm », « lalala » et sifflements autorisés.',
                    'Trouvé : 1 point à qui fredonne, 1 à qui trouve.',
                ],
            ],
        ];
    }

    protected function draw(string $age, array $used): array
    {
        $title = self::pickUnused(Cards::FREDONNE[$age], $used, fn ($t) => $t);
        return ['key' => $title, 'word' => $title, 'forbidden' => []];
    }

    protected function seconds(string $age): int
    {
        return 30;
    }
}
