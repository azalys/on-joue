import { GameError } from '../util.js';

export const TARGET_MS = 30_000;
export const WIN_POINTS = 2;

/** Écart en centièmes de seconde : deux joueurs au même centième sont ex æquo. */
export function gapCs(ms) {
  return Math.abs(Math.round(ms / 10) - TARGET_MS / 10);
}

export default {
  id: 'trente',
  name: 'Trente secondes pile',
  emoji: '⏱️',
  tagline: 'Arrête le chrono à 30 secondes… sans le voir !',
  minPlayers: 2,
  pointsLabel: 'Le plus proche de 30 s : 2 points (ex æquo compris)',
  rules: {
    enfant: [
      'Appuie sur « Partez ! » : le chrono démarre puis se cache.',
      'Compte dans ta tête : 1 crocodile, 2 crocodiles…',
      'Appuie sur STOP quand tu penses qu’il y a 30 secondes.',
      'Le plus proche gagne 2 points.',
    ],
    ado: [
      'Lance le chrono : il disparaît au bout de 3 secondes.',
      'Appuie sur STOP quand tu crois que 30 secondes sont passées.',
      'Les écarts s’affichent après le dernier joueur. Le plus proche : 2 points.',
    ],
    adulte: [
      'Chacun son tour, lancez le chrono puis arrêtez-le à 30 secondes, de tête.',
      'Le compteur disparaît après 3 secondes.',
      'Les écarts sont révélés à la fin. Le plus proche gagne 2 points, ex æquo compris.',
    ],
  },

  setup({ players }) {
    return { phase: 'turns', order: players.map((p) => p.id), results: {} };
  },

  act(s, a, ctx) {
    if (a.type !== 'record') throw new GameError('Action inconnue.');
    if (s.phase !== 'turns') throw new GameError('Tout le monde a déjà joué.');
    if (!s.order.includes(a.playerId) || !ctx.canActFor(a.playerId)) throw new GameError('Ce n’est pas ton tour.');
    if (a.playerId in s.results) throw new GameError('Tu as déjà joué.');
    const ms = Math.round(Number(a.ms));
    if (!Number.isFinite(ms) || ms < 500 || ms > 600_000) throw new GameError('Temps invalide.');
    s.results[a.playerId] = ms;
    if (s.order.every((id) => id in s.results)) {
      s.phase = 'results';
      const best = Math.min(...s.order.map((id) => gapCs(s.results[id])));
      ctx.finish(
        s.order
          .filter((id) => gapCs(s.results[id]) === best)
          .map((id) => ({ playerId: id, points: WIN_POINTS, reason: 'Le plus proche des 30 secondes' })),
      );
    }
  },

  view(s) {
    const done = s.order.filter((id) => id in s.results);
    if (s.phase === 'turns') return { phase: 'turns', order: s.order, done };
    const ranking = s.order
      .map((id) => ({ id, ms: s.results[id], gapMs: gapCs(s.results[id]) * 10, signedMs: Math.round(s.results[id] / 10) * 10 - TARGET_MS }))
      .sort((a, b) => a.gapMs - b.gapMs);
    const best = ranking[0].gapMs;
    return { phase: 'results', order: s.order, done, ranking, winners: ranking.filter((r) => r.gapMs === best).map((r) => r.id) };
  },
};
