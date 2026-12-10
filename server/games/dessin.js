import { GameError, shuffle } from '../util.js';
import { PHRASES } from '../content/phrases.js';

// Temps de dessin conseillé selon l'âge du dessinateur (limite douce).
export const DRAW_SECONDS = { enfant: 90, ado: 75, adulte: 60 };
const MAX_DRAWING_CHARS = 900_000; // ~650 Ko d'image

function ideasFor(age, rng, exclude = []) {
  const pool = PHRASES[age].filter((p) => !exclude.includes(p));
  return shuffle(pool.length >= 3 ? pool : PHRASES[age], rng).slice(0, 3);
}

/**
 * Le train des dessins : chaque contribution est un « wagon ».
 * Wagon 0 = phrase de départ, puis on alterne dessin / description.
 * Chaque joueur ne voit que le wagon précédent.
 */
export default {
  id: 'dessin',
  name: 'Le dessin qui déraille',
  emoji: '🚂',
  tagline: 'Phrase, dessin, phrase… jusqu’où ira le train ?',
  minPlayers: 2,
  pointsLabel: 'Le wagon qui a fait dérailler le train : 1 point',
  rules: {
    enfant: [
      'Le premier joueur choisit une phrase.',
      'Le suivant la dessine, le suivant devine le dessin… chacun son tour !',
      'Tu ne vois que ce que la personne d’avant a fait.',
      'À la fin, on regarde tout le train et on montre où ça a déraillé.',
    ],
    ado: [
      'Une phrase de départ, puis on alterne : dessin, description, dessin…',
      'Chacun ne voit que le wagon précédent.',
      'À la fin, on rejoue le train et on désigne le wagon du déraillement : 1 point pour son auteur.',
    ],
    adulte: [
      'Chaque contribution est un wagon : phrase, puis dessin, puis description…',
      'Chacun ne voit que le wagon précédent, rien d’autre.',
      'On rejoue tout le train, puis on désigne le passage où tout a déraillé.',
      'Le wagon choisi rapporte 1 point à son auteur.',
    ],
  },

  setup({ players, rng }) {
    const n = players.length;
    const start = Math.floor(rng() * n);
    const order = players.map((_, i) => players[(start + i) % n].id);
    const contributions = n >= 3 ? n : 4;
    const slots = [{ kind: 'phrase', authorId: order[0], content: null }];
    for (let k = 1; k <= contributions; k++) {
      slots.push({ kind: k % 2 === 1 ? 'drawing' : 'text', authorId: order[k % n], content: null });
    }
    const firstAge = players.find((p) => p.id === order[0]).age;
    return { phase: 'chain', slots, current: 0, ideas: ideasFor(firstAge, rng), replayIndex: 0, derailed: null };
  },

  act(s, a, ctx) {
    switch (a.type) {
      case 'ideas': {
        if (s.phase !== 'chain' || s.current !== 0) throw new GameError('La phrase est déjà choisie.');
        const author = s.slots[0].authorId;
        if (!ctx.canActFor(author)) throw new GameError('Ce n’est pas ton tour.');
        s.ideas = ideasFor(ctx.player(author).age, ctx.rng, s.ideas);
        return;
      }
      case 'submit': {
        if (s.phase !== 'chain') throw new GameError('Le train est complet.');
        const slot = s.slots[s.current];
        if (a.playerId !== slot.authorId || !ctx.canActFor(slot.authorId)) throw new GameError('Ce n’est pas ton tour.');
        let content = a.content;
        if (slot.kind === 'drawing') {
          if (typeof content !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(content))
            throw new GameError('Dessin invalide.');
          if (content.length > MAX_DRAWING_CHARS) throw new GameError('Dessin trop lourd.');
        } else {
          content = String(content ?? '').trim().replace(/\s+/g, ' ');
          if (content.length < 2) throw new GameError('Écris au moins quelques lettres.');
          if (content.length > 120) throw new GameError('120 caractères maximum.');
        }
        slot.content = content;
        s.current += 1;
        if (s.current >= s.slots.length) {
          s.phase = 'replay';
          s.replayIndex = 0;
        }
        return;
      }
      case 'next':
        ctx.requireHost();
        if (s.phase !== 'replay') throw new GameError('Pas de rediffusion en cours.');
        if (s.replayIndex < s.slots.length - 1) s.replayIndex += 1;
        else s.phase = 'vote';
        return;
      case 'derail': {
        ctx.requireHost();
        if (s.phase !== 'vote') throw new GameError('Regardez d’abord tout le train.');
        const k = Number(a.slot);
        if (!Number.isInteger(k) || k < 1 || k >= s.slots.length) throw new GameError('Choisis un passage du train.');
        s.derailed = k;
        s.phase = 'done';
        ctx.finish([{ playerId: s.slots[k].authorId, points: 1, reason: `A fait dérailler le train (wagon ${k + 1})` }]);
        return;
      }
      default:
        throw new GameError('Action inconnue.');
    }
  },

  view(s, ctx) {
    const outline = s.slots.map((sl, i) => ({ kind: sl.kind, authorId: sl.authorId, done: i < s.current }));
    if (s.phase === 'chain') {
      const slot = s.slots[s.current];
      const visible = ctx.canSee(slot.authorId);
      const author = ctx.player(slot.authorId);
      return {
        phase: 'chain',
        outline,
        current: s.current,
        turn: {
          index: s.current,
          authorId: slot.authorId,
          kind: slot.kind,
          visible,
          seconds: DRAW_SECONDS[author.age],
          // Seule la contribution précédente est envoyée, et seulement à son destinataire.
          prev: visible && s.current > 0 ? { kind: s.slots[s.current - 1].kind, content: s.slots[s.current - 1].content } : null,
          ideas: visible && s.current === 0 ? s.ideas : null,
        },
      };
    }
    const upto = s.phase === 'replay' ? s.replayIndex : s.slots.length - 1;
    return {
      phase: s.phase,
      outline,
      replayIndex: s.replayIndex,
      slots: s.slots.slice(0, upto + 1).map((sl) => ({ kind: sl.kind, authorId: sl.authorId, content: sl.content })),
      derailed: s.derailed,
    };
  },
};
