<?php
declare(strict_types=1);

namespace OnJoue;

/**
 * Comptes famille : un identifiant unique et un code secret (haché avec password_hash).
 * La famille connectée est retenue par un cookie signé ; changer le code déconnecte les autres appareils.
 */
final class Families
{
    public const COOKIE = 'onjoue_famille';
    private const MAX_FAILS = 10;
    private const WINDOW_MS = 15 * 60 * 1000;

    private \PDO $db;
    private string $secret;
    private string $signupCode;

    public function __construct(\PDO $db, string $secret, string $signupCode = '')
    {
        $this->db = $db;
        $this->secret = $secret;
        $this->signupCode = trim($signupCode);
    }

    public function signupCodeRequired(): bool
    {
        return $this->signupCode !== '';
    }

    public static function publicInfo(array $f): array
    {
        return ['id' => (int) $f['id'], 'name' => $f['name'], 'login' => $f['login']];
    }

    public static function normalizeLogin($raw): string
    {
        return Util::lower(trim((string) ($raw ?? '')));
    }

    public function signup(array $b, string $clientKey = ''): array
    {
        if ($this->signupCodeRequired()) {
            $this->throttle('signup|' . $clientKey);
            if (!hash_equals(Util::lower($this->signupCode), Util::lower(trim((string) ($b['signupCode'] ?? ''))))) {
                $this->fail('signup|' . $clientKey);
                throw new HttpError(403, 'Le code d’inscription n’est pas le bon.');
            }
        }
        $name = Util::cleanText($b['name'] ?? '', 40);
        if ($name === '') throw new HttpError(400, 'Donne un nom à ta famille.');
        $login = self::normalizeLogin($b['login'] ?? '');
        if (!preg_match('/^[a-z0-9][a-z0-9-]{2,29}$/', $login)) {
            throw new HttpError(400, 'L’identifiant fait 3 à 30 caractères : lettres sans accent, chiffres ou tirets.');
        }
        $code = (string) ($b['code'] ?? '');
        if (mb_strlen($code) < 6) throw new HttpError(400, 'Le code secret doit faire au moins 6 caractères.');
        if (mb_strlen($code) > 100) throw new HttpError(400, 'Le code secret est trop long.');
        if (Db::one($this->db, 'SELECT 1 FROM families WHERE login = ?', [$login])) {
            throw new HttpError(409, 'Cet identifiant est déjà pris, choisis-en un autre.');
        }
        $id = Db::insertId(
            $this->db,
            'INSERT INTO families (name, login, code_hash, created_at) VALUES (?, ?, ?, ?)',
            [$name, $login, password_hash($code, PASSWORD_DEFAULT), Clock::now()],
        );
        return $this->byId($id);
    }

    public function login($rawLogin, $code, string $clientKey = ''): array
    {
        $login = self::normalizeLogin($rawLogin);
        $this->throttle('login|' . $login);
        $this->throttle('login-ip|' . $clientKey, self::MAX_FAILS * 3);
        $f = $login === '' ? null : Db::one($this->db, 'SELECT * FROM families WHERE login = ?', [$login]);
        if (!$f || !$f['code_hash'] || !password_verify((string) $code, $f['code_hash'])) {
            $this->fail('login|' . $login);
            $this->fail('login-ip|' . $clientKey);
            usleep(400000);
            throw new HttpError(403, 'Identifiant ou code secret incorrect.');
        }
        return $f;
    }

    public function byId(int $id): array
    {
        $f = Db::one($this->db, 'SELECT * FROM families WHERE id = ?', [$id]);
        if (!$f) throw new HttpError(404, 'Famille introuvable.');
        return $f;
    }

    public function cookieFor(array $f): string
    {
        return $f['id'] . '.' . hash_hmac('sha256', 'famille|' . $f['id'] . '|' . $f['code_hash'], $this->secret);
    }

    public function fromCookie($cookie): ?array
    {
        if (!is_string($cookie) || !preg_match('/^(\d+)\.([a-f0-9]{64})$/', $cookie, $m)) return null;
        $f = Db::one($this->db, 'SELECT * FROM families WHERE id = ?', [(int) $m[1]]);
        if (!$f || !$f['code_hash']) return null;
        return hash_equals($this->cookieFor($f), $cookie) ? $f : null;
    }

    // ---------- limitation des essais ----------

    /** Refuse si trop d'échecs récents pour cette clé. */
    public function throttle(string $key, int $max = self::MAX_FAILS): void
    {
        $since = Clock::now() - self::WINDOW_MS;
        $n = (int) (Db::one($this->db, 'SELECT COUNT(*) AS n FROM login_attempts WHERE attempt_key = ? AND at > ?', [$key, $since])['n'] ?? 0);
        if ($n >= $max) {
            throw new HttpError(429, 'Trop d’essais. Réessaie dans quelques minutes.');
        }
    }

    public function fail(string $key): void
    {
        Db::run($this->db, 'INSERT INTO login_attempts (attempt_key, at) VALUES (?, ?)', [$key, Clock::now()]);
        Db::run($this->db, 'DELETE FROM login_attempts WHERE at < ?', [Clock::now() - self::WINDOW_MS]);
    }
}
