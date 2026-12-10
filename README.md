# On joue !

Boîte de mini-jeux familiale pour les soirées à la maison. La tablette sert d’écran commun ;
les téléphones sont facultatifs et servent surtout aux missions secrètes et aux réponses privées.

## Lancer en local

Prérequis : **Node.js 22.13 ou plus récent** (aucune dépendance à installer : serveur HTTP natif + SQLite intégré à Node).

```bash
npm start
```

Le terminal affiche deux adresses :

- `http://localhost:3000` sur l’ordinateur qui fait tourner le serveur ;
- `http://192.168.x.x:3000` pour la tablette et les téléphones, connectés au même wifi.

Les parties et la capsule sont sauvegardées dans `data/` (base `on-joue.sqlite` + photos de la capsule).

Variables utiles :

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `PORT` | port HTTP | `3000` |
| `HOST` | interface d’écoute | `0.0.0.0` |
| `ONJOUE_DATA_DIR` | dossier des données | `./data` |
| `ONJOUE_DEMO_CAPSULE_SECONDS` | délai d’ouverture de la capsule de test | `120` |

`npm run dev` relance le serveur à chaque modification.

## Tests

```bash
npm test      # règles des jeux, scores, capsule (node:test)
npm run e2e   # parcours complet dans Chromium : tablette en paysage + téléphone en portrait
```

`npm run e2e` nécessite Playwright (`npm i -D playwright && npx playwright install chromium`). Il démarre son propre
serveur sur une base temporaire, joue une soirée de 3 jeux, puis le plateau disparu, et teste la capsule de démo :
verrou côté serveur, et horloge de la tablette avancée de 2 ans. Il redémarre aussi le serveur pour vérifier la sauvegarde.
Les captures d’écran sont écrites dans `tests/e2e/captures/`.

## Ce qui est jouable

- **Démarrage** : nombre de joueurs, prénom ou pseudo, et Enfant / Ado / Adulte pour chacun (pas de date de naissance).
- **Jouer à un jeu** ou **Lancer une soirée de 3 jeux** : scores après chaque jeu, récapitulatif avec podium à la fin.
- **Une seule tablette** : chaque information privée est précédée d’un écran « Passe la tablette à … ».
- **Téléphones** : on rejoint avec le code à 4 lettres et son prénom, sans compte. La tablette n’affiche alors plus
  les secrets de ce joueur ; elle peut reprendre la main s’il se déconnecte.
- **Consignes adaptées** : règles par tranche d’âge (onglets si plusieurs âges), textes des tours selon l’âge du joueur,
  missions et phrases tirées dans la bonne tranche. Les points ne dépendent pas de l’âge.

| Jeu | Règle | Points |
| --- | --- | --- |
| 🕵️ Mission secrète | mission selon l’âge, 2 changements possibles avant d’accepter, révélation une par une, l’hôte valide | 2 par mission réussie |
| 🚂 Le dessin qui déraille | un « train » de wagons : phrase → dessin → description… ; chacun ne voit que le wagon précédent ; dessin tactile avec gomme et annulation ; rediffusion puis choix du passage du déraillement | 1 pour l’auteur du wagon choisi |
| 🧺 Le plateau disparu | 5 à 10 objets (conseil selon le plus jeune), observation chronométrée, un joueur retire un objet yeux fermés, réponses à voix haute ou sur téléphone, validation par l’hôte | 1 par bonne réponse |
| ⏱️ Trente secondes pile | le compteur s’affiche 3 s puis disparaît ; écarts révélés après le dernier joueur | 2 pour le plus proche, ex æquo compris |

**Capsule temporelle** (sans points) : messages, photos et prédictions. Le contenu reste secret jusqu’à l’ouverture.
Avant de sceller, l’écran affiche la date exacte d’ouverture (un an plus tard, calculée par le serveur). Ensuite, un
compte à rebours s’affiche. Le serveur refuse l’accès au contenu, photos comprises, avant cette date : l’heure de la
tablette n’entre pas en jeu. Une seule capsule en cours par famille (contrainte en base). Après ouverture, elle est
archivée et on peut en créer une nouvelle. Le mode démo utilise une capsule de test séparée, qui s’ouvre peu après le scellage.

## Architecture

```
server/
  index.js          démarrage, adresses réseau
  app.js            routes HTTP, fichiers statiques, Server-Sent Events
  db.js             schéma SQLite
  parties.js        parties, joueurs, téléphones, vues privées, registre des points
  capsule.js        capsule temporelle (date et verrou côté serveur)
  games/*.js        règles de chaque mini-jeu
  content/*.js      missions et phrases par tranche d’âge
public/
  js/app.js         accueil, création de partie, routeur
  js/host.js        écrans de la tablette (menu, jeu, scores, récap)
  js/player.js      écrans des téléphones
  js/capsule.js     capsule temporelle
  js/canvas.js      zone de dessin tactile
  js/games/*.js     écrans de chaque mini-jeu (tablette + téléphone)
```

Le serveur fait autorité : chaque action est validée par les règles du jeu puis sauvegardée. Chaque écran reçoit
une **vue filtrée** : un téléphone ne reçoit que ses propres secrets, et la tablette ne reçoit pas ceux des joueurs
reliés à un téléphone.

### Ajouter un jeu

1. Créer `server/games/mon-jeu.js` avec `{ id, name, emoji, tagline, minPlayers, pointsLabel, rules: {enfant, ado, adulte}, setup, act, view }`
   et l’ajouter dans `server/games/index.js`.
2. Créer `public/js/games/mon-jeu.js` qui exporte `host(ctx)` et `player(ctx)`, et l’ajouter dans `public/js/games/index.js`.

Le jeu attribue ses points en appelant une seule fois `ctx.finish([{ playerId, points, reason }])`. Le registre
`score_events`, les écrans de scores et le récapitulatif fonctionnent sans modification.

## Limites connues de cette première version

- Pensée pour le réseau de la maison : il n’y a pas de mot de passe hôte. Toute personne qui a l’adresse du serveur
  sur le réseau local peut piloter une partie ou consulter la liste des parties.
- Une installation correspond à une famille.
- Le verrou de la capsule repose sur l’horloge **du serveur**. Quelqu’un qui a accès à la machine serveur (réglage de
  l’heure ou fichiers de `data/`) peut contourner le verrou.
- Le temps de dessin est indicatif : il prévient quand le temps est écoulé, sans envoyer le dessin automatiquement.
- `node:sqlite` est encore marqué expérimental dans Node 22 ; l’avertissement est masqué au démarrage.
