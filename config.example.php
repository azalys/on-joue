<?php
// Réglages par défaut de « On joue ! ».
// Pour les modifier : copier ce fichier en config.php (non versionné) et changer les valeurs voulues.
return [
    // Chaque famille crée son compte (nom, identifiant, code secret) et ne voit que ses parties et sa capsule.
    // Code d'inscription : s'il est rempli, il faut le connaître pour créer une nouvelle famille.
    // Vide ('') : n'importe qui peut créer sa famille.
    // Les téléphones rejoignent une partie avec son code à 4 lettres, sans compte.
    'signup_code' => '',

    // Dossier des données (base SQLite, photos de la capsule). Il doit rester HORS du dossier public.
    'data_dir' => __DIR__ . '/data',

    // Base de données.
    // - 'sqlite' (par défaut) : un simple fichier dans data_dir, rien à installer. Idéal en local.
    // - 'pgsql' : PostgreSQL, par exemple chez l'hébergeur. Les tables sont créées automatiquement.
    'db' => [
        'driver' => 'sqlite',
        'host' => '',
        'port' => 5432,
        'name' => '',
        'user' => '',
        'password' => '',
    ],

    // Délai d'ouverture de la capsule de test (mode démo), en secondes.
    'demo_capsule_seconds' => 120,

    // Fuseau horaire utilisé pour la date d'ouverture de la capsule.
    'timezone' => 'Europe/Paris',
];
