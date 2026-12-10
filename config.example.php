<?php
// Réglages par défaut de « On joue ! ».
// Pour les modifier : copier ce fichier en config.php (non versionné) et changer les valeurs voulues.
return [
    // Code familial demandé sur la tablette pour créer des parties et ouvrir la capsule.
    // Les téléphones rejoignent une partie avec son code à 4 lettres, sans ce code.
    // Laisser vide ('') pour ne rien demander (réseau de la maison uniquement).
    'access_code' => '',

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
