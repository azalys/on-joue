import { h, btn, nextBtn, avatar, AGE, beep, toast, plural } from '../ui.js';
import { serverClock } from '../api.js';

function stepper(value, min, max, step, onChange, unit = '') {
  return h('span.stepper', null,
    btn('−', () => onChange(Math.max(min, value - step)), 'small icon', { disabled: value <= min, 'aria-label': 'Moins' }),
    h('b', null, `${value}${unit}`),
    btn('+', () => onChange(Math.min(max, value + step)), 'small icon', { disabled: value >= max, 'aria-label': 'Plus' }),
  );
}

function setupScreen(ctx, v) {
  const L = ctx.local;
  L.objects ??= [];
  L.rounds ??= v.rounds;
  L.seconds ??= v.observeSeconds;
  L.custom ??= '';
  const toggle = (o) => {
    if (L.objects.includes(o)) L.objects = L.objects.filter((x) => x !== o);
    else if (L.objects.length >= 10) return toast('10 objets maximum.', 'error');
    else L.objects = [...L.objects, o];
    ctx.rerender();
  };
  const addCustom = () => {
    const name = L.custom.trim();
    if (!name) return;
    if (L.objects.some((o) => o.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))) return toast('Déjà sur le plateau.', 'error');
    L.custom = '';
    toggle(name);
  };
  const n = L.objects.length;
  const all = [...new Set([...v.ideas, ...L.objects])];
  return h('div.stage.top', null,
    h('div.title', null, '🧺 Prépare le plateau'),
    h('p.lead', null, `Conseil pour ${AGE[v.youngest].label.toLowerCase()} : ${v.suggested.count} objets et ${v.suggested.seconds} secondes d’observation. Pose-les sur un plateau, puis coche-les ici.`),
    h('div.big-text', { class: n >= 5 && n <= 10 ? '' : 'muted' }, `${n} / ${v.suggested.count} objets ${n < 5 ? '(5 minimum)' : n > 10 ? '(10 maximum)' : '✅'}`),
    h('div.chips', null, all.map((o) => h('button.chip', { type: 'button', class: L.objects.includes(o) ? 'on' : '', onclick: () => toggle(o) }, o))),
    h('div.row.center', null,
      h('input.input', { style: { maxWidth: '320px' }, value: L.custom, placeholder: 'Autre objet…', maxlength: 30, oninput: (e) => (L.custom = e.target.value), onkeydown: (e) => e.key === 'Enter' && addCustom() }),
      btn('Ajouter', addCustom, 'small'),
    ),
    h('div.card.row.center', null,
      h('span', null, 'Manches'), stepper(L.rounds, 1, 6, 1, (x) => ((L.rounds = x), ctx.rerender())),
      h('span', null, 'Observation'), stepper(L.seconds, 10, 120, 5, (x) => ((L.seconds = x), ctx.rerender()), ' s'),
    ),
    nextBtn('Le plateau est prêt ➜', () => ctx.act({ type: 'configure', objects: L.objects, rounds: L.rounds, observeSeconds: L.seconds }), { disabled: n < 5 || n > 10 }),
  );
}

function removerName(ctx, v) {
  return v.removerId ? ctx.player(v.removerId).name : 'Quelqu’un qui ne joue pas';
}

export function host(ctx) {
  const v = ctx.view;
  const L = ctx.local;
  const header = v.round ? h('p.muted', null, `Manche ${v.round} sur ${v.rounds}`) : null;

  if (v.phase === 'setup') return setupScreen(ctx, v);

  if (v.phase === 'ready') {
    return h('div.stage', null,
      header,
      h('div.title', null, 'Qui retire l’objet cette manche ?'),
      h('p.lead', null, 'Cette personne ne marque pas de point pendant la manche.'),
      h('div.chips', null,
        ctx.players.map((p) => h('button.chip', { type: 'button', class: v.removerId === p.id ? 'on' : '', onclick: () => ctx.act({ type: 'setRemover', removerId: p.id }) }, p.name)),
        h('button.chip', { type: 'button', class: v.removerId === null ? 'on' : '', onclick: () => ctx.act({ type: 'setRemover', removerId: null }) }, 'Quelqu’un qui ne joue pas'),
      ),
      h('p.lead', null, `Tout le monde autour du plateau ! Vous aurez ${v.observeSeconds} secondes pour tout mémoriser.`),
      nextBtn(`Lancer l’observation (${v.observeSeconds} s) 👀`, () => ctx.act({ type: 'startObserve' })),
    );
  }

  if (v.phase === 'observe') {
    const end = v.observeStartedAt + v.observeSeconds * 1000;
    const num = h('div.countdown');
    const go = nextBtn('Fermez les yeux ! 🙈', () => ctx.act({ type: 'closeEyes' }), { cls: 'big' });
    const tick = () => {
      const left = Math.max(0, Math.ceil((end - serverClock.now()) / 1000));
      num.textContent = left;
      num.classList.toggle('done', left === 0);
      if (left === 0) {
        go.className = 'btn primary big pulse';
        if (!L.beeped?.[v.round]) {
          (L.beeped ??= {})[v.round] = true;
          beep(660, 0.5);
        }
      }
    };
    tick();
    ctx.interval(tick, 200);
    return h('div.stage', null, header, h('div.title', null, '👀 Observez bien le plateau !'), num, go);
  }

  if (v.phase === 'hide') {
    return h('div.stage', null,
      header,
      h('div.title', null, '🙈 Tout le monde ferme les yeux !'),
      h('p.lead', null, `${removerName(ctx, v)} retire un objet en silence, le cache, puis le touche ci-dessous.`),
      h('div.object-grid', null,
        v.objects.map((o, i) => btn(o, () => ctx.act({ type: 'removed', index: i }), '')),
      ),
    );
  }

  if (v.phase === 'guess') {
    const phonePlayers = ctx.players.filter((p) => p.device === 'phone' && p.id !== v.removerId);
    return h('div.stage', null,
      header,
      h('div.title', null, '👀 Ouvrez les yeux ! Quel objet a disparu ?'),
      h('p.lead', null, 'Chacun donne sa réponse à voix haute, ou en secret sur son téléphone.'),
      phonePlayers.length
        ? h('div.row.center', null, phonePlayers.map((p) => h('span.badge', { class: v.answered.includes(p.id) ? 'ok' : '' }, `📱 ${p.name} ${v.answered.includes(p.id) ? 'a répondu' : '…'}`)))
        : null,
      nextBtn('Révéler la réponse 🎉', () => ctx.act({ type: 'revealAnswer' })),
    );
  }

  if (v.phase === 'answer') {
    const scorers = ctx.players.filter((p) => p.id !== v.removerId);
    return h('div.stage', null,
      header,
      h('div.big-text', null, 'L’objet disparu était…'),
      h('div.quote', null, v.objects[v.removedIndex]),
      h('p.lead', null, 'Touche les joueurs qui ont trouvé :'),
      h('div.object-grid', null,
        scorers.map((p) => {
          const ok = v.correct.includes(p.id);
          const g = v.guesses[p.id];
          return btn([avatar(p, 'sm'), h('span', null, p.name, g !== undefined ? h('small.small', { style: { display: 'block', fontWeight: 600 } }, `📱 ${v.objects[g]}`) : null), ok ? ' ✅' : ''],
            () => ctx.act({ type: 'toggleCorrect', playerId: p.id }), ok ? 'green' : '');
        }),
      ),
      nextBtn(`Valider (${plural(v.correct.length, 'bonne réponse', 'bonnes réponses')})`, () => ctx.act({ type: 'validate' })),
    );
  }

  if (v.phase === 'roundEnd') {
    const last = v.history.at(-1);
    return h('div.stage', null,
      header,
      h('div.title', null, last.correct.length ? `Bravo ${last.correct.map((id) => ctx.player(id).name).join(', ')} ! +1` : 'Personne n’a trouvé cette fois !'),
      h('p.lead', null, `Remets « ${last.removed} » sur le plateau.`),
      nextBtn('Nouvelle manche ➜', () => ctx.act({ type: 'nextRound' })),
    );
  }

  return h('div.stage.top', null,
    h('div.emoji-xl', null, '🧺'),
    h('div.title', null, 'Fin du plateau disparu !'),
    h('div.score-list', null,
      v.history.map((r) => h('div.score-row', null,
        h('span.rank', null, r.round),
        h('span', null, '🫥'),
        h('div', null, h('b', null, r.removed), h('div.small.muted', null, r.correct.length ? `Trouvé par ${r.correct.map((id) => ctx.player(id).name).join(', ')}` : 'Personne n’a trouvé')),
        h('span.gain', null, r.correct.length ? `+${r.correct.length}` : ''),
      )),
    ),
  );
}

export function player(ctx) {
  const v = ctx.view;
  const me = ctx.me;
  const remover = v.removerId === me.id;
  if (v.phase === 'observe') {
    const end = v.observeStartedAt + v.observeSeconds * 1000;
    const num = h('div.countdown');
    const tick = () => (num.textContent = Math.max(0, Math.ceil((end - serverClock.now()) / 1000)));
    tick();
    ctx.interval(tick, 200);
    return h('div.stage', null, h('div.title', null, '👀 Observe le plateau !'), num);
  }
  if (v.phase === 'hide') {
    return h('div.stage', null,
      h('div.emoji-xl', null, '🙈'),
      h('div.title', null, remover ? 'C’est toi qui retires un objet !' : 'Ferme les yeux !'),
      remover ? h('p.lead', null, 'Cache-le, puis indique-le sur la tablette.') : null,
    );
  }
  if (v.phase === 'guess') {
    if (remover) return h('div.stage', null, h('div.emoji-xl', null, '🤐'), h('div.title', null, 'Tu connais la réponse : chut !'));
    return h('div.stage', null,
      h('div.title', null, 'Quel objet a disparu ?'),
      h('p.lead', null, v.myGuess !== undefined ? `Ta réponse : ${v.objects[v.myGuess]}. Tu peux encore changer.` : 'Touche ta réponse, en secret.'),
      h('div.object-grid', null,
        v.objects.map((o, i) => btn(o, () => ctx.act({ type: 'guess', playerId: me.id, index: i }), v.myGuess === i ? 'selected' : '')),
      ),
    );
  }
  if (v.phase === 'answer' || v.phase === 'roundEnd' || v.phase === 'done') {
    const ok = v.correct.includes(me.id);
    return h('div.stage', null,
      h('div.big-text', null, `C’était : ${v.objects[v.removedIndex]}`),
      remover ? h('p.lead', null, 'Tu avais retiré l’objet.') : h('div.title', null, ok ? '✅ Bien vu !' : 'Regarde la tablette 👀'),
      h('p.lead', null, `Ton total sur ce jeu : ${v.tally[me.id] ?? 0}`),
    );
  }
  return h('div.stage', null, h('div.emoji-xl', null, '🧺'), h('div.title', null, 'Prépare-toi à observer le plateau !'), h('p.lead', null, 'Regarde la tablette 👀'));
}
