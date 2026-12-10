import { h, btn, nextBtn, avatar, byAge, ask, pts } from '../ui.js';

const HEADINGS = {
  enfant: 'Ta mission secrète 🤫',
  ado: 'Ta mission secrète',
  adulte: 'Votre mission, si vous l’acceptez…',
};

function missionCard(ctx, player, secret, { onDone } = {}) {
  const changesLeft = secret.changesLeft;
  return h('div.stage', null,
    h('div.secret-card', null,
      h('div.label', null, byAge(player.age, HEADINGS)),
      h('div.mission', null, secret.text),
      h('p', { style: { color: '#d8cfe6' } }, byAge(player.age, {
        enfant: 'Réussis-la pendant le repas sans que personne ne devine !',
        ado: 'À réussir pendant le repas, l’air de rien.',
        adulte: 'À accomplir discrètement pendant le repas.',
      })),
    ),
    h('div.actions', null,
      btn(changesLeft > 0 ? `🔄 Changer (${changesLeft})` : 'Plus de changement', () => ctx.act({ type: 'change', playerId: player.id }), 'yellow', { disabled: changesLeft <= 0 }),
      nextBtn('J’accepte ✅', async () => {
        if (await ctx.act({ type: 'accept', playerId: player.id })) onDone?.();
      }, { cls: 'green big' }),
    ),
  );
}

function progress(ctx, v) {
  return h('div.progress-dots', null,
    v.order.map((id) => {
      const a = avatar(ctx.player(id), 'sm');
      if (v.accepted[id]) a.classList.add('done');
      return a;
    }),
  );
}

function reviewScreen(ctx, player, secret, onClose) {
  return h('div.stage', null,
    h('div.secret-card', null, h('div.label', null, `Mission de ${player.name}`), h('div.mission', null, secret.text)),
    nextBtn('J’ai retenu, je cache 🙈', onClose),
  );
}

function resultsList(ctx, v) {
  return h('div.score-list', null,
    v.revealed.map(({ id, text }) => {
      const p = ctx.player(id);
      const ok = v.results[id];
      return h('div.score-row', null,
        h('span.rank', null, ok ? '✅' : '❌'),
        avatar(p),
        h('div', null, h('b', null, p.name), h('div.small.muted', null, text)),
        h('span', { class: ok ? 'gain' : 'muted' }, ok ? '+2' : '0'),
      );
    }),
  );
}

export function host(ctx) {
  const v = ctx.view;
  const L = ctx.local;

  if (v.phase === 'deal') {
    const pending = v.order.filter((id) => !v.accepted[id]);
    const tabletNext = pending.find((id) => ctx.player(id).device !== 'phone');
    const phonePending = pending.filter((id) => ctx.player(id).device === 'phone');
    if (tabletNext) {
      const p = ctx.player(tabletNext);
      return h('div.stage', null,
        progress(ctx, v),
        ctx.gate(tabletNext, `deal-${tabletNext}`, () => missionCard(ctx, p, v.secrets[tabletNext], { onDone: () => ctx.lock(`deal-${tabletNext}`) })),
      );
    }
    const first = ctx.player(phonePending[0]);
    return h('div.stage', null, progress(ctx, v), ctx.gate(first.id, 'phone', () => null));
  }

  if (v.phase === 'meal') {
    if (L.review) {
      const p = ctx.player(L.review);
      const close = () => {
        ctx.lock(`review-${p.id}`);
        L.review = null;
        ctx.rerender();
      };
      return ctx.gate(p.id, `review-${p.id}`, () => reviewScreen(ctx, p, v.secrets[p.id], close));
    }
    const youngest = ctx.youngest;
    return h('div.stage', null,
      h('div.emoji-xl', null, '🍽️'),
      h('div.title', null, 'Bon appétit ! Les missions sont lancées.'),
      h('p.lead', null, byAge(youngest, {
        enfant: 'Réussis ta mission sans te faire repérer. On révèle tout à la fin du repas !',
        ado: 'Réussissez vos missions l’air de rien. Révélation à la fin du repas.',
        adulte: 'Accomplissez vos missions discrètement. Révélation en fin de repas.',
      })),
      h('div.row.center', null,
        ctx.players.filter((p) => p.device !== 'phone').map((p) =>
          btn([avatar(p, 'sm'), `Revoir ma mission`], () => {
            L.review = p.id;
            ctx.rerender();
          }, 'small', { 'aria-label': `${p.name} revoit sa mission` }),
        ),
      ),
      nextBtn('Révéler les missions 🎭', async () => {
        if (await ask('Le repas est terminé ?', { yes: 'Oui, on révèle !', detail: 'Les missions vont être dévoilées une par une.' }))
          await ctx.act({ type: 'startReveal' });
      }, { hint: 'Fin du repas' }),
    );
  }

  if (v.phase === 'reveal') {
    const p = ctx.player(v.reveal.playerId);
    return h('div.stage', null,
      h('p.muted', null, `Mission ${v.reveal.index + 1} sur ${v.order.length}`),
      avatar(p, 'xl'),
      h('div.title', null, `La mission de ${p.name}…`),
      v.reveal.shown
        ? [
            h('div.secret-card', null, h('div.mission', null, v.reveal.text)),
            h('p.lead', null, `${p.name}, as-tu réussi ? L’hôte valide.`),
            h('div.actions', null,
              btn('❌ Ratée', () => ctx.act({ type: 'judge', success: false }), 'red big'),
              btn('✅ Réussie ! +2', () => ctx.act({ type: 'judge', success: true }), 'green big'),
            ),
          ]
        : nextBtn('Révéler la mission 🎭', () => ctx.act({ type: 'show' })),
      v.revealed.length ? h('details.wide', null, h('summary.muted', null, 'Missions déjà révélées'), resultsList(ctx, v)) : null,
    );
  }

  // done
  const ok = v.order.filter((id) => v.results[id]).length;
  return h('div.stage.top', null,
    h('div.emoji-xl', null, '🕵️'),
    h('div.title', null, ok ? `${ok} mission${ok > 1 ? 's' : ''} réussie${ok > 1 ? 's' : ''} !` : 'Aucune mission réussie… la prochaine fois !'),
    resultsList(ctx, v),
  );
}

export function player(ctx) {
  const v = ctx.view;
  const me = ctx.me;
  const L = ctx.local;
  const secret = v.secrets?.[me.id];

  if (v.phase === 'deal' && secret && !v.accepted[me.id]) return missionCard(ctx, me, secret);

  if (v.phase === 'deal' || v.phase === 'meal') {
    return h('div.stage', null,
      h('div.emoji-xl', null, v.phase === 'meal' ? '🍽️' : '✅'),
      h('div.title', null, v.phase === 'meal' ? 'À toi de jouer pendant le repas !' : 'Mission acceptée !'),
      h('p.lead', null, v.phase === 'meal' ? 'Réussis ta mission sans te faire repérer.' : 'On attend que tout le monde ait la sienne…'),
      L.peek && secret
        ? h('div.secret-card', null, h('div.label', null, byAge(me.age, HEADINGS)), h('div.mission', null, secret.text))
        : null,
      btn(L.peek ? 'Cacher ma mission 🙈' : 'Revoir ma mission 👀', () => {
        L.peek = !L.peek;
        ctx.rerender();
      }, 'yellow'),
    );
  }

  if (v.phase === 'reveal') {
    const judged = me.id in v.results;
    return h('div.stage', null,
      h('div.emoji-xl', null, '🎭'),
      h('div.title', null, 'Révélation sur la tablette !'),
      v.myMission ? h('div.secret-card', null, h('div.label', null, 'Ta mission'), h('div.mission', null, v.myMission)) : null,
      judged ? h('div.big-text', null, v.results[me.id] ? '✅ Réussie : +2 points' : '❌ Ratée cette fois') : h('p.lead', null, 'Regarde la tablette 👀'),
    );
  }

  const ok = v.results[me.id];
  return h('div.stage', null,
    h('div.emoji-xl', null, ok ? '🎉' : '🙃'),
    h('div.title', null, ok ? `Mission réussie : ${pts(2)} !` : 'Mission ratée… la prochaine fois !'),
  );
}
