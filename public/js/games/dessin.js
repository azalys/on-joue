import { h, btn, nextBtn, avatar, byAge, toast, ask } from '../ui.js';
import { drawingPad } from '../canvas.js';

function train(v) {
  return h('div.train', { 'aria-label': 'Le train des dessins' },
    v.outline.map((w, i) =>
      h('span.wagon', { class: i < (v.current ?? v.outline.length) ? 'done' : i === v.current ? 'now' : '' },
        i === 0 ? '🚂' : w.kind === 'drawing' ? '🖍️' : '💬'),
    ),
  );
}

function wagonContent(slot, big = true) {
  if (slot.kind === 'drawing') return h('div.drawing-frame', null, h('img', { src: slot.content, alt: 'Dessin' }));
  return h(big ? 'div.quote' : 'div', null, `« ${slot.content} »`);
}

function timer(ctx, key, seconds) {
  const L = ctx.local;
  L.timers ??= {};
  L.timers[key] ??= performance.now();
  const chip = h('span.badge.timer-chip');
  const tick = () => {
    const left = Math.ceil(seconds - (performance.now() - L.timers[key]) / 1000);
    chip.textContent = left > 0 ? `⏳ ${left} s` : '⏰ Temps écoulé, valide ton dessin !';
    chip.classList.toggle('late', left <= 10);
  };
  tick();
  ctx.interval(tick, 500);
  return chip;
}

/** Écran du joueur dont c'est le tour (tablette ou téléphone). */
export function turnScreen(ctx, turn, author, onDone) {
  const L = ctx.local;
  const key = `slot-${turn.index}`;
  L[key] ??= {};
  const st = L[key];
  const submit = async (content) => {
    if (await ctx.act({ type: 'submit', playerId: author.id, content })) {
      delete L[key];
      onDone?.();
    }
  };

  if (turn.kind === 'phrase') {
    const input = h('input.input', {
      value: st.text ?? '',
      maxlength: 120,
      placeholder: 'Ou écris ta propre phrase…',
      oninput: (e) => (st.text = e.target.value),
    });
    return h('div.stage', null,
      h('div.title', null, byAge(author.age, { enfant: 'Choisis une phrase à faire dessiner', ado: 'Choisis la phrase de départ', adulte: 'La phrase de départ' })),
      h('p.lead', null, 'Elle sera le premier wagon du train. Le joueur suivant devra la dessiner.'),
      h('div.actions.stack', null,
        (turn.ideas ?? []).map((idea) => btn(idea, () => {
          st.text = idea;
          ctx.rerender();
        }, st.text === idea ? 'selected' : '')),
        btn('🔄 Autres idées', () => ctx.act({ type: 'ideas' }), 'ghost'),
        input,
        nextBtn('C’est parti ➜', () => {
          if ((st.text ?? '').trim().length < 2) return toast('Choisis ou écris une phrase.', 'error');
          return submit(st.text);
        }),
      ),
    );
  }

  if (turn.kind === 'drawing') {
    const pad = drawingPad((st.pad ??= {}));
    return h('div.stage.top', null,
      h('div.row.center', null, h('div.big-text', null, `Dessine : « ${turn.prev.content} »`), timer(ctx, key, turn.seconds)),
      h('p.muted', null, byAge(author.age, {
        enfant: 'Pas de lettres ni de chiffres, que du dessin !',
        ado: 'Interdit d’écrire des mots sur le dessin.',
        adulte: 'Aucun mot ni chiffre sur le dessin.',
      })),
      pad.node,
      nextBtn('J’ai fini mon dessin ✅', async () => {
        if (pad.isEmpty() && !(await ask('Envoyer un dessin vide ?', { yes: 'Oui', no: 'Je dessine' }))) return;
        await submit(pad.toDataURL());
      }, { cls: 'green big' }),
    );
  }

  // description d'un dessin
  const input = h('input.input', {
    value: st.text ?? '',
    maxlength: 120,
    placeholder: byAge(author.age, { enfant: 'C’est…', ado: 'Je vois…', adulte: 'Votre description…' }),
    oninput: (e) => (st.text = e.target.value),
  });
  return h('div.stage.top', null,
    h('div.big-text', null, byAge(author.age, {
      enfant: 'Qu’est-ce que ce dessin représente ?',
      ado: 'Décris ce dessin en une phrase',
      adulte: 'Décrivez ce dessin en une phrase',
    })),
    wagonContent(turn.prev),
    h('div.actions.stack', null,
      input,
      author.age === 'enfant' ? h('p.small.muted', null, 'Tu peux demander à un grand d’écrire pour toi, en chuchotant !') : null,
      nextBtn('Valider ➜', () => {
        if ((st.text ?? '').trim().length < 2) return toast('Écris quelques mots.', 'error');
        return submit(st.text);
      }),
    ),
  );
}

function passages(ctx, v, selectable) {
  const L = ctx.local;
  return h('div.passages', null,
    v.slots.slice(1).map((slot, i) => {
      const k = i + 1;
      const prev = v.slots[k - 1];
      const author = ctx.player(slot.authorId);
      const mini = (s) => h('div.mini', null, s.kind === 'drawing' ? h('img', { src: s.content, alt: 'Dessin' }) : `« ${s.content} »`);
      const node = h(selectable ? 'button.btn.passage' : 'div.card.passage', {
        type: selectable ? 'button' : null,
        class: (selectable && L.pick === k) || v.derailed === k ? (v.derailed === k ? 'derailed' : 'selected') : '',
        onclick: selectable ? () => ((L.pick = k), ctx.rerender()) : null,
      },
        mini(prev), h('span', { style: { fontSize: '1.6rem' } }, '➜'), mini(slot),
        h('span.who', null, `Wagons ${k} → ${k + 1} · par ${author.name}`),
      );
      return node;
    }),
  );
}

export function host(ctx) {
  const v = ctx.view;
  const L = ctx.local;

  if (v.phase === 'chain') {
    const turn = v.turn;
    const author = ctx.player(turn.authorId);
    const key = `turn-${turn.index}`;
    return h('div.stage', null,
      train(v),
      h('p.muted', null, `Wagon ${turn.index + 1} sur ${v.outline.length}`),
      ctx.gate(author.id, key, () => turnScreen(ctx, turn, author, () => ctx.lock(key))),
    );
  }

  if (v.phase === 'replay') {
    const slot = v.slots[v.replayIndex];
    const author = ctx.player(slot.authorId);
    const last = v.replayIndex === v.outline.length - 1;
    return h('div.stage', null,
      v.replayIndex === 0 ? h('div.title', null, '🚉 Le train entre en gare !') : null,
      h('div.row.center', null, avatar(author), h('b', null, `Wagon ${v.replayIndex + 1} · ${slot.kind === 'phrase' ? 'phrase de départ' : slot.kind === 'drawing' ? 'dessin' : 'description'} de ${author.name}`)),
      wagonContent(slot),
      nextBtn(last ? 'Où ça a déraillé ? ➜' : 'Wagon suivant ➜', () => ctx.act({ type: 'next' })),
    );
  }

  if (v.phase === 'vote') {
    const chosen = L.pick ? ctx.player(v.slots[L.pick].authorId) : null;
    return h('div.stage.top', null,
      h('div.title', null, '💥 Où le train a-t-il déraillé ?'),
      h('p.lead', null, 'Discutez tous ensemble, puis touchez le passage où tout a dérapé.'),
      passages(ctx, v, true),
      nextBtn(chosen ? `Ça a déraillé ici ! (+1 pour ${chosen.name})` : 'Choisis un passage', () => ctx.act({ type: 'derail', slot: L.pick }), { disabled: !chosen }),
    );
  }

  const culprit = ctx.player(v.slots[v.derailed].authorId);
  return h('div.stage.top', null,
    h('div.emoji-xl', null, '💥'),
    h('div.title', null, `${culprit.name} a fait dérailler le train ! +1`),
    h('div.quote', null, `De « ${v.slots[0].content} » à « ${v.slots.at(-1).kind === 'drawing' ? 'un dessin' : v.slots.at(-1).content} »`),
    passages(ctx, v, false),
  );
}

export function player(ctx) {
  const v = ctx.view;
  const me = ctx.me;
  if (v.phase === 'chain') {
    const turn = v.turn;
    if (turn.authorId === me.id && turn.visible) {
      return h('div.stage', null, train(v), turnScreen(ctx, turn, me));
    }
    const author = ctx.player(turn.authorId);
    const mine = v.outline.some((w, i) => w.authorId === me.id && i >= v.current);
    return h('div.stage', null,
      train(v),
      h('div.emoji-xl', null, '🚂'),
      h('div.title', null, `C’est au tour de ${author.name}`),
      h('p.lead', null, mine ? 'Ton tour arrive bientôt, garde ton téléphone à portée de main !' : 'Ton wagon est accroché. Attends la fin du voyage…'),
    );
  }
  return h('div.stage', null, h('div.emoji-xl', null, '🚉'), h('div.title', null, 'Le train arrive en gare !'), h('p.lead', null, 'Regardez la tablette tous ensemble 👀'));
}
