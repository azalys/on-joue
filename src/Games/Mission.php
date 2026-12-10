<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\Content\Missions;
use OnJoue\GameError;
use OnJoue\Util;

final class Mission implements Game
{
    public const MAX_CHANGES = 2;
    public const POINTS = 2;

    public function meta(): array
    {
        return [
            'id' => 'mission',
            'name' => 'Mission secrète',
            'emoji' => '🕵️',
            'tagline' => 'Un défi secret à réussir pendant le repas',
            'minPlayers' => 2,
            'pointsLabel' => 'Mission réussie : 2 points',
            'rules' => [
                'enfant' => [
                    'Chacun reçoit une mission secrète.',
                    'Réussis-la pendant le repas sans qu’on te repère !',
                    'À la fin, on révèle les missions. Réussie = 2 points.',
                ],
                'ado' => [
                    'Chacun reçoit une mission secrète, adaptée à son âge.',
                    'Accomplis-la pendant le repas, l’air de rien.',
                    'Révélation à la fin : chaque mission réussie vaut 2 points.',
                ],
                'adulte' => [
                    'Chacun reçoit discrètement un défi à accomplir pendant le repas.',
                    'Vous pouvez changer de mission deux fois avant de l’accepter.',
                    'À la fin, l’hôte révèle et valide les missions : 2 points par réussite.',
                ],
            ],
        ];
    }

    private function draw(string $age, array &$used): string
    {
        $pool = array_values(array_diff(Missions::LIST[$age], $used));
        $text = Util::pick($pool ?: Missions::LIST[$age]);
        $used[] = $text;
        return $text;
    }

    public function setup(array $players, Ctx $ctx): array
    {
        $used = [];
        $missions = [];
        foreach ($players as $p) {
            $missions[$p['id']] = ['text' => $this->draw($p['age'], $used), 'changes' => 0, 'accepted' => false];
        }
        return [
            'phase' => 'deal',
            'order' => array_column($players, 'id'),
            'missions' => $missions,
            'used' => $used,
            'reveal' => ['index' => 0, 'shown' => false],
            'results' => [],
        ];
    }

    public function act(array &$s, array $a, Ctx $ctx): void
    {
        $pid = $a['playerId'] ?? null;
        switch ($a['type'] ?? '') {
            case 'change':
                if ($s['phase'] !== 'deal') throw new GameError('Trop tard pour changer de mission.');
                if (!$ctx->canActFor($pid)) throw new GameError('Ce n’est pas ta mission.');
                $m = &$s['missions'][$pid];
                if ($m['accepted']) throw new GameError('Mission déjà acceptée.');
                if ($m['changes'] >= self::MAX_CHANGES) throw new GameError('Plus de changement possible.');
                $m['text'] = $this->draw($ctx->player($pid)['age'], $s['used']);
                $m['changes']++;
                return;

            case 'accept':
                if ($s['phase'] !== 'deal') throw new GameError('Les missions sont déjà distribuées.');
                if (!$ctx->canActFor($pid)) throw new GameError('Ce n’est pas ta mission.');
                $s['missions'][$pid]['accepted'] = true;
                foreach ($s['order'] as $id) {
                    if (!$s['missions'][$id]['accepted']) return;
                }
                $s['phase'] = 'meal';
                return;

            case 'startReveal':
                $ctx->requireHost();
                if ($s['phase'] !== 'meal') throw new GameError('Tout le monde n’a pas encore sa mission.');
                $s['phase'] = 'reveal';
                $s['reveal'] = ['index' => 0, 'shown' => false];
                return;

            case 'show':
                $ctx->requireHost();
                if ($s['phase'] !== 'reveal') throw new GameError('Pas de révélation en cours.');
                $s['reveal']['shown'] = true;
                return;

            case 'judge':
                $ctx->requireHost();
                if ($s['phase'] !== 'reveal' || !$s['reveal']['shown']) throw new GameError('Révèle d’abord la mission.');
                $current = $s['order'][$s['reveal']['index']];
                $s['results'][$current] = !empty($a['success']);
                $s['reveal'] = ['index' => $s['reveal']['index'] + 1, 'shown' => false];
                if ($s['reveal']['index'] >= count($s['order'])) {
                    $s['phase'] = 'done';
                    $awards = [];
                    foreach ($s['order'] as $id) {
                        if (!empty($s['results'][$id])) {
                            $awards[] = ['playerId' => $id, 'points' => self::POINTS, 'reason' => 'Mission réussie'];
                        }
                    }
                    $ctx->finish($awards);
                }
                return;
        }
        throw new GameError('Action inconnue.');
    }

    public function view(array $s, Ctx $ctx): array
    {
        $accepted = [];
        foreach ($s['order'] as $id) {
            $accepted[$id] = $s['missions'][$id]['accepted'];
        }
        $v = ['phase' => $s['phase'], 'order' => $s['order'], 'accepted' => Util::obj($accepted), 'maxChanges' => self::MAX_CHANGES];
        if ($s['phase'] === 'deal' || $s['phase'] === 'meal') {
            $secrets = [];
            foreach ($s['order'] as $id) {
                if ($ctx->canSee($id)) {
                    $m = $s['missions'][$id];
                    $secrets[$id] = ['text' => $m['text'], 'changesLeft' => self::MAX_CHANGES - $m['changes']];
                }
            }
            $v['secrets'] = Util::obj($secrets);
        }
        $revealed = function (int $upto) use ($s): array {
            $out = [];
            foreach (array_slice($s['order'], 0, $upto) as $id) {
                $out[] = ['id' => $id, 'text' => $s['missions'][$id]['text']];
            }
            return $out;
        };
        if ($s['phase'] === 'reveal') {
            $pid = $s['order'][$s['reveal']['index']];
            $v['reveal'] = [
                'index' => $s['reveal']['index'],
                'playerId' => $pid,
                'shown' => $s['reveal']['shown'],
                'text' => $s['reveal']['shown'] ? $s['missions'][$pid]['text'] : null,
            ];
            $v['results'] = Util::obj($s['results']);
            $v['revealed'] = $revealed($s['reveal']['index']);
            if (!$ctx->isHost()) {
                $v['myMission'] = $s['missions'][$ctx->viewer]['text'] ?? null;
            }
        }
        if ($s['phase'] === 'done') {
            $v['results'] = Util::obj($s['results']);
            $v['revealed'] = $revealed(count($s['order']));
        }
        return $v;
    }
}
