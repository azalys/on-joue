<?php
declare(strict_types=1);

namespace OnJoue\Games;

/** Liste des mini-jeux disponibles. Ajouter ici une nouvelle classe de jeu. */
final class Registry
{
    /** @var array<string, Game>|null */
    private static ?array $games = null;

    /** @return array<string, Game> */
    public static function all(): array
    {
        if (self::$games === null) {
            self::$games = [];
            foreach ([
                new Mission(), new Dessin(), new Plateau(), new Trente(),
                new Mime(), new Categorie(), new Interdit(), new MemeIdee(), new Combien(), new Piege(),
                new Fredonne(), new QuiLaDit(), new PetitBac(),
            ] as $g) {
                self::$games[$g->meta()['id']] = $g;
            }
        }
        return self::$games;
    }

    public static function get(string $id): ?Game
    {
        return self::all()[$id] ?? null;
    }

    public static function metas(): array
    {
        return array_values(array_map(fn (Game $g) => $g->meta(), self::all()));
    }
}
