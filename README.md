# On joue !

Boîte de mini-jeux familiale pour les soirées à la maison. La tablette sert d’écran commun ;
les téléphones sont facultatifs et servent surtout aux missions secrètes et aux réponses privées.

**Comptes famille** : chaque famille crée son compte (nom, identifiant, code secret, sans e-mail) et ne voit que
ses parties, ses scores et sa capsule. Les enfants n’ont rien à créer ; les téléphones rejoignent une partie avec son
code à 4 lettres, sans compte.

**Technique** : PHP 8.1+ (sans framework ni dépendance) et JavaScript sans étape de compilation.
Base de données **SQLite** en local (un simple fichier) ou **PostgreSQL** en production.

## Lancer en local

```bash
php -S 0.0.0.0:8000 -t public
```

Puis ouvrir `http://localhost:8000`. Pour la tablette et les téléphones, utiliser l’adresse IP de l’ordinateur sur
le wifi de la maison (par exemple `http://192.168.1.20:8000`).

Les données vont dans `data/` (base `on-joue.sqlite`, photos de la capsule). Rien à installer d’autre.

Sous macOS ou Linux, `PHP_CLI_SERVER_WORKERS=4 php -S …` permet de traiter plusieurs appareils en parallèle.

## Configuration

Les réglages par défaut sont dans `config.example.php`. Pour les changer, créer un `config.php` (non versionné)
qui reprend seulement les clés à modifier :

| Clé | Rôle |
| --- | --- |
| `signup_code` | code d’inscription pour créer une nouvelle famille (vide = inscription libre) |
| `db` | `sqlite` par défaut, ou `pgsql` avec `host`, `port`, `name`, `user`, `password` |
| `data_dir` | dossier des données (photos, base SQLite), **hors** du dossier `public/` |
| `demo_capsule_seconds` | délai d’ouverture de la capsule de test |
| `timezone` | fuseau horaire de la date d’ouverture de la capsule (`Europe/Paris`) |

## Mettre en ligne (alwaysdata)

Une seule commande, depuis un ordinateur qui a `ssh` et `rsync` :

```bash
./deploy.sh
```

La première fois :

1. `cp deploy.env.example deploy.env` puis compléter `deploy.env` : accès SSH, mot de passe PostgreSQL, et éventuellement un code d’inscription.
   Ce fichier n’est jamais envoyé dans Git.
2. Dans l’admin alwaysdata, créer le site `onjoue.latanieregeek.com` (type PHP 8.1 ou plus récent) dont le
   dossier racine est `onjoue/public` (ou `DEPLOY_PATH/public`).
3. Lancer `./deploy.sh --cle` : cela installe une clé SSH sur le serveur (ton mot de passe SSH est demandé une dernière fois).
   Ensuite, `./deploy.sh` ne demande plus jamais de mot de passe. Sans clé, il le demande une seule fois par déploiement.
4. Lancer `./deploy.sh`.

Le script :
- lance les tests ;
- envoie les fichiers par rsync, sans toucher au dossier `data/` du serveur ;
- écrit `config.php` sur le serveur à partir de `deploy.env` ;
- vérifie la connexion à PostgreSQL (les tables sont créées automatiquement au premier passage) ;
- vérifie que le site répond.

Si l’hébergeur ne permet pas de pointer le site vers `public/`, le `.htaccess` à la racine redirige tout vers
`public/` et bloque l’accès au code et aux données.

## Tests

```bash
php tests/run.php            # règles des jeux, scores, capsule (SQLite en mémoire)
node tests/e2e/parcours.mjs  # parcours complet dans Chromium : tablette en paysage + téléphone en portrait
```

Les tests de règles peuvent aussi tourner sur une base PostgreSQL **de test**, qui est vidée à chaque test :
`ONJOUE_TEST_DB=pgsql ONJOUE_DB_HOST=… ONJOUE_DB_NAME=… ONJOUE_DB_USER=… ONJOUE_DB_PASSWORD=… php tests/run.php`.

Le parcours e2e nécessite Node et Playwright (`npm i -D playwright && npx playwright install chromium`). Il lance le serveur
PHP intégré avec un code d’inscription, puis :
- crée une famille depuis la tablette, puis vérifie qu’une seconde famille ne voit ni ses parties ni sa capsule ;
- joue une soirée de 3 jeux, puis le plateau disparu ;
- teste la capsule de démo : verrou serveur, et tablette dont l’horloge avance de 2 ans ;
- redémarre le serveur pour vérifier la sauvegarde.

Avec les variables `ONJOUE_DB_*`, il tourne sur PostgreSQL.

## Ce qui est jouable

- **Démarrage** : nombre de joueurs, prénom ou pseudo, et Enfant / Ado / Adulte pour chacun (pas de date de naissance).
- **Jouer à un jeu** ou **Lancer une soirée de 3 jeux** : scores après chaque jeu, récapitulatif avec podium à la fin.
- **Une seule tablette** : chaque information privée est précédée d’un écran « Passe la tablette à … ».
- **Téléphones** : on rejoint avec le code à 4 lettres et son prénom, sans compte. La tablette n’affiche
  alors plus les secrets de ce joueur ; elle peut reprendre la main s’il se déconnecte.
- **Consignes adaptées** : règles par tranche d’âge, textes des tours selon l’âge du joueur, missions et phrases tirées
  dans la bonne tranche. Les points ne dépendent pas de l’âge.

| Jeu | Règle | Points |
| --- | --- | --- |
| 🕵️ Mission secrète | mission selon l’âge, 2 changements possibles avant d’accepter, révélation une par une, l’hôte valide | 2 par mission réussie |
| 🚂 Le dessin qui déraille | un « train » de wagons : phrase → dessin → description… ; chacun ne voit que le wagon précédent ; dessin tactile avec gomme et annulation ; rediffusion puis choix du passage du déraillement | 1 pour l’auteur du wagon choisi |
| 🧺 Le plateau disparu | 5 à 10 objets (conseil selon le plus jeune), observation chronométrée, un joueur retire un objet yeux fermés, réponses à voix haute ou sur téléphone, validation par l’hôte | 1 par bonne réponse |
| ⏱️ Trente secondes pile | le compteur s’affiche 3 s puis disparaît ; écarts révélés après le dernier joueur | 2 pour le plus proche, ex æquo compris |

**Capsule temporelle** (sans points) : messages, photos et prédictions, au contenu secret jusqu’à l’ouverture.
- **Avant le scellage** : l’écran affiche la date exacte d’ouverture, un an plus tard, calculée par le serveur.
- **Après le scellage** : un compte à rebours s’affiche. Le serveur refuse l’accès au contenu, photos comprises, avant
  la date ; l’heure de la tablette n’y change rien.
- **Une seule capsule en cours** par famille, garanti par une contrainte en base. Une fois ouverte, la capsule est
  archivée et on peut en créer une nouvelle.
- **Mode démo** : il utilise une capsule de test séparée, qui s’ouvre peu après le scellage.

## Architecture

```
public/                 seul dossier exposé sur le web
  index.html, css/, js/ interface (tablette, téléphones, capsule)
  js/games/*.js         écrans de chaque mini-jeu (tablette + téléphone)
  api.php               point d’entrée de l’API (api.php?r=/parties/…)
src/
  App.php               routes, famille connectée
  Families.php          comptes famille (code secret haché, cookie signé, limite d’essais)
  Db.php                connexion SQLite / PostgreSQL, création des tables
  Parties.php           parties, joueurs, téléphones, vues privées, registre des points
  Capsule.php           capsule temporelle (date et verrou côté serveur)
  Games/*.php           règles de chaque mini-jeu
  Content/*.php         missions, phrases et objets par tranche d’âge
config.example.php      réglages par défaut
deploy.sh               mise en ligne
```

Le serveur fait autorité : chaque action est validée par les règles du jeu, puis enregistrée dans une transaction
qui verrouille la partie. Deux téléphones qui jouent en même temps ne s’écrasent donc pas.

Les écrans redemandent l’état toutes les 1,5 seconde. Le serveur répond « rien de neuf » tant que rien n’a changé.
Chaque écran reçoit une **vue filtrée** :
- un téléphone ne reçoit que ses propres secrets ;
- la tablette ne reçoit pas les secrets des joueurs reliés à un téléphone.

### Ajouter un jeu

1. Créer `src/Games/MonJeu.php`, qui implémente `Game` (`meta`, `setup`, `act`, `view`). Ajouter ce fichier dans
   `src/bootstrap.php` et la classe dans `src/Games/Registry.php`.
2. Créer `public/js/games/mon-jeu.js`, qui exporte `host(ctx)` et `player(ctx)`, et l’ajouter dans `public/js/games/index.js`.

Le jeu attribue ses points en appelant une seule fois `$ctx->finish([['playerId' => …, 'points' => …, 'reason' => …]])`.
Le registre `score_events`, les écrans de scores et le récapitulatif fonctionnent sans modification.

## Limites connues

- **Un compte par famille, partagé par ses membres.** Toute personne qui connaît l’identifiant et le code secret de la
  famille peut gérer ses parties et sa capsule. Il n’y a pas encore d’écran pour changer le code secret.
- **Un code de partie à 4 lettres suffit pour rejoindre une partie** et voir les prénoms des joueurs. Les essais au
  hasard sont limités (30 échecs par quart d’heure et par adresse).
- **Le verrou de la capsule repose sur l’horloge du serveur.** Quelqu’un qui a accès à l’hébergement (base de données
  ou fichiers de `data/`) peut contourner le verrou.
- **Le temps de dessin est indicatif** : il prévient quand le temps est écoulé, sans envoyer le dessin automatiquement.
- **Les mises à jour arrivent avec un délai** : les écrans se rafraîchissent toutes les 1,5 s, donc une action faite
  sur un téléphone apparaît sur la tablette jusqu’à 1,5 s plus tard.
