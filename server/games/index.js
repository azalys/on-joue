/**
 * Registre des mini-jeux.
 *
 * Pour ajouter un jeu : créer un module qui exporte
 *   { id, name, emoji, tagline, minPlayers, pointsLabel, rules: {enfant, ado, adulte},
 *     setup({players, rng, now}) -> state,
 *     act(state, action, ctx)   // modifie state ; appelle ctx.finish(awards) une seule fois à la fin
 *     view(state, ctx) -> objet envoyé à l'écran (ctx.viewer = 'host' ou id du joueur) }
 * puis l'ajouter ci-dessous et créer son écran dans public/js/games/.
 *
 * Les points passent uniquement par ctx.finish([{playerId, points, reason}]) :
 * le système de scores (table score_events) n'a pas à connaître les jeux.
 */
import mission from './mission.js';
import dessin from './dessin.js';
import plateau from './plateau.js';
import trente from './trente.js';

export const GAMES = [mission, dessin, plateau, trente];
export const gameById = Object.fromEntries(GAMES.map((g) => [g.id, g]));

export function gameMeta(g) {
  return { id: g.id, name: g.name, emoji: g.emoji, tagline: g.tagline, minPlayers: g.minPlayers, pointsLabel: g.pointsLabel, rules: g.rules };
}
