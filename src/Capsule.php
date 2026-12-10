<?php
declare(strict_types=1);

namespace OnJoue;

final class Capsule
{
    private const KINDS = ['message', 'photo', 'prediction'];
    private const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
    private const PHOTO_TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];

    private \PDO $db;
    private int $familyId;
    private string $photoDir;
    private int $demoDelayMs;

    /** Chaque famille a sa propre capsule (et sa capsule de démo). */
    public function __construct(\PDO $db, int $familyId, string $dataDir, int $demoDelayMs = 120000)
    {
        $this->db = $db;
        $this->familyId = $familyId;
        $this->photoDir = rtrim($dataDir, '/') . '/capsules';
        $this->demoDelayMs = $demoDelayMs;
    }

    /** Même jour, même heure, un an plus tard (le 29 février devient le 28). */
    public static function addOneYear(int $ms): int
    {
        $tz = new \DateTimeZone(date_default_timezone_get());
        $d = (new \DateTimeImmutable('@' . intdiv($ms, 1000)))->setTimezone($tz);
        $year = (int) $d->format('Y') + 1;
        $month = (int) $d->format('n');
        $daysInMonth = (int) (new \DateTimeImmutable(sprintf('%04d-%02d-01', $year, $month), $tz))->format('t');
        $next = $d->setDate($year, $month, min((int) $d->format('j'), $daysInMonth));
        return $next->getTimestamp() * 1000 + $ms % 1000;
    }

    private function opensAtFrom(int $ts, bool $demo): int
    {
        return $demo ? $ts + $this->demoDelayMs : self::addOneYear($ts);
    }

    private function active(bool $demo): ?array
    {
        return Db::one($this->db, "SELECT * FROM capsules WHERE family_id = ? AND is_demo = ? AND status IN ('draft', 'sealed')", [$this->familyId, (int) $demo]);
    }

    /** Capsule courante : brouillon ou scellée, sinon la dernière ouverte, sinon un nouveau brouillon. */
    private function current(bool $demo): array
    {
        $c = $this->active($demo)
            ?? Db::one($this->db, "SELECT * FROM capsules WHERE family_id = ? AND is_demo = ? AND status = 'opened' ORDER BY opened_at DESC LIMIT 1", [$this->familyId, (int) $demo]);
        if (!$c) {
            $id = Util::uid(12);
            Db::run($this->db, "INSERT INTO capsules (id, family_id, is_demo, status, created_at) VALUES (?, ?, ?, 'draft', ?)", [$id, $this->familyId, (int) $demo, Clock::now()]);
            $c = $this->byId($id);
        }
        return $c;
    }

    private function byId(string $id): array
    {
        $c = Db::one($this->db, 'SELECT * FROM capsules WHERE id = ? AND family_id = ?', [$id, $this->familyId]);
        if (!$c) throw new HttpError(404, 'Capsule introuvable.');
        return $c;
    }

    private function entries(string $capsuleId): array
    {
        return Db::all($this->db, 'SELECT * FROM capsule_entries WHERE capsule_id = ? ORDER BY seq', [$capsuleId]);
    }

    /** Le contenu n'est accessible qu'après ouverture, et jamais avant la date fixée par le serveur. */
    private function contentAllowed(array $c): bool
    {
        return $c['status'] === 'opened' && $c['opens_at'] !== null && Clock::now() >= (int) $c['opens_at'];
    }

    private function summary(array $c): array
    {
        $entries = $this->entries($c['id']);
        $opensAt = $c['opens_at'] === null ? null : (int) $c['opens_at'];
        return [
            'id' => $c['id'],
            'isDemo' => (bool) $c['is_demo'],
            'status' => $c['status'],
            'createdAt' => (int) $c['created_at'],
            'sealedAt' => $c['sealed_at'] === null ? null : (int) $c['sealed_at'],
            'opensAt' => $opensAt,
            'openedAt' => $c['opened_at'] === null ? null : (int) $c['opened_at'],
            'canOpen' => $c['status'] === 'sealed' && Clock::now() >= $opensAt,
            'canUnseal' => $c['status'] === 'sealed' && Clock::now() - (int) $c['sealed_at'] <= self::UNSEAL_MS,
            'unsealUntil' => $c['status'] === 'sealed' ? (int) $c['sealed_at'] + self::UNSEAL_MS : null,
            'entryCount' => count($entries),
            // Avant l'ouverture, seuls l'auteur et le type sont visibles : le contenu reste une surprise.
            'entries' => array_map(fn ($e) => ['id' => $e['id'], 'author' => $e['author'], 'kind' => $e['kind'], 'createdAt' => (int) $e['created_at']], $entries),
        ];
    }

    private function requireDraft(bool $demo): array
    {
        $c = $this->current($demo);
        if ($c['status'] !== 'draft') {
            throw new HttpError(409, $c['status'] === 'sealed' ? 'La capsule est scellée : impossible d’y toucher.' : 'Crée d’abord une nouvelle capsule.');
        }
        return $c;
    }

    public function state(bool $demo): array
    {
        $c = $this->current($demo);
        $archive = Db::all(
            $this->db,
            "SELECT c.*, (SELECT COUNT(*) FROM capsule_entries e WHERE e.capsule_id = c.id) AS n FROM capsules c WHERE family_id = ? AND is_demo = ? AND status = 'opened' ORDER BY opened_at DESC",
            [$this->familyId, (int) $demo],
        );
        return [
            'capsule' => $this->summary($c),
            'archive' => array_map(fn ($a) => ['id' => $a['id'], 'openedAt' => (int) $a['opened_at'], 'sealedAt' => (int) $a['sealed_at'], 'entryCount' => (int) $a['n']], $archive),
            'opensAtPreview' => $c['status'] === 'draft' ? $this->opensAtFrom(Clock::now(), $demo) : null,
            'serverNow' => Clock::now(),
        ];
    }

    public function addEntry(bool $demo, array $body): array
    {
        $c = $this->requireDraft($demo);
        $author = Util::cleanText($body['author'] ?? '', 30);
        if ($author === '') throw new HttpError(400, 'Indique qui écrit.');
        $kind = $body['kind'] ?? '';
        if (!in_array($kind, self::KINDS, true)) throw new HttpError(400, 'Type de souvenir inconnu.');
        $text = mb_substr(trim((string) ($body['text'] ?? '')), 0, 1000);
        $id = Util::uid(12);
        $photoFile = null;
        if ($kind === 'photo') {
            if (!is_string($body['photo'] ?? null) || !preg_match('#^data:(image/(?:jpeg|png|webp));base64,(.+)$#s', $body['photo'], $m)) {
                throw new HttpError(400, 'Ajoute une photo.');
            }
            $bytes = base64_decode($m[2], true);
            if ($bytes === false || $bytes === '' || strlen($bytes) > self::MAX_PHOTO_BYTES) throw new HttpError(400, 'Photo trop lourde (8 Mo maximum).');
            $dir = $this->photoDir . '/' . $c['id'];
            if (!is_dir($dir)) mkdir($dir, 0775, true);
            $photoFile = $id . '.' . self::PHOTO_TYPES[$m[1]];
            file_put_contents($dir . '/' . $photoFile, $bytes);
        } elseif ($text === '') {
            throw new HttpError(400, $kind === 'prediction' ? 'Écris ta prédiction.' : 'Écris ton message.');
        }
        Db::run(
            $this->db,
            'INSERT INTO capsule_entries (id, capsule_id, author, kind, text, photo_file, created_at, seq) VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM capsule_entries))',
            [$id, $c['id'], $author, $kind, $text === '' ? null : $text, $photoFile, Clock::now()],
        );
        return $this->state($demo);
    }

    public function removeEntry(bool $demo, string $entryId): array
    {
        $c = $this->requireDraft($demo);
        $e = Db::one($this->db, 'SELECT * FROM capsule_entries WHERE id = ? AND capsule_id = ?', [$entryId, $c['id']]);
        if (!$e) throw new HttpError(404, 'Souvenir introuvable.');
        if ($e['photo_file']) @unlink($this->photoDir . '/' . $c['id'] . '/' . $e['photo_file']);
        Db::run($this->db, 'DELETE FROM capsule_entries WHERE id = ?', [$e['id']]);
        return $this->state($demo);
    }

    /**
     * Scelle la capsule. La date d'ouverture est calculée ici, par le serveur.
     * Si elle s'écarte de plus de 5 minutes de celle affichée à l'écran, on redemande confirmation.
     */
    public function seal(bool $demo, $expectedOpensAt = null): array
    {
        $c = $this->requireDraft($demo);
        if (!$this->entries($c['id'])) throw new HttpError(400, 'Ajoute au moins un souvenir avant de sceller.');
        $now = Clock::now();
        $opensAt = $this->opensAtFrom($now, $demo);
        if ($expectedOpensAt !== null && abs((int) $expectedOpensAt - $opensAt) > 5 * 60 * 1000) {
            throw new HttpError(409, 'La date d’ouverture a changé, vérifie-la avant de sceller.', ['opensAt' => $opensAt]);
        }
        Db::run($this->db, "UPDATE capsules SET status = 'sealed', sealed_at = ?, opens_at = ? WHERE id = ? AND status = 'draft'", [$now, $opensAt, $c['id']]);
        return $this->state($demo);
    }

    /** Délai pendant lequel un scellage fait par erreur peut être annulé. */
    public const UNSEAL_MS = 24 * 3600 * 1000;

    /**
     * Annule un scellage récent (fausse manipulation) : la capsule repart en préparation,
     * avec ses souvenirs. Rien n'est révélé : en préparation aussi, le contenu reste caché.
     */
    public function unseal(bool $demo): array
    {
        $c = $this->current($demo);
        if ($c['status'] !== 'sealed') throw new HttpError(409, 'La capsule n’est pas scellée.');
        if (Clock::now() - (int) $c['sealed_at'] > self::UNSEAL_MS) {
            throw new HttpError(403, 'Trop tard : un scellage ne peut être annulé que pendant 24 heures.');
        }
        Db::run($this->db, "UPDATE capsules SET status = 'draft', sealed_at = NULL, opens_at = NULL WHERE id = ? AND status = 'sealed'", [$c['id']]);
        return $this->state($demo);
    }

    public function open(bool $demo): array
    {
        $c = $this->current($demo);
        if ($c['status'] !== 'sealed') throw new HttpError(409, 'Aucune capsule scellée à ouvrir.');
        if (Clock::now() < (int) $c['opens_at']) throw new HttpError(403, 'Patience ! La capsule n’est pas encore prête.', ['opensAt' => (int) $c['opens_at']]);
        Db::run($this->db, "UPDATE capsules SET status = 'opened', opened_at = ? WHERE id = ? AND status = 'sealed' AND opens_at <= ?", [Clock::now(), $c['id'], Clock::now()]);
        return $this->state($demo);
    }

    public function createNew(bool $demo): array
    {
        $active = $this->active($demo);
        if ($active) {
            throw new HttpError(409, $active['status'] === 'sealed' ? 'Une capsule est déjà scellée : attendez son ouverture.' : 'Une capsule est déjà en préparation.');
        }
        Db::run($this->db, "INSERT INTO capsules (id, family_id, is_demo, status, created_at) VALUES (?, ?, ?, 'draft', ?)", [Util::uid(12), $this->familyId, (int) $demo, Clock::now()]);
        return $this->state($demo);
    }

    public function resetDemo(): array
    {
        foreach (Db::all($this->db, 'SELECT id FROM capsules WHERE family_id = ? AND is_demo = 1', [$this->familyId]) as $row) {
            $dir = $this->photoDir . '/' . $row['id'];
            foreach (glob($dir . '/*') ?: [] as $f) @unlink($f);
            @rmdir($dir);
            Db::run($this->db, 'DELETE FROM capsules WHERE id = ?', [$row['id']]);
        }
        return $this->state(true);
    }

    public function content(string $capsuleId): array
    {
        $c = $this->byId($capsuleId);
        if (!$this->contentAllowed($c)) throw new HttpError(403, 'Contenu verrouillé jusqu’à l’ouverture de la capsule.', ['opensAt' => $c['opens_at'] === null ? null : (int) $c['opens_at']]);
        $summary = $this->summary($c);
        $summary['entries'] = array_map(fn ($e) => [
            'id' => $e['id'],
            'author' => $e['author'],
            'kind' => $e['kind'],
            'text' => $e['text'],
            'photoUrl' => $e['photo_file'] ? 'api.php?r=' . rawurlencode('/capsules/' . $c['id'] . '/photos/' . $e['id']) : null,
            'createdAt' => (int) $e['created_at'],
        ], $this->entries($c['id']));
        return $summary;
    }

    /** @return array{0: string, 1: string} chemin du fichier et type MIME */
    public function photo(string $capsuleId, string $entryId): array
    {
        $c = $this->byId($capsuleId);
        if (!$this->contentAllowed($c)) throw new HttpError(403, 'Photo verrouillée jusqu’à l’ouverture de la capsule.');
        $e = Db::one($this->db, 'SELECT * FROM capsule_entries WHERE id = ? AND capsule_id = ?', [$entryId, $c['id']]);
        if (!$e || !$e['photo_file']) throw new HttpError(404, 'Photo introuvable.');
        $ext = pathinfo($e['photo_file'], PATHINFO_EXTENSION);
        return [$this->photoDir . '/' . $c['id'] . '/' . $e['photo_file'], $ext === 'jpg' ? 'image/jpeg' : 'image/' . $ext];
    }
}
