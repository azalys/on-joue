import { h, btn, nextBtn, avatar, toast } from '../ui.js';
import { tallyList, nameOf } from './common.js';

const numberInput = (value, onInput, label) =>
  h('input.input', { type: 'number', inputmode: 'numeric', min: 0, step: 1, value: value ?? '', placeholder: '?', 'aria-label': label, style: { maxWidth: '160px', textAlign: 'center' }, oninput: (e) => onInput(e.target.value) });

function resultTable(ctx, r) {
  const rows = Object.entries(r.answers).map(([id, n]) => ({ id, n, gap: Math.abs(n - r.real) })).sort((a, b) => a.gap - b.gap);
  return h('div.score-list', null, rows.map(({ id, n, gap }) => h('div.score-row', null,
    h('span.rank', null, r.winners.includes(id) ? '🏆' : ''),
    avatar(ctx.player(id)),
    h('div', null, h('b', null, nameOf(ctx, id)), h('div.small.muted', null, gap === 0 ? 'Pile le bon nombre !' : `écart de ${gap}`)),
    h('div', { style: { textAlign: 'right' } }, h('div.total', null, n), r.winners.includes(id) ? h('div.gain', null, '+2 points') : null),
  )));
}

export function host(ctx) {
  const v = ctx.view;
  const L = ctx.local;
  const header = h('p.muted', null, `Manche ${v.round} sur ${v.rounds}`);
  if (v.phase === 'answers') {
    L.vals ??= {};
    L.vals[v.round] ??= {};
    const vals = L.vals[v.round];
    const tabletPlayers = ctx.players.filter((p) => p.device !== 'phone');
    const phonePlayers = ctx.players.filter((p) => p.device === 'phone');
    const allIn = ctx.players.every((p) => v.answered.includes(p.id));
    L.real ??= {};
    return h('div.stage', null, header,
      h('div.quote', null, v.question),
      h('p.lead', null, 'Chacun annonce son estimation.'),
      h('div.col', { style: { width: '100%', maxWidth: '560px' } },
        tabletPlayers.map((p) => h('div.player-line', null, avatar(p), h('div.grow.name', null, p.name),
          numberInput(vals[p.id] ?? v.answers[p.id], (x) => (vals[p.id] = x), `Estimation de ${p.name}`))),
        phonePlayers.map((p) => h('div.player-line', null, avatar(p), h('div.grow.name', null, p.name),
          h('span.badge', { class: v.answered.includes(p.id) ? 'ok' : '' }, v.answered.includes(p.id) ? '📱 a répondu en secret' : '📱 réfléchit…'))),
      ),
      allIn
        ? h('div.card.col', { style: { alignItems: 'center', textAlign: 'center' } },
            h('b', null, 'Maintenant, on compte pour de vrai ! Le vrai nombre :'),
            numberInput(L.real[v.round], (x) => (L.real[v.round] = x), 'Le vrai nombre'),
            nextBtn('Voir qui est le plus proche ➜', () => ctx.act({ type: 'reveal', real: Number(L.real[v.round]) }), { cls: 'primary' }),
          )
        : h('div.actions', null,
            v.answered.length ? null : btn('🔄 Autre question', () => ctx.act({ type: 'newQuestion' }), 'ghost'),
            tabletPlayers.length ? nextBtn('Valider les estimations ✅', () => {
              const values = {};
              for (const p of tabletPlayers) {
                const raw = vals[p.id] ?? v.answers[p.id];
                if (raw === undefined || raw === '') return toast(`Il manque l’estimation de ${p.name}.`, 'error');
                values[p.id] = Number(raw);
              }
              return ctx.act({ type: 'answers', values });
            }) : null,
          ),
    );
  }
  const last = v.history.at(-1);
  if (v.phase === 'result') {
    return h('div.stage.top', null, header,
      h('div.quote', null, last.question),
      h('div.title', null, `Réponse : ${last.real}`),
      resultTable(ctx, last),
      nextBtn('Nouvelle manche ➜', () => ctx.act({ type: 'nextRound' })),
    );
  }
  return h('div.stage.top', null,
    h('div.title', null, `🔢 Dernière réponse : ${last.real}`),
    resultTable(ctx, last),
    h('h2', null, 'Total du jeu'),
    tallyList(ctx, v.tally),
  );
}

export function player(ctx) {
  const v = ctx.view;
  const L = ctx.local;
  const me = ctx.me;
  if (v.phase === 'answers') {
    if (v.answered.includes(me.id)) {
      return h('div.stage', null, h('div.quote', null, v.question), h('div.title', null, `C’est noté : ${v.answers[me.id]}`), h('p.lead', null, 'On attend les autres, puis on compte !'));
    }
    L.mine ??= {};
    return h('div.stage', null,
      h('div.quote', null, v.question),
      h('p.lead', null, 'Ton estimation, en secret :'),
      numberInput(L.mine[v.round], (x) => (L.mine[v.round] = x), 'Mon estimation'),
      nextBtn('Envoyer ➜', () => {
        if (L.mine[v.round] === undefined || L.mine[v.round] === '') return toast('Écris un nombre.', 'error');
        return ctx.act({ type: 'answers', values: { [me.id]: Number(L.mine[v.round]) } });
      }),
    );
  }
  const last = v.history.at(-1);
  return h('div.stage.top', null,
    h('div.title', null, `Réponse : ${last.real}`),
    h('p.lead', null, last.winners.includes(me.id) ? '🏆 Tu es le plus proche : +2 points !' : `Ton estimation : ${last.answers[me.id]}`),
    v.phase === 'done' ? tallyList(ctx, v.tally) : null,
  );
}
