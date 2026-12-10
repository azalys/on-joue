// Écrans des mini-jeux. Chaque module exporte :
//   host(ctx)   -> écran de la tablette
//   player(ctx) -> écran du téléphone d'un joueur
// Pour ajouter un jeu : créer son module ici et côté serveur (src/Games/).
import * as mission from './mission.js';
import * as dessin from './dessin.js';
import * as plateau from './plateau.js';
import * as trente from './trente.js';
import * as mime from './mime.js';
import * as categorie from './categorie.js';
import * as interdit from './interdit.js';
import * as memeidee from './memeidee.js';
import * as combien from './combien.js';
import * as piege from './piege.js';
import * as fredonne from './fredonne.js';
import * as quiladit from './quiladit.js';
import * as petitbac from './petitbac.js';

export const SCREENS = { mission, dessin, plateau, trente, mime, categorie, interdit, memeidee, combien, piege, fredonne, quiladit, petitbac };
