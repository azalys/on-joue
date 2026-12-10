// Écrans communs à Mime minute et Le mot interdit :
// une carte secrète pour celui qui fait deviner, un chrono, puis l'hôte désigne qui a trouvé.
import { h, btn, nextBtn, avatar, byAge, ask } from '../ui.js';
import { countdown, playerButtons, tallyList, nameOf } from './common.js';

// Textes propres à chaque jeu de carte.
const KINDS = {
  mime: {
    emoji: '🎭', verb: 'mime', guess: 'Criez vos idées ! Qui a trouvé ?',
    label: (age) => byAge(age, { enfant: 'Mime ce mot, sans parler 🤫', ado: 'À mimer, sans un son', adulte: 'À mimer, sans un mot' }),
  },
  interdit: { emoji: '🚫', verb: 'fait deviner', guess: 'Qui a trouvé le mot ?', label: () => 'Fais deviner…' },
  fredonne: {
    emoji: '🎵', verb: 'fredonne', guess: 'Qui a reconnu la chanson ?',
    label: (age) => byAge(age, { enfant: 'Fredonne cette chanson, sans les paroles 🤫', ado: 'À fredonner, sans les paroles', adulte: 'À fredonner, sans les paroles' }),
  },
};

function cardBox(card, player, kind) {
  return h('div.secret-card', null,
    h('div.label', null, KINDS[kind].label(player.age)),
    h('div.mission', null, card.word),
    card.forbidden?.length
      ? h('div', { style: { marginTop: '10px' } },
          h('div.label', { style: { color: '#ff8a8a' } }, card.forbidden.length > 1 ? 'Mots interdits' : 'Mot interdit'),
          h('div.chips', { style: { justifyContent: 'flex-start', marginTop: '6px' } },
            card.forbidden.map((w) => h('span.badge.warn', { style: { fontSize: '1.15rem' } }, `🚫 ${w}`))),
        )
      : null,
  );
}

function lastResult(ctx, v) {
  const last = v.history.at(-1);
  if (!last) return null;
  const who = last.foul ? '🚫 mot interdit prononcé' : last.guesserId ? `trouvé par ${nameOf(ctx, last.guesserId)}` : 'personne n’a trouvé';
  return h('p.muted', null, `Tour précédent : « ${last.card.word} » (${nameOf(ctx, last.actorId)}), ${who}.`);
}

function history(ctx, v) {
  return h('div.score-list', null, v.history.map((t) => h('div.score-row', null,
    h('span.rank', null, t.foul ? '🚫' : t.guesserId ? '✅' : '❌'),
    avatar(ctx.player(t.actorId)),
    h('div', null, h('b', null, `« ${t.card.word} »`), h('div.small.muted', null,
      `${nameOf(ctx, t.actorId)} · ${t.foul ? 'mot interdit prononcé' : t.guesserId ? `trouvé par ${nameOf(ctx, t.guesserId)}` : 'personne n’a trouvé'}`)),
    h('span', { class: t.guesserId ? 'gain' : 'muted' }, t.guesserId ? '+1 / +1' : '0'),
  )));
}

function readyCard(ctx, v, player, kind) {
  return h('div.stage', null,
    cardBox(v.card, player, kind),
    h('div.actions', null,
      v.changed ? null : btn('🔄 Autre carte', () => ctx.act({ type: 'change' }), 'yellow'),
      nextBtn(`Je suis prêt·e : chrono ${v.seconds} s ⏱️`, () => ctx.act({ type: 'start' }), { cls: 'green big' }),
    ),
  );
}

export function makeScreens(kind) {
  const { verb, emoji, guess } = KINDS[kind];

  function host(ctx) {
    const v = ctx.view;
    const L = ctx.local;
    if (v.phase === 'done') {
      return h('div.stage.top', null, h('div.title', null, 'Fin du jeu !'), history(ctx, v), tallyList(ctx, v.tally));
    }
    const actor = ctx.player(v.actorId);
    const header = h('p.muted', null, `Tour ${v.index + 1} sur ${v.order.length}`);

    if (v.phase === 'ready') {
      return h('div.stage', null, header, lastResult(ctx, v),
        ctx.gate(actor.id, `card-${v.index}`, () => readyCard(ctx, v, actor, kind)));
    }

    // playing : écran public, la carte reste cachée
    if (L.peek === v.index) {
      return ctx.gate(actor.id, `peek-${v.index}`, () => h('div.stage', null,
        cardBox(v.card, actor, kind),
        nextBtn('Je cache ma carte 🙈', () => {
          L.peek = null;
          ctx.lock(`peek-${v.index}`);
          ctx.rerender();
        }),
      ));
    }
    const result = (guesserId, foul = false) => ctx.act({ type: 'result', guesserId, foul });
    return h('div.stage', null,
      header,
      h('div.row.center', null, avatar(actor), h('div.title', null, `${actor.name} ${verb} !`)),
      countdown(ctx, v.startedAt, v.seconds, { key: `t-${v.index}` }),
      h('p.lead', null, guess),
      playerButtons(ctx, [actor.id], (id) => result(id), 'green'),
      h('div.actions', null,
        btn('Personne n’a trouvé', async () => {
          if (await ask('Personne n’a trouvé ?', { yes: 'Oui, tour suivant' })) result(null);
        }, ''),
        v.hasFoul ? btn('🚫 Mot interdit prononcé', () => result(null, true), 'red') : null,
        actor.device !== 'phone' && v.card ? btn(`👀 Revoir la carte (${actor.name})`, () => ((L.peek = v.index), ctx.rerender()), 'ghost') : null,
      ),
    );
  }

  function player(ctx) {
    const v = ctx.view;
    const me = ctx.me;
    if (v.phase === 'done') return h('div.stage', null, h('div.title', null, 'Fin du jeu !'), tallyList(ctx, v.tally));
    if (v.actorId === me.id && v.card) {
      if (v.phase === 'ready') return readyCard(ctx, v, me, kind);
      return h('div.stage', null, countdown(ctx, v.startedAt, v.seconds, { key: `t-${v.index}` }), cardBox(v.card, me, kind));
    }
    const actor = ctx.player(v.actorId);
    return h('div.stage', null,
      h('div.emoji-xl', null, emoji),
      h('div.title', null, v.phase === 'playing' ? `Devine ce que ${actor.name} ${verb} !` : `C’est au tour de ${actor.name}`),
      v.phase === 'playing' ? countdown(ctx, v.startedAt, v.seconds) : h('p.lead', null, 'Prépare-toi à deviner 👀'),
    );
  }

  return { host, player };
}
