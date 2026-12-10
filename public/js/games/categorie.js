import { h, btn, nextBtn, avatar, beep, vibrate } from '../ui.js';
import { serverClock } from '../api.js';
import { tallyList, nameOf } from './common.js';

function bomb(ctx, v) {
  // La tablette surveille l'heure (cachée) de l'explosion et fait sonner la bombe.
  const L = ctx.local;
  L.boom ??= {};
  const el = h('div.emoji-xl.pulse-bomb', { 'aria-hidden': 'true' }, '💣');
  const tick = () => {
    if (!v.explodesAt || L.boom[v.round] || serverClock.now() < v.explodesAt) return;
    L.boom[v.round] = true;
    beep(180, 0.25);
    setTimeout(() => beep(140, 0.5), 220);
    vibrate(500);
    ctx.act({ type: 'explode' });
  };
  ctx.interval(tick, 150);
  return el;
}

function history(ctx, v) {
  return h('div.score-list', null, v.history.map((r) => h('div.score-row', null,
    h('span.rank', null, '💥'), avatar(ctx.player(r.loserId)),
    h('div', null, h('b', null, r.category), h('div.small.muted', null, `${r.foul ? 'Répétition' : 'Explosion'} sur ${nameOf(ctx, r.loserId)}`)),
    h('span.gain', null, '+1 aux autres'),
  )));
}

export function host(ctx) {
  const v = ctx.view;
  const header = h('p.muted', null, `Manche ${v.round} sur ${v.rounds}`);
  const turn = ctx.player(v.turnId);
  if (v.phase === 'ready') {
    return h('div.stage', null, header,
      h('div.quote', null, v.category),
      h('p.lead', null, `Une réponse chacun, sans répéter. ${turn.name} commence !`),
      nextBtn('Lancer la bombe 💣', () => ctx.act({ type: 'start' })),
    );
  }
  if (v.phase === 'playing') {
    return h('div.stage', null, header,
      h('div.quote', null, v.category),
      bomb(ctx, v),
      h('div.row.center', null, avatar(turn), h('div.title', null, `À toi, ${turn.name} !`)),
      nextBtn('Réponse donnée ➜', () => ctx.act({ type: 'next' }), { hint: 'Au suivant' }),
      btn('✋ Répétition ou pas de réponse', () => ctx.act({ type: 'explode', foul: true }), 'red'),
    );
  }
  if (v.phase === 'exploded') {
    const last = v.history.at(-1);
    return h('div.stage', null, header,
      h('div.emoji-xl', null, '💥'),
      h('div.title', null, `BOUM ! C’était le tour de ${nameOf(ctx, last.loserId)}.`),
      h('p.lead', null, '1 point pour tous les autres.'),
      nextBtn('Nouvelle manche ➜', () => ctx.act({ type: 'nextRound' })),
    );
  }
  return h('div.stage.top', null, h('div.title', null, '💥 Fin des explosions !'), history(ctx, v), tallyList(ctx, v.tally));
}

export function player(ctx) {
  const v = ctx.view;
  const mine = v.turnId === ctx.me.id;
  if (v.phase === 'done') return h('div.stage', null, h('div.title', null, 'Fin du jeu !'), tallyList(ctx, v.tally));
  if (v.phase === 'exploded') {
    const last = v.history.at(-1);
    return h('div.stage', null, h('div.emoji-xl', null, '💥'), h('div.title', null, last.loserId === ctx.me.id ? 'Boum… sur toi !' : 'Boum ! +1 pour toi'));
  }
  if (mine && v.phase === 'playing') vibrate(80);
  return h('div.stage', null,
    h('div.quote', null, v.category),
    h('div.title', null, mine ? (v.phase === 'playing' ? 'À toi ! Vite, une réponse !' : 'Tu commences !') : `Au tour de ${nameOf(ctx, v.turnId)}`),
  );
}
