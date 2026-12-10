import { h, btn, nextBtn, avatar, byAge, fmtSeconds, toast, vibrate, names } from '../ui.js';

const VISIBLE_MS = 3000; // le compteur s'affiche 3 secondes puis disparaît

/** Chrono d'un joueur : prêt → en cours (compteur visible puis caché) → envoyé. */
function chrono(ctx, player, onDone) {
  const L = ctx.local;
  const run = L.running?.playerId === player.id ? L.running : null;

  if (!run) {
    return h('div.stage', null,
      avatar(player, 'xl'),
      h('div.title', null, `À toi, ${player.name} !`),
      h('p.lead', null, byAge(player.age, {
        enfant: 'Appuie sur « Partez ! », puis sur STOP quand tu penses que 30 secondes sont passées. Compte dans ta tête : 1 crocodile, 2 crocodiles…',
        ado: 'Lance le chrono. Il disparaît après 3 secondes : arrête-le pile à 30 secondes.',
        adulte: 'Lancez le chrono, il disparaît après 3 secondes. Arrêtez-le à 30 secondes pile.',
      })),
      nextBtn('Partez ! ⏱️', () => {
        L.running = { playerId: player.id, start: performance.now() };
        vibrate(80);
        ctx.rerender();
      }, { cls: 'green big' }),
    );
  }

  const counter = h('div.countdown');
  const hint = h('p.lead');
  const tick = () => {
    const ms = performance.now() - run.start;
    if (ms < VISIBLE_MS) {
      counter.textContent = (ms / 1000).toFixed(1).replace('.', ',');
      hint.textContent = 'Le compteur va disparaître…';
    } else {
      counter.textContent = '🙈';
      hint.textContent = byAge(player.age, { enfant: 'Compte dans ta tête !', ado: 'Le chrono est caché. Concentre-toi !', adulte: 'Le chrono est caché. À vous de sentir les 30 secondes.' });
    }
  };
  tick();
  ctx.interval(tick, 100);
  const stop = btn('STOP', async () => {
    const ms = Math.round(performance.now() - run.start);
    L.running = null;
    vibrate(120);
    if (await ctx.act({ type: 'record', playerId: player.id, ms })) {
      toast(`C’est noté, ${player.name} ! Résultat à la fin.`);
      onDone?.();
    } else ctx.rerender();
  }, 'red stop-btn pulse');
  return h('div.stage', null, h('div.big-text', null, player.name), counter, hint, stop);
}

function results(ctx, v) {
  const max = Math.max(...v.ranking.map((r) => r.gapMs), 1);
  return h('div.score-list', null,
    v.ranking.map((r, i) => {
      const p = ctx.player(r.id);
      const win = v.winners.includes(r.id);
      const sign = r.signedMs === 0 ? '' : r.signedMs > 0 ? '+' : '−';
      return h('div.score-row', null,
        h('span.rank', null, win ? '🏆' : i + 1),
        avatar(p),
        h('div', null,
          h('b', null, p.name), ' ', h('span.muted', null, fmtSeconds(r.ms)),
          h('div.bar', null, h('i', { style: { width: `${100 - (r.gapMs / max) * 85}%` } })),
        ),
        h('div', { style: { textAlign: 'right' } },
          h('div.total', null, r.gapMs === 0 ? 'Pile !' : `${sign}${fmtSeconds(Math.abs(r.signedMs))}`),
          win ? h('div.gain', null, '+2 points') : null,
        ),
      );
    }),
  );
}

export function host(ctx) {
  const v = ctx.view;
  if (v.phase === 'turns') {
    const pending = v.order.filter((id) => !v.done.includes(id));
    const next = pending.find((id) => ctx.player(id).device !== 'phone');
    const dots = h('div.progress-dots', null, v.order.map((id) => {
      const a = avatar(ctx.player(id), 'sm');
      if (v.done.includes(id)) a.classList.add('done');
      return a;
    }));
    if (next) return h('div.stage', null, dots, chrono(ctx, ctx.player(next)));
    const first = ctx.player(pending[0]);
    return h('div.stage', null, dots, ctx.gate(first.id, 'phone', () => null));
  }
  return h('div.stage.top', null,
    h('div.title', null, v.winners.length > 1
      ? `Égalité ! ${names(v.winners.map((id) => ctx.player(id).name))} gagnent 2 points`
      : `🏆 Au plus près des 30 s : ${ctx.player(v.winners[0]).name} !`),
    results(ctx, v),
  );
}

export function player(ctx) {
  const v = ctx.view;
  const me = ctx.me;
  if (v.phase === 'turns') {
    if (!v.done.includes(me.id)) return chrono(ctx, me);
    return h('div.stage', null, h('div.emoji-xl', null, '🤫'), h('div.title', null, 'C’est noté !'), h('p.lead', null, 'Les écarts s’afficheront après le dernier joueur.'));
  }
  const mine = v.ranking.find((r) => r.id === me.id);
  return h('div.stage.top', null,
    h('div.title', null, v.winners.includes(me.id) ? '🏆 Gagné : +2 points !' : `Ton temps : ${fmtSeconds(mine.ms)}`),
    results(ctx, v),
  );
}
