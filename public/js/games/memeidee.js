import { h, btn, nextBtn, avatar, beep } from '../ui.js';
import { tallyList, nameOf } from './common.js';

export function host(ctx) {
  const v = ctx.view;
  const L = ctx.local;
  if (v.phase === 'done') {
    return h('div.stage.top', null,
      h('div.title', null, '🧠 Fin de Même idée ?'),
      h('div.score-list', null, v.history.map((r) => h('div.score-row', null,
        h('span.rank', null, r.same ? '✅' : '❌'),
        h('span.row', null, r.pair.map((id) => avatar(ctx.player(id), 'sm'))),
        h('div', null, h('b', null, r.prompt), h('div.small.muted', null, r.pair.map((id) => nameOf(ctx, id)).join(' et '))),
        h('span', { class: r.same ? 'gain' : 'muted' }, r.same ? '+1 chacun' : '0'),
      ))),
      tallyList(ctx, v.tally),
    );
  }
  const [a, b] = v.pair.map((id) => ctx.player(id));
  L.step ??= {};
  const step = L.step[v.round] ?? 'think';
  const set = (s) => {
    L.step[v.round] = s;
    ctx.rerender();
  };
  const head = [
    h('p.muted', null, `Manche ${v.round} sur ${v.rounds}`),
    h('div.row.center', null, avatar(a), h('b', null, a.name), h('span', { style: { fontSize: '2rem' } }, '🤝'), avatar(b), h('b', null, b.name)),
    h('div.quote', null, v.prompt),
  ];
  if (step === 'think') {
    return h('div.stage', null, ...head,
      h('p.lead', null, 'Réfléchissez chacun dans votre tête, sans vous regarder ni rien dire.'),
      h('div.actions', null,
        btn('🔄 Autre phrase', () => ctx.act({ type: 'newPrompt' }), 'ghost'),
        nextBtn('Prêts ? 1, 2, 3… ➜', () => {
          L.count = 3;
          set('count');
        }),
      ),
    );
  }
  if (step === 'count') {
    const el = h('div.countdown', null, L.count);
    if (L.ticking) return h('div.stage', null, ...head, el); // une seule minuterie, même si l'écran se rafraîchit
    L.ticking = true;
    setTimeout(() => {
      L.ticking = false;
      L.count -= 1;
      if (L.count > 0) {
        beep(700, 0.12);
        ctx.rerender();
      } else {
        beep(990, 0.35);
        set('judge');
      }
    }, 800);
    return h('div.stage', null, ...head, el);
  }
  return h('div.stage', null, ...head,
    h('div.title', null, '🗣️ Répondez !'),
    h('p.lead', null, 'Les réponses se rejoignent ?'),
    h('div.actions', null,
      btn('❌ Pas pareil', () => ctx.act({ type: 'judge', same: false }), 'red big'),
      btn('✅ Même idée ! +1 chacun', () => ctx.act({ type: 'judge', same: true }), 'green big'),
    ),
  );
}

export function player(ctx) {
  const v = ctx.view;
  if (v.phase === 'done') return h('div.stage', null, h('div.title', null, 'Fin du jeu !'), tallyList(ctx, v.tally));
  const inPair = v.pair.includes(ctx.me.id);
  const partner = v.pair.find((id) => id !== ctx.me.id);
  return h('div.stage', null,
    h('div.emoji-xl', null, '🧠'),
    h('div.quote', null, v.prompt),
    h('div.title', null, inPair ? `À toi avec ${nameOf(ctx, partner)} ! Réfléchis sans rien dire 🤫` : 'Écoute bien leurs réponses…'),
  );
}
