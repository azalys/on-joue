import { GameError, youngestAge } from '../util.js';

// Réglages conseillés selon le joueur le plus jeune.
export const SUGGESTED = {
  enfant: { count: 5, seconds: 45 },
  ado: { count: 7, seconds: 30 },
  adulte: { count: 9, seconds: 20 },
};

export const OBJECT_IDEAS = [
  'Cuillère', 'Clé', 'Crayon', 'Gomme', 'Chaussette', 'Bouchon', 'Pince à linge', 'Tasse',
  'Télécommande', 'Pomme', 'Brosse à dents', 'Lunettes', 'Pièce de monnaie', 'Élastique',
  'Petite voiture', 'Figurine', 'Bougie', 'Livre', 'Coquillage', 'Bouton', 'Savon', 'Peigne',
  'Balle', 'Gant', 'Trombone', 'Bonbon', 'Ciseaux', 'Fourchette',
];

function nextRemover(players, currentId) {
  const ids = players.map((p) => p.id);
  const i = ids.indexOf(currentId);
  return ids[(i + 1) % ids.length];
}

export default {
  id: 'plateau',
  name: 'Le plateau disparu',
  emoji: '🧺',
  tagline: 'Observe bien… un objet va disparaître !',
  minPlayers: 2,
  pointsLabel: 'Bonne réponse : 1 point',
  rules: {
    enfant: [
      'On pose des objets de la maison sur un plateau.',
      'Regarde-les très fort pendant le chrono.',
      'Ferme les yeux : quelqu’un enlève un objet.',
      'Ouvre les yeux et trouve celui qui manque ! 1 point par bonne réponse.',
    ],
    ado: [
      'Mémorisez les objets du plateau avant la fin du chrono.',
      'Yeux fermés : un joueur retire un objet en secret.',
      'Trouvez lequel a disparu : 1 point par bonne réponse.',
    ],
    adulte: [
      'L’hôte dispose de 5 à 10 objets selon l’âge des joueurs.',
      'Observation chronométrée, puis tout le monde ferme les yeux.',
      'Un joueur retire un objet ; les autres doivent le nommer.',
      '1 point par bonne réponse, validée sur la tablette.',
    ],
  },

  setup({ players }) {
    const youngest = youngestAge(players);
    return {
      phase: 'setup',
      youngest,
      objects: [],
      rounds: Math.min(3, players.length),
      round: 0,
      observeSeconds: SUGGESTED[youngest].seconds,
      observeStartedAt: null,
      removerId: null,
      removedIndex: null,
      guesses: {},
      correct: [],
      tally: {},
      history: [],
    };
  },

  act(s, a, ctx) {
    const host = () => ctx.requireHost();
    switch (a.type) {
      case 'configure': {
        host();
        if (s.phase !== 'setup') throw new GameError('Le plateau est déjà prêt.');
        const objects = (Array.isArray(a.objects) ? a.objects : [])
          .map((o) => String(o ?? '').trim().replace(/\s+/g, ' ').slice(0, 30))
          .filter(Boolean);
        if (objects.length < 5 || objects.length > 10) throw new GameError('Choisis entre 5 et 10 objets.');
        const lower = objects.map((o) => o.toLocaleLowerCase('fr'));
        if (new Set(lower).size !== lower.length) throw new GameError('Deux objets portent le même nom.');
        const rounds = Number(a.rounds ?? s.rounds);
        if (!Number.isInteger(rounds) || rounds < 1 || rounds > 6) throw new GameError('Entre 1 et 6 manches.');
        const seconds = Number(a.observeSeconds ?? s.observeSeconds);
        if (!Number.isInteger(seconds) || seconds < 10 || seconds > 120) throw new GameError('Observation entre 10 et 120 secondes.');
        s.objects = objects;
        s.rounds = rounds;
        s.observeSeconds = seconds;
        s.round = 1;
        s.removerId = ctx.players[0].id;
        s.phase = 'ready';
        return;
      }
      case 'setRemover': {
        host();
        if (s.phase !== 'ready') throw new GameError('Trop tard pour changer.');
        if (a.removerId !== null && !ctx.player(a.removerId)) throw new GameError('Joueur inconnu.');
        s.removerId = a.removerId;
        return;
      }
      case 'startObserve':
        host();
        if (s.phase !== 'ready') throw new GameError('Le chrono est déjà lancé.');
        s.phase = 'observe';
        s.observeStartedAt = ctx.now;
        return;
      case 'closeEyes':
        host();
        if (s.phase !== 'observe') throw new GameError('Lance d’abord l’observation.');
        s.phase = 'hide';
        return;
      case 'removed': {
        host();
        if (s.phase !== 'hide') throw new GameError('Ce n’est pas le moment.');
        const i = Number(a.index);
        if (!Number.isInteger(i) || i < 0 || i >= s.objects.length) throw new GameError('Objet inconnu.');
        s.removedIndex = i;
        s.guesses = {};
        s.phase = 'guess';
        return;
      }
      case 'guess': {
        if (s.phase !== 'guess') throw new GameError('Ce n’est pas le moment de répondre.');
        if (!ctx.canActFor(a.playerId)) throw new GameError('Ce n’est pas ta réponse.');
        if (a.playerId === s.removerId) throw new GameError('Tu as retiré l’objet : pas de réponse pour toi !');
        const i = Number(a.index);
        if (!Number.isInteger(i) || i < 0 || i >= s.objects.length) throw new GameError('Objet inconnu.');
        s.guesses[a.playerId] = i;
        return;
      }
      case 'revealAnswer':
        host();
        if (s.phase !== 'guess') throw new GameError('Ce n’est pas le moment.');
        s.correct = Object.entries(s.guesses)
          .filter(([, i]) => i === s.removedIndex)
          .map(([id]) => id);
        s.phase = 'answer';
        return;
      case 'toggleCorrect': {
        host();
        if (s.phase !== 'answer') throw new GameError('Révèle d’abord la réponse.');
        if (!ctx.player(a.playerId) || a.playerId === s.removerId) throw new GameError('Ce joueur ne peut pas marquer.');
        s.correct = s.correct.includes(a.playerId) ? s.correct.filter((id) => id !== a.playerId) : [...s.correct, a.playerId];
        return;
      }
      case 'validate': {
        host();
        if (s.phase !== 'answer') throw new GameError('Révèle d’abord la réponse.');
        for (const id of s.correct) s.tally[id] = (s.tally[id] ?? 0) + 1;
        s.history.push({ round: s.round, removerId: s.removerId, removed: s.objects[s.removedIndex], correct: [...s.correct] });
        if (s.round < s.rounds) {
          s.phase = 'roundEnd';
        } else {
          s.phase = 'done';
          ctx.finish(
            ctx.players
              .filter((p) => s.tally[p.id] > 0)
              .map((p) => ({
                playerId: p.id,
                points: s.tally[p.id],
                reason: s.tally[p.id] > 1 ? `${s.tally[p.id]} bonnes réponses` : '1 bonne réponse',
              })),
          );
        }
        return;
      }
      case 'nextRound':
        host();
        if (s.phase !== 'roundEnd') throw new GameError('La manche n’est pas finie.');
        s.round += 1;
        s.removerId = nextRemover(ctx.players, s.removerId ?? ctx.players.at(-1).id);
        s.removedIndex = null;
        s.correct = [];
        s.guesses = {};
        s.observeStartedAt = null;
        s.phase = 'ready';
        return;
      default:
        throw new GameError('Action inconnue.');
    }
  },

  view(s, ctx) {
    const answerKnown = ['answer', 'roundEnd', 'done'].includes(s.phase);
    const v = {
      phase: s.phase,
      youngest: s.youngest,
      suggested: SUGGESTED[s.youngest],
      ideas: s.phase === 'setup' ? OBJECT_IDEAS : undefined,
      objects: s.objects,
      rounds: s.rounds,
      round: s.round,
      observeSeconds: s.observeSeconds,
      observeStartedAt: s.observeStartedAt,
      removerId: s.removerId,
      removedIndex: answerKnown ? s.removedIndex : null,
      correct: answerKnown ? s.correct : [],
      tally: s.tally,
      history: s.history,
    };
    if (s.phase === 'guess') {
      v.answered = Object.keys(s.guesses);
      if (ctx.viewer !== 'host' && ctx.viewer in s.guesses) v.myGuess = s.guesses[ctx.viewer];
    } else if (answerKnown) {
      v.guesses = s.guesses;
    }
    return v;
  },
};
