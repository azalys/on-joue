<?php
declare(strict_types=1);

namespace OnJoue\Games;

use OnJoue\GameError;
use OnJoue\Util;

/**
 * Contrat d'un mini-jeu.
 *
 * Pour ajouter un jeu : créer une classe qui implémente Game, l'ajouter dans
 * Registry::all(), puis créer son écran dans public/js/games/.
 * Les points passent uniquement par $ctx->finish([['playerId' => ..., 'points' => ..., 'reason' => ...]]) :
 * le système de scores (table score_events) n'a pas à connaître les jeux.
 */
interface Game
{
    /** id, name, emoji, tagline, minPlayers, pointsLabel, rules (enfant / ado / adulte) */
    public function meta(): array;

    public function setup(array $players, Ctx $ctx): array;

    /** Applique une action ; appelle $ctx->finish() une seule fois, quand le jeu est fini. */
    public function act(array &$state, array $action, Ctx $ctx): void;

    /** Ce que voit l'écran $ctx->viewer ('host' = la tablette, sinon l'id du joueur). */
    public function view(array $state, Ctx $ctx): array;
}

/** Contexte passé aux jeux : qui regarde, qui agit, horloge, fin de partie. */
final class Ctx
{
    public string $viewer;
    public array $players;
    public int $now;
    public ?array $awards = null;
    private array $byId = [];

    public function __construct(array $players, string $viewer, int $now)
    {
        $this->players = $players;
        $this->viewer = $viewer;
        $this->now = $now;
        foreach ($players as $p) {
            $this->byId[$p['id']] = $p;
        }
    }

    public function player($id): ?array
    {
        return is_string($id) ? ($this->byId[$id] ?? null) : null;
    }

    /**
     * La tablette voit les secrets des joueurs qui jouent sur la tablette,
     * jamais ceux des joueurs reliés à leur téléphone.
     */
    public function canSee($pid): bool
    {
        if (!is_string($pid) || !isset($this->byId[$pid])) {
            return false;
        }
        return $this->viewer === $pid || ($this->viewer === 'host' && $this->byId[$pid]['device'] !== 'phone');
    }

    public function canActFor($pid): bool
    {
        return $this->canSee($pid);
    }

    public function isHost(): bool
    {
        return $this->viewer === 'host';
    }

    public function requireHost(): void
    {
        if (!$this->isHost()) {
            throw new GameError('C’est la tablette qui s’en occupe.');
        }
    }

    public function finish(array $awards): void
    {
        if ($this->awards !== null) {
            throw new \LogicException('finish() appelé deux fois');
        }
        $this->awards = $awards;
    }

    public function rand(): float
    {
        return Util::rand();
    }
}
