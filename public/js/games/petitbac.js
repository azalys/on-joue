import { h, btn, nextBtn, avatar, beep, vibrate } from '../ui.js';
import { tallyList, nameOf } from './common.js';

const STATUS = {
  ok: ['✅', 'gain', '+1'],
  dup: ['🔁', 'muted', 'doublon'],
  letter: ['❌', 'muted', 'mauvaise lettre'],
  empty: ['—', 'muted', 'vide'],
  refused: ['🚫', 'muted', 'refusée'],
};

/** Grille à remplir avec son propre chrono (démarre à l'affichage, envoi automatique à la fin). */
function writeScreen(ctx, player, v, onDone) {
  const L = ctx.local;
  const key = `${v.round}-${player.id}`;
  L.start ??= {};
  L.vals ??= {};
  L.sent ??= {};
  L.start[key] ??= performance.now();
  L.vals[key] ??= ['', '', ''];
  const vals = L.vals[key];
  const send = async () => {
    if (L.sent[key]) return;
    L.sent[key] = true;
    if (await ctx.act({ type: 'submit', playerId: player.id, answers: vals })) onDone?.();
    else L.sent[key] = false;
  };
  const chip = h('span.badge.timer-chip');
  const tick = () => {
    const left = Math.max(0, Math.ceil(v.seconds - (performance.now() - L.start[key]) / 1000));
    chip.textContent = `⏳ ${left} s`;
    chip.classList.toggle('late', left <= 5);
    if (left === 0 && !L.sent[key]) {
      beep(520, 0.5);
      vibrate(300);
      send();
    }
  };
  tick();
  ctx.interval(tick, 250);
  return h('div.stage', null,
    h('div.row.center', null, h('div.countdown', { style: { fontSize: 'clamp(4rem, 14vw, 7rem)' } }, v.letter), chip),
    h('p.lead', null, `Un mot qui commence par « ${v.letter} » pour chaque catégorie :`),
    h('div.col', { style: { width: '100%', maxWidth: '560px' } },
      v.categories.map((c, i) => h('label.col', { style: { gap: '4px', textAlign: 'left' } },
        h('b', null, c),
        h('input.input', { value: vals[i], maxlength: 40, autocomplete: 'off', autocapitalize: 'sentences', oninput: (e) => (vals[i] = e.target.value), 'aria-label': c }),
      )),
    ),
    nextBtn('J’ai fini ✅', send, { cls: 'green big' }),
  );
}

function checkTable(ctx, v, editable) {
  return h('div.col', { style: { width: '100%', maxWidth: '860px' } },
    v.categories.map((c, i) => h('div.card', null,
      h('h2', null, `${c} · ${v.letter}`),
      v.order.map((id) => {
        const [icon, cls, label] = STATUS[v.statuses[id][i]];
        const answer = v.answers[id][i] || '—';
        const line = [avatar(ctx.player(id), 'sm'), h('b', null, nameOf(ctx, id)), h('span.grow', null, answer), h('span', { class: cls }, `${icon} ${label}`)];
        return editable && v.answers[id][i]
          ? btn(line, () => ctx.act({ type: 'toggle', playerId: id, index: i }), 'block', { style: { justifyContent: 'flex-start', minHeight: '52px', fontSize: '1rem', marginTop: '6px' }, title: 'Toucher pour refuser ou accepter' })
          : h('div.player-line', null, line);
      }),
    )),
  );
}

export function host(ctx) {
  const v = ctx.view;
  const header = h('p.muted', null, `Manche ${v.round} sur ${v.rounds}`);
  if (v.phase === 'write') {
    const pending = v.order.filter((id) => !v.submitted.includes(id));
    const dots = h('div.progress-dots', null, v.order.map((id) => {
      const a = avatar(ctx.player(id), 'sm');
      if (v.submitted.includes(id)) a.classList.add('done');
      return a;
    }));
    const next = pending.find((id) => ctx.player(id).device !== 'phone');
    if (next) {
      const p = ctx.player(next);
      return h('div.stage', null, header, dots,
        ctx.gate(next, `bac-${v.round}-${next}`, () => writeScreen(ctx, p, v, () => ctx.lock(`bac-${v.round}-${next}`))));
    }
    return h('div.stage', null, header, dots, ctx.gate(pending[0], 'phone', () => null));
  }
  if (v.phase === 'check') {
    return h('div.stage.top', null, header,
      h('div.title', null, `Lettre ${v.letter} : on vérifie !`),
      h('p.lead', null, 'Doublons et mots hors lettre sont écartés. Touchez une réponse douteuse pour la refuser (ou l’accepter à nouveau).'),
      checkTable(ctx, v, true),
      nextBtn('Valider les points ➜', () => ctx.act({ type: 'validate' })),
    );
  }
  const last = v.history.at(-1);
  if (v.phase === 'roundEnd') {
    return h('div.stage.top', null, header,
      h('div.title', null, `Fin de la manche « ${last.letter} »`),
      tallyList(ctx, last.points),
      nextBtn('Nouvelle manche ➜', () => ctx.act({ type: 'nextRound' })),
    );
  }
  return h('div.stage.top', null, h('div.title', null, '🔤 Fin du petit bac !'), tallyList(ctx, v.tally));
}

export function player(ctx) {
  const v = ctx.view;
  const me = ctx.me;
  if (v.phase === 'write') {
    if (!v.submitted.includes(me.id)) return writeScreen(ctx, me, v);
    return h('div.stage', null, h('div.emoji-xl', null, '📨'), h('div.title', null, 'Réponses envoyées !'), h('p.lead', null, 'On attend les autres…'));
  }
  if (v.phase === 'check') return h('div.stage.top', null, h('div.title', null, 'Vérification sur la tablette 👀'), checkTable(ctx, v, false));
  return h('div.stage', null, h('div.title', null, v.phase === 'done' ? 'Fin du jeu !' : 'Manche terminée'), tallyList(ctx, v.phase === 'done' ? v.tally : v.history.at(-1).points));
}
