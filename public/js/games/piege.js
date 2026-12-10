import { h, btn, nextBtn, avatar } from '../ui.js';
import { countdown, timeIsUp, tallyList, nameOf } from './common.js';

function forbidden(word) {
  return h('div.secret-card', { style: { textAlign: 'center' } },
    h('div.label', null, 'Mot interdit'),
    h('div.mission', { style: { color: '#ff8a8a', textTransform: 'uppercase' } }, `« ${word} »`),
  );
}

export function host(ctx) {
  const v = ctx.view;
  if (v.phase === 'done') {
    return h('div.stage.top', null,
      h('div.title', null, '🗣️ Fin des questions pièges !'),
      h('div.score-list', null, v.history.map((t) => h('div.score-row', null,
        h('span.rank', null, t.held ? '✅' : '💥'), avatar(ctx.player(t.actorId)),
        h('div', null, h('b', null, nameOf(ctx, t.actorId)), h('div.small.muted', null, `Mot interdit : « ${t.word} »`)),
        h('span', { class: t.held ? 'gain' : 'muted' }, t.held ? '+2' : '0'),
      ))),
      tallyList(ctx, v.tally),
    );
  }
  const actor = ctx.player(v.actorId);
  const header = h('p.muted', null, `Joueur ${v.index + 1} sur ${v.order.length}`);
  const ideas = h('div.card', null, h('b', null, '💡 Idées de pièges'), h('ul', { style: { margin: '8px 0 0', paddingLeft: '20px' } }, v.questions.map((q) => h('li', null, q))));
  if (v.phase === 'ready') {
    return h('div.stage', null, header,
      h('div.row.center', null, avatar(actor, 'xl')),
      h('div.title', null, `${actor.name} répond aux questions`),
      forbidden(v.word),
      h('p.lead', null, 'Les autres posent des questions très vite pour le faire dire. Pas le droit de rester muet !'),
      ideas,
      nextBtn('C’est parti : 20 secondes ⏱️', () => ctx.act({ type: 'start' })),
    );
  }
  const over = timeIsUp(v.startedAt, v.seconds);
  return h('div.stage', null, header,
    h('div.row.center', null, avatar(actor), h('div.title', null, `Piégez ${actor.name} !`)),
    forbidden(v.word),
    countdown(ctx, v.startedAt, v.seconds, { key: `p-${v.index}`, onEnd: () => ctx.rerender() }),
    h('div.actions', null,
      btn('💥 Le mot est sorti !', () => ctx.act({ type: 'result', held: false }), 'red big'),
      btn('✅ Tenu jusqu’au bout ! +2', () => ctx.act({ type: 'result', held: true }), `green big${over ? ' pulse' : ''}`, { disabled: !over }),
    ),
    ideas,
  );
}

export function player(ctx) {
  const v = ctx.view;
  if (v.phase === 'done') return h('div.stage', null, h('div.title', null, 'Fin du jeu !'), tallyList(ctx, v.tally));
  const mine = v.actorId === ctx.me.id;
  return h('div.stage', null,
    forbidden(v.word),
    h('div.title', null, mine ? 'C’est toi ! Réponds vite… sans dire le mot interdit.' : `Piège ${nameOf(ctx, v.actorId)} !`),
    v.phase === 'playing' ? countdown(ctx, v.startedAt, v.seconds) : null,
    !mine ? h('ul', { style: { textAlign: 'left' } }, v.questions.map((q) => h('li', null, q))) : null,
  );
}
