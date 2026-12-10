import { GameError, pick } from '../util.js';
import { MISSIONS } from '../content/missions.js';

export const MAX_CHANGES = 2;
export const POINTS_PER_MISSION = 2;

function drawMission(age, used, rng) {
  const pool = MISSIONS[age].filter((m) => !used.includes(m));
  const text = pick(pool.length ? pool : MISSIONS[age], rng);
  used.push(text);
  return text;
}

export default {
  id: 'mission',
  name: 'Mission secrète',
  emoji: '🕵️',
  tagline: 'Un défi secret à réussir pendant le repas',
  minPlayers: 2,
  pointsLabel: 'Mission réussie : 2 points',
  rules: {
    enfant: [
      'Chacun reçoit une mission secrète.',
      'Réussis-la pendant le repas sans qu’on te repère !',
      'À la fin, on révèle les missions. Réussie = 2 points.',
    ],
    ado: [
      'Chacun reçoit une mission secrète, adaptée à son âge.',
      'Accomplis-la pendant le repas, l’air de rien.',
      'Révélation à la fin : chaque mission réussie vaut 2 points.',
    ],
    adulte: [
      'Chacun reçoit discrètement un défi à accomplir pendant le repas.',
      'Vous pouvez changer de mission deux fois avant de l’accepter.',
      'À la fin, l’hôte révèle et valide les missions : 2 points par réussite.',
    ],
  },

  setup({ players, rng }) {
    const used = [];
    const missions = {};
    for (const p of players) {
      missions[p.id] = { text: drawMission(p.age, used, rng), changes: 0, accepted: false };
    }
    return {
      phase: 'deal',
      order: players.map((p) => p.id),
      missions,
      used,
      reveal: { index: 0, shown: false },
      results: {},
    };
  },

  act(s, a, ctx) {
    switch (a.type) {
      case 'change': {
        if (s.phase !== 'deal') throw new GameError('Trop tard pour changer de mission.');
        if (!ctx.canActFor(a.playerId)) throw new GameError('Ce n’est pas ta mission.');
        const m = s.missions[a.playerId];
        if (!m || m.accepted) throw new GameError('Mission déjà acceptée.');
        if (m.changes >= MAX_CHANGES) throw new GameError('Plus de changement possible.');
        m.text = drawMission(ctx.player(a.playerId).age, s.used, ctx.rng);
        m.changes += 1;
        return;
      }
      case 'accept': {
        if (s.phase !== 'deal') throw new GameError('Les missions sont déjà distribuées.');
        if (!ctx.canActFor(a.playerId)) throw new GameError('Ce n’est pas ta mission.');
        const m = s.missions[a.playerId];
        if (!m) throw new GameError('Joueur inconnu.');
        m.accepted = true;
        if (s.order.every((id) => s.missions[id].accepted)) s.phase = 'meal';
        return;
      }
      case 'startReveal':
        ctx.requireHost();
        if (s.phase !== 'meal') throw new GameError('Tout le monde n’a pas encore sa mission.');
        s.phase = 'reveal';
        s.reveal = { index: 0, shown: false };
        return;
      case 'show':
        ctx.requireHost();
        if (s.phase !== 'reveal') throw new GameError('Pas de révélation en cours.');
        s.reveal.shown = true;
        return;
      case 'judge': {
        ctx.requireHost();
        if (s.phase !== 'reveal' || !s.reveal.shown) throw new GameError('Révèle d’abord la mission.');
        const pid = s.order[s.reveal.index];
        s.results[pid] = Boolean(a.success);
        s.reveal = { index: s.reveal.index + 1, shown: false };
        if (s.reveal.index >= s.order.length) {
          s.phase = 'done';
          ctx.finish(
            s.order
              .filter((id) => s.results[id])
              .map((id) => ({ playerId: id, points: POINTS_PER_MISSION, reason: 'Mission réussie' })),
          );
        }
        return;
      }
      default:
        throw new GameError('Action inconnue.');
    }
  },

  view(s, ctx) {
    const v = {
      phase: s.phase,
      order: s.order,
      accepted: Object.fromEntries(s.order.map((id) => [id, s.missions[id].accepted])),
      maxChanges: MAX_CHANGES,
    };
    if (s.phase === 'deal' || s.phase === 'meal') {
      v.secrets = {};
      for (const id of s.order) {
        if (!ctx.canSee(id)) continue;
        const m = s.missions[id];
        v.secrets[id] = { text: m.text, changesLeft: MAX_CHANGES - m.changes };
      }
    }
    if (s.phase === 'reveal') {
      const pid = s.order[s.reveal.index];
      v.reveal = {
        index: s.reveal.index,
        playerId: pid,
        shown: s.reveal.shown,
        text: s.reveal.shown ? s.missions[pid].text : null,
      };
      v.results = s.results;
      v.revealed = s.order.slice(0, s.reveal.index).map((id) => ({ id, text: s.missions[id].text }));
      if (ctx.viewer !== 'host') v.myMission = s.missions[ctx.viewer]?.text ?? null;
    }
    if (s.phase === 'done') {
      v.results = s.results;
      v.revealed = s.order.map((id) => ({ id, text: s.missions[id].text }));
    }
    return v;
  },
};
