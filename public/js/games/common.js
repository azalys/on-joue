// Éléments d'écran partagés par plusieurs mini-jeux.
import { h, btn, avatar, beep, vibrate } from '../ui.js';
import { serverClock } from '../api.js';

/** Grand compte à rebours, calé sur l'heure du serveur (identique sur tous les écrans). */
export function countdown(ctx, startedAt, seconds, { key = null, onEnd = null } = {}) {
  const el = h('div.countdown');
  const end = startedAt + seconds * 1000;
  ctx.local.rang ??= {};
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - serverClock.now()) / 1000));
    el.textContent = left;
    el.classList.toggle('done', left === 0);
    if (left === 0 && key && !ctx.local.rang[key]) {
      ctx.local.rang[key] = true;
      beep(520, 0.6);
      vibrate(300);
      onEnd?.();
    }
  };
  tick();
  ctx.interval(tick, 200);
  return el;
}

export function timeIsUp(startedAt, seconds) {
  return startedAt != null && serverClock.now() >= startedAt + seconds * 1000;
}

/** Un bouton par joueur (sauf ceux exclus) : « qui a trouvé ? ». */
export function playerButtons(ctx, exclude, onPick, cls = '') {
  return h('div.object-grid', null,
    ctx.players.filter((p) => !exclude.includes(p.id)).map((p) => btn([avatar(p, 'sm'), p.name], () => onPick(p.id), cls)),
  );
}

/** Bilan des points d'un jeu, du meilleur au moins bon. */
export function tallyList(ctx, tally, unit = 'pt') {
  const rows = ctx.players.map((p) => ({ p, n: tally[p.id] ?? 0 })).sort((a, b) => b.n - a.n);
  return h('div.score-list', null,
    rows.map(({ p, n }) => h('div.score-row', null,
      h('span.rank', null, n > 0 && n === rows[0].n ? '🏆' : ''),
      avatar(p),
      h('b', null, p.name),
      h('span', { class: n ? 'gain' : 'muted' }, n ? `+${n} ${unit}` : '0'),
    )),
  );
}

export function nameOf(ctx, id) {
  return ctx.player(id)?.name ?? '?';
}
