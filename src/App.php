<?php
declare(strict_types=1);

namespace OnJoue;

use OnJoue\Games\Registry;

/** Point d'entrée de l'API : public/api.php?r=/chemin */
final class App
{
    private const COOKIE = 'onjoue_famille';

    private array $config;
    private ?\PDO $db = null;

    public function __construct(array $config)
    {
        $this->config = $config;
    }

    private function db(): \PDO
    {
        if ($this->db === null) {
            $this->secret(); // crée data/ et sa protection au premier lancement
            $this->db = Db::connect($this->config['db'], $this->config['data_dir']);
        }
        return $this->db;
    }

    private function parties(): Parties
    {
        return new Parties($this->db());
    }

    private function capsule(): Capsule
    {
        return new Capsule($this->db(), $this->config['data_dir'], (int) $this->config['demo_capsule_seconds'] * 1000);
    }

    // ---------- code d'accès familial ----------

    private function secret(): string
    {
        $file = $this->config['data_dir'] . '/secret.key';
        if (!is_file($file)) {
            if (!is_dir($this->config['data_dir'])) mkdir($this->config['data_dir'], 0775, true);
            // Protection supplémentaire si le dossier data/ était exposé par erreur.
            @file_put_contents($this->config['data_dir'] . '/.htaccess', "Require all denied\n");
            file_put_contents($file, bin2hex(random_bytes(32)));
            @chmod($file, 0600);
        }
        return trim((string) file_get_contents($file));
    }

    private function codeRequired(): bool
    {
        return (string) $this->config['access_code'] !== '';
    }

    private function expectedCookie(): string
    {
        return hash_hmac('sha256', 'onjoue|' . $this->config['access_code'], $this->secret());
    }

    private function isFamily(): bool
    {
        if (!$this->codeRequired()) return true;
        $cookie = $_COOKIE[self::COOKIE] ?? '';
        return is_string($cookie) && hash_equals($this->expectedCookie(), $cookie);
    }

    private function login(array $body): array
    {
        if (!$this->codeRequired()) return ['ok' => true];
        $code = trim((string) ($body['code'] ?? ''));
        if (!hash_equals(Util::lower(trim((string) $this->config['access_code'])), Util::lower($code))) {
            usleep(800000); // ralentit les essais au hasard
            throw new HttpError(403, 'Ce n’est pas le bon code.');
        }
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
        setcookie(self::COOKIE, $this->expectedCookie(), [
            'expires' => time() + 400 * 86400,
            'path' => '/',
            'secure' => $https,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        return ['ok' => true];
    }

    // ---------- routes ----------

    /**
     * @return array<int, array{0: string, 1: string, 2: bool, 3: callable}>
     *   méthode, motif, accessible sans code familial, action
     */
    private function routes(): array
    {
        $demo = fn (array $body) => ($_GET['demo'] ?? '') === '1' || ($body['demo'] ?? false) === true;
        $h = fn () => isset($_GET['h']) && is_string($_GET['h']) ? $_GET['h'] : null;

        return [
            ['GET', '/auth', true, fn () => ['required' => $this->codeRequired(), 'ok' => $this->isFamily()]],
            ['POST', '/auth', true, fn ($p, $body) => $this->login($body)],
            ['GET', '/games', true, fn () => Registry::metas()],
            ['GET', '/time', true, fn () => ['serverNow' => Clock::now()]],

            // Parties (tablette)
            ['GET', '/parties', false, fn () => $this->parties()->list()],
            ['POST', '/parties', false, fn ($p, $body) => Parties::withHash($this->parties()->create($body))],
            ['GET', '/parties/:id', false, fn ($p) => Parties::withHash($this->parties()->get($p['id']), $h())],
            ['DELETE', '/parties/:id', false, function ($p) {
                $this->parties()->remove($p['id']);
                return ['ok' => true];
            }],
            ['POST', '/parties/:id/command', false, fn ($p, $body) => Parties::withHash($this->parties()->command($p['id'], $body))],

            // Téléphones : le code de la partie suffit, sans compte
            ['GET', '/join/:code', true, fn ($p) => $this->parties()->lookupCode($p['code'])],
            ['POST', '/join', true, fn ($p, $body) => $this->parties()->join($body['code'] ?? '', $body['playerId'] ?? null)],
            ['GET', '/me', true, fn () => Parties::withHash($this->parties()->playerState($_GET['token'] ?? ''), $h())],
            ['POST', '/me/action', true, fn ($p, $body) => Parties::withHash($this->parties()->playerAction($body['token'] ?? '', $body['action'] ?? []))],
            ['POST', '/me/leave', true, function ($p, $body) {
                $this->parties()->leave($body['token'] ?? '');
                return ['ok' => true];
            }],

            // Capsule temporelle
            ['GET', '/capsule', false, fn ($p, $body) => $this->capsule()->state($demo($body))],
            ['POST', '/capsule/entries', false, fn ($p, $body) => $this->capsule()->addEntry($demo($body), $body)],
            ['DELETE', '/capsule/entries/:id', false, fn ($p, $body) => $this->capsule()->removeEntry($demo($body), $p['id'])],
            ['POST', '/capsule/seal', false, fn ($p, $body) => $this->capsule()->seal($demo($body), $body['expectedOpensAt'] ?? null)],
            ['POST', '/capsule/open', false, fn ($p, $body) => $this->capsule()->open($demo($body))],
            ['POST', '/capsule/new', false, fn ($p, $body) => $this->capsule()->createNew($demo($body))],
            ['POST', '/capsule/demo/reset', false, fn () => $this->capsule()->resetDemo()],
            ['GET', '/capsules/:id/content', false, fn ($p) => $this->capsule()->content($p['id'])],
            ['GET', '/capsules/:id/photos/:entry', false, function ($p) {
                [$file, $type] = $this->capsule()->photo($p['id'], $p['entry']);
                header('Content-Type: ' . $type);
                header('Cache-Control: private, no-store');
                header('Content-Length: ' . filesize($file));
                readfile($file);
                return null;
            }],
        ];
    }

    public function handle(): void
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $path = '/' . trim((string) ($_GET['r'] ?? ''), '/');
        try {
            $body = [];
            if ($method === 'POST') {
                $raw = file_get_contents('php://input');
                if ($raw !== '' && $raw !== false) {
                    $body = json_decode($raw, true);
                    if (!is_array($body)) throw new HttpError(400, 'Requête illisible.');
                }
            }
            foreach ($this->routes() as [$m, $pattern, $public, $action]) {
                if ($m !== $method) continue;
                $keys = [];
                $re = '#^' . preg_replace_callback('/:(\w+)/', function ($x) use (&$keys) {
                    $keys[] = $x[1];
                    return '([^/]+)';
                }, $pattern) . '$#';
                if (!preg_match($re, $path, $match)) continue;
                if (!$public && !$this->isFamily()) {
                    throw new HttpError(401, 'Code familial demandé.', ['needCode' => true]);
                }
                $params = [];
                foreach ($keys as $i => $k) $params[$k] = rawurldecode($match[$i + 1]);
                $result = $action($params, $body);
                if ($result !== null) self::send(200, $result);
                return;
            }
            throw new HttpError(404, 'Adresse inconnue.');
        } catch (HttpError $e) {
            self::send($e->status, ['error' => $e->getMessage()] + $e->extra);
        } catch (\Throwable $e) {
            error_log('[on-joue] ' . $e);
            self::send(500, ['error' => 'Oups, une erreur est survenue.']);
        }
    }

    private static function send(int $status, $data): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo Util::json($data);
    }
}
