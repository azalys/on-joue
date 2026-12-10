<?php
declare(strict_types=1);

// Chargement des classes et de la configuration. Aucune dépendance externe.

if (PHP_VERSION_ID < 80100) {
    http_response_code(500);
    exit('On joue ! nécessite PHP 8.1 ou plus récent.');
}

require_once __DIR__ . '/Util.php';
require_once __DIR__ . '/Db.php';
require_once __DIR__ . '/Content/Missions.php';
require_once __DIR__ . '/Content/Phrases.php';
require_once __DIR__ . '/Content/Objects.php';
require_once __DIR__ . '/Content/Cards.php';
require_once __DIR__ . '/Games/Game.php';
require_once __DIR__ . '/Games/Mission.php';
require_once __DIR__ . '/Games/Dessin.php';
require_once __DIR__ . '/Games/Plateau.php';
require_once __DIR__ . '/Games/Trente.php';
require_once __DIR__ . '/Games/CardTurn.php';
require_once __DIR__ . '/Games/Mime.php';
require_once __DIR__ . '/Games/Interdit.php';
require_once __DIR__ . '/Games/Categorie.php';
require_once __DIR__ . '/Games/MemeIdee.php';
require_once __DIR__ . '/Games/Combien.php';
require_once __DIR__ . '/Games/Piege.php';
require_once __DIR__ . '/Games/Fredonne.php';
require_once __DIR__ . '/Games/QuiLaDit.php';
require_once __DIR__ . '/Games/PetitBac.php';
require_once __DIR__ . '/Games/Registry.php';
require_once __DIR__ . '/Families.php';
require_once __DIR__ . '/Parties.php';
require_once __DIR__ . '/Capsule.php';
require_once __DIR__ . '/App.php';

/** Configuration : config.php (à créer depuis config.example.php), puis variables d'environnement. */
function onjoue_config(): array
{
    $root = dirname(__DIR__);
    $config = require $root . '/config.example.php';
    if (is_file($root . '/config.php')) {
        $config = array_merge($config, require $root . '/config.php');
    }
    $env = [
        'ONJOUE_SIGNUP_CODE' => 'signup_code',
        'ONJOUE_DATA_DIR' => 'data_dir',
        'ONJOUE_DEMO_CAPSULE_SECONDS' => 'demo_capsule_seconds',
        'ONJOUE_TIMEZONE' => 'timezone',
    ];
    foreach ($env as $var => $key) {
        $value = getenv($var);
        if ($value !== false) $config[$key] = $value;
    }
    foreach (['driver', 'host', 'port', 'name', 'user', 'password', 'file'] as $key) {
        $value = getenv('ONJOUE_DB_' . strtoupper($key));
        if ($value !== false) $config['db'][$key] = $value;
    }
    date_default_timezone_set($config['timezone']);
    return $config;
}
