<?php
declare(strict_types=1);

// Tests des règles, des scores et de la capsule. Lancement : php tests/run.php
// Sur PostgreSQL (base de test vidée à chaque test !) :
//   ONJOUE_TEST_DB=pgsql ONJOUE_DB_HOST=… ONJOUE_DB_NAME=… ONJOUE_DB_USER=… ONJOUE_DB_PASSWORD=… php tests/run.php

require dirname(__DIR__) . '/src/bootstrap.php';

use OnJoue\Capsule;
use OnJoue\Clock;
use OnJoue\Content\Missions;
use OnJoue\Db;
use OnJoue\Families;
use OnJoue\HttpError;
use OnJoue\Parties;

date_default_timezone_set('Europe/Paris');

$failures = 0;
$count = 0;

function check(bool $ok, string $message): void
{
    if (!$ok) throw new RuntimeException($message);
}

function same($actual, $expected, string $message = ''): void
{
    if ($actual !== $expected) {
        throw new RuntimeException(($message ? "$message : " : '') . 'attendu ' . var_export($expected, true) . ', obtenu ' . var_export($actual, true));
    }
}

function throws(callable $fn, string $pattern): void
{
    try {
        $fn();
    } catch (HttpError $e) {
        if (!preg_match($pattern, $e->getMessage())) throw new RuntimeException("Message inattendu : {$e->getMessage()}");
        return;
    }
    throw new RuntimeException("Aucune erreur levée (attendu $pattern)");
}

function test(string $name, callable $fn): void
{
    global $failures, $count;
    $count++;
    try {
        $fn();
        echo "✔ $name\n";
    } catch (Throwable $e) {
        $failures++;
        echo "✘ $name\n    {$e->getMessage()}\n    {$e->getFile()}:{$e->getLine()}\n";
    }
}

/** Application en mémoire avec une horloge figée. */
function app(): array
{
    mt_srand(42);
    Clock::$fixed = (int) (new DateTimeImmutable('2026-12-10 20:00:00'))->format('U') * 1000;
    $dir = sys_get_temp_dir() . '/onjoue-test-' . bin2hex(random_bytes(4));
    mkdir($dir);
    if (getenv('ONJOUE_TEST_DB') === 'pgsql') {
        $cfg = onjoue_config()['db'];
        $cfg['driver'] = 'pgsql';
        $raw = new PDO(sprintf('pgsql:host=%s;port=%d;dbname=%s', $cfg['host'], (int) $cfg['port'], $cfg['name']), $cfg['user'], $cfg['password']);
        $raw->exec('DROP TABLE IF EXISTS capsule_entries, capsules, devices, score_events, parties, families, login_attempts, onjoue_schema CASCADE');
        $db = Db::connect($cfg, $dir);
    } else {
        $db = Db::open(':memory:');
    }
    $families = new Families($db, 'secret-de-test');
    $fam = $families->signup(['name' => 'Famille Test', 'login' => 'test', 'code' => 'secret123']);
    $GLOBALS['ctx'] = ['db' => $db, 'dir' => $dir, 'families' => $families];
    return [new Parties($db, (int) $fam['id']), new Capsule($db, (int) $fam['id'], $dir, 60000), $families];
}

const FAMILY = [['name' => 'Léa', 'age' => 'enfant'], ['name' => 'Noé', 'age' => 'ado'], ['name' => 'Maman', 'age' => 'adulte']];

function ids(array $v): array
{
    return array_column($v['players'], 'id');
}

function game(Parties $p, string $id, array $action): array
{
    return json_decode(json_encode($p->command($id, ['type' => 'game', 'action' => $action])), true);
}

function cmd(Parties $p, string $id, array $cmd): array
{
    return json_decode(json_encode($p->command($id, $cmd)), true);
}

function totals(array $v): array
{
    return (array) $v['scores']['totals'];
}

test('création : prénoms et âges obligatoires, pas de doublon', function () {
    [$p] = app();
    throws(fn () => $p->create(['players' => [['name' => 'Léa', 'age' => 'enfant']]]), '/au moins 2/');
    throws(fn () => $p->create(['players' => [['name' => 'Léa', 'age' => 'enfant'], ['name' => 'léa', 'age' => 'ado']]]), '/Deux joueurs/');
    throws(fn () => $p->create(['players' => [['name' => 'Léa', 'age' => 'enfant'], ['name' => 'Tom', 'age' => '12 ans']]]), '/Enfant, Ado ou Adulte/');
    $v = $p->create(['players' => FAMILY]);
    check((bool) preg_match('/^[A-Z]{4}$/', $v['code']), 'code à 4 lettres');
    same($v['screen'], 'menu');
    same(array_column($v['players'], 'age'), ['enfant', 'ado', 'adulte']);
    same($v['name'], 'Soirée du 10 décembre');
});

test('Mission secrète : mission adaptée à l’âge, 2 changements max, 2 points par réussite', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe, $maman] = ids($v);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['mission']]);
    $secrets = $v['run']['view']['secrets'];
    check(in_array($secrets[$lea]['text'], Missions::LIST['enfant'], true), 'mission enfant');
    check(in_array($secrets[$noe]['text'], Missions::LIST['ado'], true), 'mission ado');
    check(in_array($secrets[$maman]['text'], Missions::LIST['adulte'], true), 'mission adulte');
    game($p, $v['id'], ['type' => 'change', 'playerId' => $lea]);
    $v = game($p, $v['id'], ['type' => 'change', 'playerId' => $lea]);
    same($v['run']['view']['secrets'][$lea]['changesLeft'], 0);
    throws(fn () => game($p, $v['id'], ['type' => 'change', 'playerId' => $lea]), '/Plus de changement/');
    throws(fn () => game($p, $v['id'], ['type' => 'startReveal']), '/pas encore sa mission/');
    foreach ([$lea, $noe, $maman] as $id) $v = game($p, $v['id'], ['type' => 'accept', 'playerId' => $id]);
    same($v['run']['view']['phase'], 'meal');
    $v = game($p, $v['id'], ['type' => 'startReveal']);
    same($v['run']['view']['reveal']['text'], null, 'mission cachée avant « Révéler »');
    foreach ([true, false, true] as $ok) {
        $v = game($p, $v['id'], ['type' => 'show']);
        check($v['run']['view']['reveal']['text'] !== null, 'mission révélée');
        $v = game($p, $v['id'], ['type' => 'judge', 'success' => $ok]);
    }
    same($v['run']['finished'], true);
    same(totals($v), [$lea => 2, $noe => 0, $maman => 2]);
});

test('Mission secrète : la tablette ne reçoit pas la mission d’un joueur sur téléphone', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe] = ids($v);
    $token = $p->join($v['code'], $noe)['token'];
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['mission']]);
    check(isset($v['run']['view']['secrets'][$lea]), 'secret de Léa visible sur la tablette');
    check(!isset($v['run']['view']['secrets'][$noe]), 'secret de Noé absent de la tablette');
    throws(fn () => game($p, $v['id'], ['type' => 'accept', 'playerId' => $noe]), '/pas ta mission/');
    $pv = json_decode(json_encode($p->playerState($token)), true);
    check(isset($pv['run']['view']['secrets'][$noe]['text']), 'Noé voit sa mission');
    check(!isset($pv['run']['view']['secrets'][$lea]), 'Noé ne voit pas celle de Léa');
    $p->playerAction($token, ['type' => 'accept', 'playerId' => $noe]);
    throws(fn () => $p->playerAction($token, ['type' => 'startReveal']), '/tablette/');
});

test('Le dessin qui déraille : chaque joueur ne voit que le wagon précédent, 1 point au wagon choisi', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['dessin']]);
    $total = count($v['run']['view']['outline']);
    same($total, 4, '3 joueurs : phrase + 3 contributions');
    $contents = [];
    for ($i = 0; $i < $total; $i++) {
        $turn = $v['run']['view']['turn'];
        same($turn['index'], $i);
        if ($i === 0) {
            same($turn['prev'], null);
            same(count($turn['ideas']), 3);
        } else {
            same($turn['prev']['content'], $contents[$i - 1], 'seul le wagon précédent est visible');
            if ($i > 1) check(strpos(json_encode($v['run']['view'], JSON_UNESCAPED_UNICODE), $contents[0]) === false, 'la phrase de départ n’est plus envoyée');
        }
        $content = $turn['kind'] === 'drawing' ? 'data:image/png;base64,iVBORw0KGgo' . $i : ($turn['kind'] === 'phrase' ? 'Un chat qui fait du skate' : "Description $i");
        $contents[] = $content;
        $v = game($p, $v['id'], ['type' => 'submit', 'playerId' => $turn['authorId'], 'content' => $content]);
    }
    same($v['run']['view']['phase'], 'replay');
    same(count($v['run']['view']['slots']), 1);
    throws(fn () => game($p, $v['id'], ['type' => 'derail', 'slot' => 2]), '/Regardez/');
    for ($i = 0; $i < $total; $i++) $v = game($p, $v['id'], ['type' => 'next']);
    same($v['run']['view']['phase'], 'vote');
    throws(fn () => game($p, $v['id'], ['type' => 'derail', 'slot' => 0]), '/passage/');
    $author = $v['run']['view']['slots'][2]['authorId'];
    $v = game($p, $v['id'], ['type' => 'derail', 'slot' => 2]);
    same(totals($v)[$author], 1);
    same(array_sum(totals($v)), 1);
});

test('Le dessin qui déraille à 2 joueurs : 4 contributions en alternance', function () {
    [$p] = app();
    $v = $p->create(['players' => array_slice(FAMILY, 0, 2)]);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['dessin']]);
    $outline = $v['run']['view']['outline'];
    same(array_column($outline, 'kind'), ['phrase', 'drawing', 'text', 'drawing', 'text']);
    same($outline[0]['authorId'], $outline[2]['authorId']);
    check($outline[0]['authorId'] !== $outline[1]['authorId'], 'les joueurs alternent');
});

test('Le plateau disparu : 5 à 10 objets, le retireur ne marque pas, 1 point par bonne réponse', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe, $maman] = ids($v);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['plateau']]);
    same($v['run']['view']['suggested']['count'], 5, 'un enfant joue : 5 objets conseillés');
    throws(fn () => game($p, $v['id'], ['type' => 'configure', 'objects' => ['a', 'b', 'c', 'd']]), '/entre 5 et 10/');
    throws(fn () => game($p, $v['id'], ['type' => 'configure', 'objects' => str_split('abcdefghijk')]), '/entre 5 et 10/');
    throws(fn () => game($p, $v['id'], ['type' => 'configure', 'objects' => ['Clé', 'clé', 'Tasse', 'Gomme', 'Pomme']]), '/même nom/');
    $v = game($p, $v['id'], ['type' => 'configure', 'objects' => ['Clé', 'Tasse', 'Gomme', 'Pomme', 'Bouchon'], 'rounds' => 2, 'observeSeconds' => 30]);
    same($v['run']['view']['removerId'], $lea);
    $v = game($p, $v['id'], ['type' => 'startObserve']);
    same($v['run']['view']['observeStartedAt'], Clock::now());
    game($p, $v['id'], ['type' => 'closeEyes']);
    $v = game($p, $v['id'], ['type' => 'removed', 'index' => 1]);
    same($v['run']['view']['removedIndex'], null, 'réponse cachée pendant les propositions');
    throws(fn () => game($p, $v['id'], ['type' => 'guess', 'playerId' => $lea, 'index' => 1]), '/retiré/');
    game($p, $v['id'], ['type' => 'guess', 'playerId' => $noe, 'index' => 1]);
    game($p, $v['id'], ['type' => 'guess', 'playerId' => $maman, 'index' => 3]);
    $v = game($p, $v['id'], ['type' => 'revealAnswer']);
    same($v['run']['view']['correct'], [$noe]);
    throws(fn () => game($p, $v['id'], ['type' => 'toggleCorrect', 'playerId' => $lea]), '/ne peut pas/');
    $v = game($p, $v['id'], ['type' => 'validate']);
    same($v['run']['view']['phase'], 'roundEnd');
    $v = game($p, $v['id'], ['type' => 'nextRound']);
    same($v['run']['view']['removerId'], $noe, 'le retireur tourne');
    game($p, $v['id'], ['type' => 'startObserve']);
    game($p, $v['id'], ['type' => 'closeEyes']);
    game($p, $v['id'], ['type' => 'removed', 'index' => 0]);
    game($p, $v['id'], ['type' => 'revealAnswer']);
    game($p, $v['id'], ['type' => 'toggleCorrect', 'playerId' => $lea]);
    game($p, $v['id'], ['type' => 'toggleCorrect', 'playerId' => $maman]);
    $v = game($p, $v['id'], ['type' => 'validate']);
    same($v['run']['finished'], true);
    same(totals($v), [$lea => 1, $noe => 1, $maman => 1]);
});

test('Trente secondes pile : écarts cachés jusqu’au dernier, ex æquo récompensés', function () {
    [$p] = app();
    $v = $p->create(['players' => array_merge(FAMILY, [['name' => 'Papa', 'age' => 'adulte']])]);
    [$lea, $noe, $maman, $papa] = ids($v);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['trente']]);
    $v = game($p, $v['id'], ['type' => 'record', 'playerId' => $lea, 'ms' => 29000]);
    check(!isset($v['run']['view']['ranking']), 'pas d’écart avant le dernier');
    throws(fn () => game($p, $v['id'], ['type' => 'record', 'playerId' => $lea, 'ms' => 30000]), '/déjà joué/');
    throws(fn () => game($p, $v['id'], ['type' => 'record', 'playerId' => $noe, 'ms' => 'vite']), '/invalide/');
    game($p, $v['id'], ['type' => 'record', 'playerId' => $noe, 'ms' => 31000]);
    game($p, $v['id'], ['type' => 'record', 'playerId' => $maman, 'ms' => 35000]);
    $v = game($p, $v['id'], ['type' => 'record', 'playerId' => $papa, 'ms' => 28000]);
    same($v['run']['view']['phase'], 'results');
    $winners = $v['run']['view']['winners'];
    sort($winners);
    $expected = [$lea, $noe];
    sort($expected);
    same($winners, $expected);
    same(totals($v), [$lea => 2, $noe => 2, $maman => 0, $papa => 0]);
    same($v['run']['view']['ranking'][0]['gapMs'], 1000);
});

test('Soirée de 3 jeux : enchaînement, scores cumulés, récapitulatif, sauvegarde', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe, $maman] = ids($v);
    throws(fn () => cmd($p, $v['id'], ['type' => 'start', 'kind' => 'soiree', 'games' => ['trente', 'trente', 'mission']]), '/3 jeux différents/');
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'soiree', 'games' => ['trente', 'mission', 'dessin']]);
    foreach ([[$lea, 30050], [$noe, 25000], [$maman, 33000]] as [$id, $ms]) $v = game($p, $v['id'], ['type' => 'record', 'playerId' => $id, 'ms' => $ms]);
    $v = cmd($p, $v['id'], ['type' => 'showScores']);
    same($v['screen'], 'scores');
    $v = cmd($p, $v['id'], ['type' => 'next']);
    same($v['run']['gameId'], 'mission');
    foreach ([$lea, $noe, $maman] as $id) game($p, $v['id'], ['type' => 'accept', 'playerId' => $id]);
    game($p, $v['id'], ['type' => 'startReveal']);
    foreach ([true, true, false] as $ok) {
        game($p, $v['id'], ['type' => 'show']);
        $v = game($p, $v['id'], ['type' => 'judge', 'success' => $ok]);
    }
    $v = cmd($p, $v['id'], ['type' => 'next']);
    same($v['run']['gameId'], 'dessin');
    same($v['plan']['index'], 2);
    throws(fn () => cmd($p, $v['id'], ['type' => 'next']), '/Pas de jeu suivant/');
    $v = cmd($p, $v['id'], ['type' => 'recap']);
    same($v['screen'], 'recap');
    same(count($v['scores']['runs']), 2, 'le dessin abandonné ne compte pas');
    same(totals($v), [$lea => 4, $noe => 2, $maman => 0]);
    same((array) json_decode(json_encode($p->get($v['id'])), true)['scores']['totals'], totals($v), 'rechargé depuis la base');
});

test('Un joueur peut reprendre sur la tablette : le téléphone est déconnecté', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    $noe = $v['players'][1]['id'];
    $token = $p->join($v['code'], $noe)['token'];
    same($p->get($v['id'])['players'][1]['device'], 'phone');
    same($p->get($v['id'])['players'][1]['online'], true);
    cmd($p, $v['id'], ['type' => 'useTablet', 'playerId' => $noe]);
    same($p->get($v['id'])['players'][1]['device'], 'tablet');
    throws(fn () => $p->playerState($token), '/plus relié/');
});

test('Empreinte de vue : « rien de neuf » quand rien n’a changé', function () {
    [$p] = app();
    $v = Parties::withHash($p->create(['players' => FAMILY]));
    $again = Parties::withHash($p->get($v['id']), $v['h']);
    same($again['unchanged'] ?? false, true);
    cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['trente']]);
    $changed = Parties::withHash($p->get($v['id']), $v['h']);
    check(!isset($changed['unchanged']), 'la vue a changé');
});

test('Capsule : date d’ouverture un an plus tard, 29 février → 28 février', function () {
    $d = (new DateTimeImmutable('2026-12-10 20:15:00'))->getTimestamp() * 1000;
    same(date('Y-m-d H:i', intdiv(Capsule::addOneYear($d), 1000)), '2027-12-10 20:15');
    $leap = (new DateTimeImmutable('2028-02-29 10:00:00'))->getTimestamp() * 1000;
    same(date('Y-m-d H:i', intdiv(Capsule::addOneYear($leap), 1000)), '2029-02-28 10:00');
});

test('Capsule : contenu verrouillé jusqu’à la date fixée par le serveur, photos comprises', function () {
    [, $c] = app();
    $s = $c->state(false);
    same($s['capsule']['status'], 'draft');
    same($s['opensAtPreview'], Capsule::addOneYear(Clock::now()));
    $png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    $c->addEntry(false, ['author' => 'Léa', 'kind' => 'message', 'text' => 'Coucou le futur !']);
    $c->addEntry(false, ['author' => 'Papa', 'kind' => 'photo', 'photo' => $png, 'text' => 'Le sapin']);
    $s = $c->addEntry(false, ['author' => 'Noé', 'kind' => 'prediction', 'text' => 'Je mesurerai 1,70 m']);
    same(count($s['capsule']['entries']), 3);
    check(strpos(json_encode($s, JSON_UNESCAPED_UNICODE), 'Coucou') === false, 'contenu jamais renvoyé avant ouverture');
    $id = $s['capsule']['id'];
    $photoId = array_values(array_filter($s['capsule']['entries'], fn ($e) => $e['kind'] === 'photo'))[0]['id'];

    throws(fn () => $c->seal(false, Clock::now()), '/a changé/');
    $s = $c->seal(false, $s['opensAtPreview']);
    same($s['capsule']['status'], 'sealed');
    $opensAt = $s['capsule']['opensAt'];
    throws(fn () => $c->addEntry(false, ['author' => 'Léa', 'kind' => 'message', 'text' => 'encore']), '/scellée/');
    throws(fn () => $c->createNew(false), '/déjà scellée/');
    throws(fn () => $c->content($id), '/verrouillé/');
    throws(fn () => $c->photo($id, $photoId), '/verrouillée/');
    Clock::$fixed = $opensAt - 1000;
    throws(fn () => $c->open(false), '/Patience/');
    Clock::$fixed = $opensAt;
    same($c->open(false)['capsule']['status'], 'opened');
    $content = $c->content($id);
    same($content['entries'][0]['text'], 'Coucou le futur !');
    [$file, $type] = $c->photo($id, $photoId);
    same($type, 'image/png');
    check(filesize($file) > 50, 'photo enregistrée');
    $s = $c->createNew(false);
    same($s['capsule']['status'], 'draft');
    check($s['capsule']['id'] !== $id, 'nouvelle capsule');
    same(count($s['archive']), 1);
    throws(fn () => $c->createNew(false), '/en préparation/');
});

test('Capsule de démo : distincte de la vraie, ouverture rapide, réinitialisable', function () {
    [, $c] = app();
    $c->addEntry(false, ['author' => 'Léa', 'kind' => 'message', 'text' => 'vrai']);
    $c->seal(false);
    $d = $c->state(true);
    same($d['capsule']['status'], 'draft', 'la démo ne touche pas la capsule familiale');
    same($d['capsule']['isDemo'], true);
    $c->addEntry(true, ['author' => 'Test', 'kind' => 'message', 'text' => 'démo']);
    $d = $c->seal(true);
    same($d['capsule']['opensAt'], Clock::now() + 60000);
    Clock::$fixed += 60000;
    same($c->open(true)['capsule']['status'], 'opened');
    same($c->state(false)['capsule']['status'], 'sealed');
    $d = $c->resetDemo();
    same($d['capsule']['status'], 'draft');
    same(count($d['capsule']['entries']), 0);
});


test('Familles : inscription, connexion, cookie signé, essais limités', function () {
    [, , $families] = app();
    throws(fn () => $families->signup(['name' => '', 'login' => 'abc', 'code' => 'secret123']), '/nom/');
    throws(fn () => $families->signup(['name' => 'Dupont', 'login' => 'a b', 'code' => 'secret123']), '/identifiant/');
    throws(fn () => $families->signup(['name' => 'Dupont', 'login' => 'dupont', 'code' => '123']), '/6 caractères/');
    throws(fn () => $families->signup(['name' => 'Autre', 'login' => 'TEST', 'code' => 'secret123']), '/déjà pris/');
    $f = $families->signup(['name' => 'Les Dupont', 'login' => 'Dupont', 'code' => 'mot de passe']);
    same($f['login'], 'dupont');
    check($f['code_hash'] !== 'mot de passe' && password_verify('mot de passe', $f['code_hash']), 'code haché');
    same($families->login('DUPONT', 'mot de passe')['id'], $f['id']);
    throws(fn () => $families->login('dupont', 'faux'), '/incorrect/');
    $cookie = $families->cookieFor($f);
    same($families->fromCookie($cookie)['id'], $f['id']);
    same($families->fromCookie(preg_replace('/^\d+/', '999', $cookie)), null, 'cookie modifié refusé');
    same($families->fromCookie($f['id'] . '.' . str_repeat('0', 64)), null, 'signature inventée refusée');
    for ($i = 0; $i < 9; $i++) {
        try { $families->login('dupont', 'faux'); } catch (HttpError $e) { /* échec attendu */ }
    }
    throws(fn () => $families->login('dupont', 'mot de passe'), '/Trop d’essais/');
    $locked = new Families($GLOBALS['ctx']['db'], 'secret-de-test', 'Bienvenue');
    throws(fn () => $locked->signup(['name' => 'X', 'login' => 'xxx', 'code' => 'secret123']), '/inscription/');
    same($locked->signup(['name' => 'X', 'login' => 'xxx', 'code' => 'secret123', 'signupCode' => 'bienvenue'])['login'], 'xxx');
});

test('Familles : chacune ne voit que ses parties et sa capsule', function () {
    [$pA, $cA, $families] = app();
    $db = $GLOBALS['ctx']['db'];
    $famB = $families->signup(['name' => 'Famille B', 'login' => 'famille-b', 'code' => 'secret456']);
    $pB = new Parties($db, (int) $famB['id']);
    $cB = new Capsule($db, (int) $famB['id'], $GLOBALS['ctx']['dir'], 60000);
    $v = $pA->create(['players' => FAMILY, 'name' => 'Partie de A']);
    same(count($pA->list()), 1);
    same($pB->list(), [], 'B ne voit pas les parties de A');
    throws(fn () => $pB->get($v['id']), '/introuvable/');
    throws(fn () => $pB->command($v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['trente']]), '/introuvable/');
    throws(fn () => $pB->remove($v['id']), '/introuvable/');
    throws(fn () => (new Parties($db))->list(), '/Connecte-toi/');
    // Un téléphone rejoint avec le code de la partie, sans compte.
    $token = (new Parties($db))->join($v['code'], $v['players'][0]['id'])['token'];
    same((new Parties($db))->playerState($token)['name'], 'Partie de A');
    // Capsules séparées, contenu d'une autre famille introuvable.
    $cA->addEntry(false, ['author' => 'Léa', 'kind' => 'message', 'text' => 'secret de A']);
    $sA = $cA->seal(false);
    same($cB->state(false)['capsule']['status'], 'draft', 'B a sa propre capsule');
    Clock::$fixed = $sA['capsule']['opensAt'];
    $cA->open(false);
    same($cA->content($sA['capsule']['id'])['entries'][0]['text'], 'secret de A');
    throws(fn () => $cB->content($sA['capsule']['id']), '/introuvable/');
});

test('Mime minute : carte secrète selon l’âge, 1 point au mime et 1 à qui devine', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe] = ids($v);
    $token = $p->join($v['code'], $noe)['token'];
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['mime']]);
    $guessed = [];
    for ($i = 0; $i < 3; $i++) {
        $view = $v['run']['view'];
        $actor = $view['actorId'];
        same($view['seconds'], 20);
        if ($actor === $noe) {
            check(!isset($view['card']), 'la tablette ne voit pas la carte du joueur sur téléphone');
            $pv = $p->playerState($token);
            check(in_array($pv['run']['view']['card']['word'], OnJoue\Content\Cards::MIME['ado'], true), 'carte ado');
            $p->playerAction($token, ['type' => 'change']);
            throws(fn () => $p->playerAction($token, ['type' => 'change']), '/Une seule/');
        } else {
            $age = $actor === $lea ? 'enfant' : 'adulte';
            check(in_array($view['card']['word'], OnJoue\Content\Cards::MIME[$age], true), "carte $age");
        }
        throws(fn () => game($p, $v['id'], ['type' => 'result', 'guesserId' => null]), '/chrono/');
        game($p, $v['id'], ['type' => 'start']);
        throws(fn () => game($p, $v['id'], ['type' => 'result', 'guesserId' => $actor]), '/qui a trouvé/');
        $guesser = $i === 1 ? null : array_values(array_diff(ids($v), [$actor]))[0];
        if ($guesser) { $guessed[] = $actor; $guessed[] = $guesser; }
        $v = game($p, $v['id'], ['type' => 'result', 'guesserId' => $guesser]);
    }
    same($v['run']['finished'], true);
    $expected = array_fill_keys(ids($v), 0);
    foreach ($guessed as $id) $expected[$id]++;
    same(totals($v), $expected);
});

test('Le mot interdit : 1 seul mot interdit pour les enfants, un mot interdit dit annule les points', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea] = ids($v);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['interdit']]);
    $points = array_fill_keys(ids($v), 0);
    for ($i = 0; $i < 3; $i++) {
        $view = $v['run']['view'];
        $actor = $view['actorId'];
        same(count($view['card']['forbidden']), $actor === $lea ? 1 : 3);
        same($view['seconds'], $actor === $lea ? 90 : 60);
        game($p, $v['id'], ['type' => 'start']);
        $guesser = array_values(array_diff(ids($v), [$actor]))[0];
        $foul = $i === 0;
        if (!$foul) { $points[$actor]++; $points[$guesser]++; }
        $v = game($p, $v['id'], ['type' => 'result', 'guesserId' => $guesser, 'foul' => $foul]);
    }
    same(totals($v), $points);
});

test('La catégorie qui explose : chrono caché, 1 point à tous sauf à qui avait la parole', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe, $maman] = ids($v);
    $token = $p->join($v['code'], $noe)['token'];
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['categorie']]);
    check(in_array($v['run']['view']['category'], OnJoue\Content\Cards::CATEGORIES['enfant'], true), 'catégorie pour enfant');
    $v = game($p, $v['id'], ['type' => 'start']);
    $at = $v['run']['view']['explodesAt'];
    check($at >= Clock::now() + 15000 && $at <= Clock::now() + 45000, 'explosion entre 15 et 45 s');
    same($p->playerState($token)['run']['view']['explodesAt'], null, 'les téléphones ignorent l’heure de l’explosion');
    throws(fn () => game($p, $v['id'], ['type' => 'explode']), '/Pas encore/');
    $v = game($p, $v['id'], ['type' => 'next']);
    same($v['run']['view']['turnId'], $noe);
    Clock::$fixed = $at;
    $v = game($p, $v['id'], ['type' => 'explode']);       // manche 1 : Noé perd
    $v = game($p, $v['id'], ['type' => 'nextRound']);
    same($v['run']['view']['turnId'], $noe, 'le premier à parler tourne');
    game($p, $v['id'], ['type' => 'start']);
    $v = game($p, $v['id'], ['type' => 'explode', 'foul' => true]); // manche 2 : répétition de Noé
    $v = game($p, $v['id'], ['type' => 'nextRound']);
    game($p, $v['id'], ['type' => 'start']);
    $v = game($p, $v['id'], ['type' => 'explode', 'foul' => true]); // manche 3 : Maman
    same($v['run']['finished'], true);
    same(totals($v), [$lea => 3, $noe => 1, $maman => 2]);
});

test('Même idée ? : paires qui tournent, 1 point chacun si même réponse', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['memeidee']]);
    same($v['run']['view']['rounds'], 3);
    $points = array_fill_keys(ids($v), 0);
    $pairs = [];
    foreach ([true, false, true] as $same) {
        $pair = $v['run']['view']['pair'];
        check($pair[0] !== $pair[1], 'deux joueurs différents');
        $pairs[] = implode('-', $pair);
        if ($same) foreach ($pair as $id) $points[$id]++;
        $v = game($p, $v['id'], ['type' => 'judge', 'same' => $same]);
    }
    same(count(array_unique($pairs)), 3, 'trois paires différentes');
    same(totals($v), $points);
});

test('À combien près ? : estimations secrètes, 2 points au plus proche (ex æquo compris)', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe, $maman] = ids($v);
    $token = $p->join($v['code'], $noe)['token'];
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['combien']]);
    $rounds = [[[10, 14, 8], 12, [$lea, $noe]], [[5, 50, 7], 6, [$lea, $maman]], [[100, 90, 80], 99, [$lea]]];
    foreach ($rounds as $r => [[$a, $b, $c], $real, $winners]) {
        throws(fn () => game($p, $v['id'], ['type' => 'answers', 'values' => [$noe => 3]]), '/pas ta réponse/');
        $p->playerAction($token, ['type' => 'answers', 'values' => [$noe => $b]]);
        $hv = $p->get($v['id']);
        check(!isset(((array) $hv['run']['view']['answers'])[$noe]), 'estimation du téléphone cachée à la tablette');
        same($hv['run']['view']['answered'], [$noe]);
        throws(fn () => game($p, $v['id'], ['type' => 'reveal', 'real' => $real]), '/Tout le monde/');
        throws(fn () => game($p, $v['id'], ['type' => 'answers', 'values' => [$lea => -2]]), '/entier positif/');
        game($p, $v['id'], ['type' => 'answers', 'values' => [$lea => $a, $maman => (string) $c]]);
        $v = game($p, $v['id'], ['type' => 'reveal', 'real' => $real]);
        $last = end($v['run']['view']['history']);
        sort($last['winners']); sort($winners);
        same($last['winners'], $winners, "manche " . ($r + 1));
        if ($r < 2) $v = game($p, $v['id'], ['type' => 'nextRound']);
    }
    same($v['run']['finished'], true);
    same(totals($v), [$lea => 6, $noe => 2, $maman => 2]);
});

test('Question piège : 20 secondes, mot adapté à l’âge, 2 points si le joueur tient', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea] = ids($v);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['piege']]);
    $points = array_fill_keys(ids($v), 0);
    for ($i = 0; $i < 3; $i++) {
        $view = $v['run']['view'];
        $actor = $view['actorId'];
        if ($actor === $lea) same($view['word'], 'oui', 'les enfants évitent « oui »');
        same(count($view['questions']), 3);
        $v = game($p, $v['id'], ['type' => 'start']);
        throws(fn () => game($p, $v['id'], ['type' => 'result', 'held' => true]), '/pas finies/');
        $held = $i !== 1;
        if ($held) { Clock::$fixed += 20000; $points[$actor] += 2; }
        $v = game($p, $v['id'], ['type' => 'result', 'held' => $held]);
    }
    same($v['run']['finished'], true);
    same(totals($v), $points);
});

test('Fredonne-moi ça : titre secret selon l’âge, 30 s, 1 point à qui fredonne et à qui trouve', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea] = ids($v);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['fredonne']]);
    $points = array_fill_keys(ids($v), 0);
    for ($i = 0; $i < 3; $i++) {
        $view = $v['run']['view'];
        same($view['seconds'], 30);
        if ($view['actorId'] === $lea) check(in_array($view['card']['word'], OnJoue\Content\Cards::FREDONNE['enfant'], true), 'comptine pour Léa');
        game($p, $v['id'], ['type' => 'start']);
        $guesser = array_values(array_diff(ids($v), [$view['actorId']]))[0];
        $points[$view['actorId']]++; $points[$guesser]++;
        $v = game($p, $v['id'], ['type' => 'result', 'guesserId' => $guesser]);
    }
    same(totals($v), $points);
});

test('Qui l’a dit ? : anecdotes secrètes, auteur caché jusqu’à la révélation, points', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe, $maman] = ids($v);
    $token = $p->join($v['code'], $noe)['token'];
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['quiladit']]);
    check(isset($v['run']['view']['prompts'][$lea]) && !isset($v['run']['view']['prompts'][$noe]), 'idée de Noé seulement sur son téléphone');
    throws(fn () => game($p, $v['id'], ['type' => 'write', 'playerId' => $lea, 'text' => 'Ah']), '/petite phrase/');
    game($p, $v['id'], ['type' => 'write', 'playerId' => $lea, 'text' => 'J’ai déjà mangé un ver de terre.']);
    throws(fn () => game($p, $v['id'], ['type' => 'write', 'playerId' => $noe, 'text' => 'Texte écrit à la place de Noé']), '/pas ton tour/');
    $p->playerAction($token, ['type' => 'write', 'playerId' => $noe, 'text' => 'Je sais jongler avec trois oranges.']);
    $v = game($p, $v['id'], ['type' => 'write', 'playerId' => $maman, 'text' => 'J’ai chanté à la télévision en 1995.']);
    same($v['run']['view']['phase'], 'guess');
    $points = array_fill_keys(ids($v), 0);
    for ($i = 0; $i < 3; $i++) {
        same($v['run']['view']['authorId'], null, 'auteur caché avant la révélation');
        $v = game($p, $v['id'], ['type' => 'reveal']);
        $author = $v['run']['view']['authorId'];
        throws(fn () => game($p, $v['id'], ['type' => 'toggle', 'playerId' => $author]), '/ne peut pas/');
        if ($i === 0) { // personne ne trouve : 1 point pour l'auteur
            $points[$author]++;
        } else {
            $finder = array_values(array_diff(ids($v), [$author]))[0];
            game($p, $v['id'], ['type' => 'toggle', 'playerId' => $finder]);
            $points[$finder]++;
        }
        $v = game($p, $v['id'], ['type' => 'next']);
    }
    same($v['run']['finished'], true);
    same(totals($v), $points);
});

test('Le petit bac express : lettre, doublons et réponses hors lettre écartés, refus de l’hôte', function () {
    [$p] = app();
    $v = $p->create(['players' => FAMILY]);
    [$lea, $noe, $maman] = ids($v);
    $v = cmd($p, $v['id'], ['type' => 'start', 'kind' => 'single', 'games' => ['petitbac']]);
    same($v['run']['view']['seconds'], 60, 'un enfant joue : 60 secondes');
    same(count($v['run']['view']['categories']), 3);
    $L = $v['run']['view']['letter'];
    $w = fn ($x) => $L . $x;
    game($p, $v['id'], ['type' => 'submit', 'playerId' => $lea, 'answers' => [$w('abc'), 'Zzz', '']]);
    check(!isset($p->get($v['id'])['run']['view']['answers']), 'réponses secrètes pendant l’écriture');
    game($p, $v['id'], ['type' => 'submit', 'playerId' => $noe, 'answers' => ['l’' . $w('ABC'), $w('xyz'), $w('n')]]);
    throws(fn () => game($p, $v['id'], ['type' => 'submit', 'playerId' => $noe, 'answers' => ['a', 'b', 'c']]), '/déjà envoyées/');
    $v = game($p, $v['id'], ['type' => 'submit', 'playerId' => $maman, 'answers' => [$w('def'), $w('uvw'), $w('m')]]);
    same($v['run']['view']['phase'], 'check');
    $st = $v['run']['view']['statuses'];
    same($st[$lea], ['dup', $L === 'Z' ? 'ok' : 'letter', 'empty']);
    same($st[$noe], ['dup', 'ok', 'ok']);
    $v = game($p, $v['id'], ['type' => 'toggle', 'playerId' => $maman, 'index' => 2]); // l'hôte refuse une réponse
    same($v['run']['view']['statuses'][$maman][2], 'refused');
    $v = game($p, $v['id'], ['type' => 'validate']);
    $expectedLea = $L === 'Z' ? 1 : 0;
    same((array) $v['run']['view']['tally'], array_filter([$lea => $expectedLea, $noe => 2, $maman => 2]));
    $first = $v['run']['view']['letter'];
    $v = game($p, $v['id'], ['type' => 'nextRound']);
    check($v['run']['view']['letter'] !== $first, 'nouvelle lettre');
    foreach ([$lea, $noe, $maman] as $id) $v = game($p, $v['id'], ['type' => 'submit', 'playerId' => $id, 'answers' => ['', '', '']]);
    $v = game($p, $v['id'], ['type' => 'validate']);
    same($v['run']['finished'], true);
    same(totals($v), [$lea => $expectedLea, $noe => 2, $maman => 2], 'points versés à la fin du jeu');
});

test('Capsule : un scellage par erreur s’annule pendant 24 h, sans rien révéler', function () {
    [, $c] = app();
    $c->addEntry(false, ['author' => 'Gwen', 'kind' => 'message', 'text' => 'oups']);
    $s = $c->seal(false);
    same($s['capsule']['canUnseal'], true);
    $s = $c->unseal(false);
    same($s['capsule']['status'], 'draft');
    same($s['capsule']['opensAt'], null);
    same(count($s['capsule']['entries']), 1, 'les souvenirs sont gardés');
    check(strpos(json_encode($s, JSON_UNESCAPED_UNICODE), 'oups') === false, 'contenu toujours secret');
    $c->seal(false);
    Clock::$fixed += OnJoue\Capsule::UNSEAL_MS + 1000;
    same($c->state(false)['capsule']['canUnseal'], false);
    throws(fn () => $c->unseal(false), '/Trop tard/');
});

echo "\n" . ($count - $failures) . " / $count tests réussis (" . (getenv('ONJOUE_TEST_DB') === 'pgsql' ? 'PostgreSQL' : 'SQLite') . ")\n";
exit($failures ? 1 : 0);
