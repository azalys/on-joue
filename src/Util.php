<?php
declare(strict_types=1);

namespace OnJoue;

/** Erreur HTTP avec un message affichable tel quel. */
class HttpError extends \Exception
{
    public int $status;
    public array $extra;

    public function __construct(int $status, string $message, array $extra = [])
    {
        parent::__construct($message);
        $this->status = $status;
        $this->extra = $extra;
    }
}

/** Erreur de règle de jeu : message affiché au joueur. */
class GameError extends HttpError
{
    public function __construct(string $message)
    {
        parent::__construct(400, $message);
    }
}

/** Heure du serveur en millisecondes (figeable pour les tests). */
final class Clock
{
    public static ?int $fixed = null;

    public static function now(): int
    {
        return self::$fixed ?? (int) floor(microtime(true) * 1000);
    }
}

final class Util
{
    public const AGES = ['enfant', 'ado', 'adulte'];
    private const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans I ni O

    public static function uid(int $length = 12): string
    {
        $raw = rtrim(strtr(base64_encode(random_bytes($length)), '+/', '-_'), '=');
        return substr($raw, 0, $length);
    }

    /** Nombre aléatoire dans [0, 1[ (reproductible avec mt_srand dans les tests). */
    public static function rand(): float
    {
        return mt_rand() / (mt_getrandmax() + 1);
    }

    public static function partyCode(): string
    {
        $code = '';
        for ($i = 0; $i < 4; $i++) {
            $code .= self::CODE_LETTERS[(int) floor(self::rand() * strlen(self::CODE_LETTERS))];
        }
        return $code;
    }

    public static function shuffle(array $list): array
    {
        $a = array_values($list);
        for ($i = count($a) - 1; $i > 0; $i--) {
            $j = (int) floor(self::rand() * ($i + 1));
            [$a[$i], $a[$j]] = [$a[$j], $a[$i]];
        }
        return $a;
    }

    public static function pick(array $list)
    {
        $list = array_values($list);
        return $list[(int) floor(self::rand() * count($list))];
    }

    public static function youngestAge(array $players): string
    {
        foreach (self::AGES as $age) {
            foreach ($players as $p) {
                if ($p['age'] === $age) {
                    return $age;
                }
            }
        }
        return 'adulte';
    }

    /** Tableau associatif vide => objet JSON {} plutôt que []. */
    public static function obj(array $map)
    {
        return $map ?: new \stdClass();
    }

    public static function cleanText($raw, int $max): string
    {
        $text = trim(preg_replace('/\s+/u', ' ', (string) ($raw ?? '')) ?? '');
        return mb_substr($text, 0, $max);
    }

    public static function lower(string $s): string
    {
        return mb_strtolower($s, 'UTF-8');
    }

    public static function json($data): string
    {
        return json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    public static function intOrNull($v): ?int
    {
        if (is_int($v)) {
            return $v;
        }
        if (is_float($v) && floor($v) === $v) {
            return (int) $v;
        }
        if (is_string($v) && preg_match('/^-?\d+$/', $v)) {
            return (int) $v;
        }
        return null;
    }
}
