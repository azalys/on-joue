// Écrans des mini-jeux. Chaque module exporte :
//   host(ctx)   -> écran de la tablette
//   player(ctx) -> écran du téléphone d'un joueur
// Pour ajouter un jeu : créer son module ici et côté serveur (server/games/).
import * as mission from './mission.js';
import * as dessin from './dessin.js';
import * as plateau from './plateau.js';
import * as trente from './trente.js';

export const SCREENS = { mission, dessin, plateau, trente };
