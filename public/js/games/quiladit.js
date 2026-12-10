import { h, btn, nextBtn, avatar, toast } from '../ui.js';
import { tallyList, nameOf } from './common.js';

/** Écran d'écriture d'une anecdote (tablette après « Passe la tablette », ou téléphone). */
function writeScreen(ctx, player, prompt, onDone) {
  const L = ctx.local;
  L.texts ??= {};
  const area = h('textarea.input', { maxlength: 300, placeholder: 'Ton anecdote vraie…', value: L.texts[player.id] ?? '', oninput: (e) => (L.texts[player.id] = e.target.value) });
  return h('div.stage', null,
    h('div.title', null, '🤫 Ton anecdote secrète'),
    h('div.quote', null, prompt),
    h('div.actions.stack', null,
      btn('🔄 Une autre idée', () => ctx.act({ type: 'newPrompt', playerId: player.id }), 'ghost'),
      area,
      h('p.small.muted', null, 'Écris-la comme tu veux, sans ton prénom ! Elle doit être vraie.'),
      nextBtn('Glisser mon anecdote 🤫', async () => {
        const text = (L.texts[player.id] ?? '').trim();
        if (text.length < 5) return toast('Écris au moins une petite phrase.', 'error');
        if (await ctx.act({ type: 'write', playerId: player.id, text })) {
          delete L.texts[player.id];
          onDone?.();
        }
      }),
    ),
  );
}

function history(ctx, v) {
  return h('div.score-list', null, v.history.map((r) => h('div.score-row', null,
    h('span.rank', null, r.correct.length ? '🔎' : '🙈'),
    avatar(ctx.player(r.authorId)),
    h('div', null, h('b', null, `« ${r.text} »`), h('div.small.muted', null,
      `${nameOf(ctx, r.authorId)} · ${r.correct.length ? `démasqué·e par ${r.correct.map((id) => nameOf(ctx, id)).join(', ')}` : 'personne n’a trouvé'}`)),
  )));
}

export function host(ctx) {
  const v = ctx.view;
  if (v.phase === 'write') {
    const pending = v.order.filter((id) => !v.written.includes(id));
    const dots = h('div.progress-dots', null, v.order.map((id) => {
      const a = avatar(ctx.player(id), 'sm');
      if (v.written.includes(id)) a.classList.add('done');
      return a;
    }));
    const next = pending.find((id) => ctx.player(id).device !== 'phone');
    if (next) {
      return h('div.stage', null, dots, ctx.gate(next, `write-${next}`, () => writeScreen(ctx, ctx.player(next), v.prompts[next], () => ctx.lock(`write-${next}`))));
    }
    return h('div.stage', null, dots, ctx.gate(pending[0], 'phone', () => null));
  }
  if (v.phase === 'guess') {
    const author = v.authorId ? ctx.player(v.authorId) : null;
    return h('div.stage', null,
      h('p.muted', null, `Anecdote ${v.index + 1} sur ${v.total}`),
      h('div.quote', null, `« ${v.text} »`),
      author
        ? [
            h('div.row.center', null, avatar(author, 'xl')),
            h('div.title', null, `C’était ${author.name} !`),
            h('p.lead', null, 'Touchez ceux qui avaient trouvé :'),
            h('div.object-grid', null, ctx.players.filter((p) => p.id !== author.id).map((p) =>
              btn([avatar(p, 'sm'), p.name, v.correct.includes(p.id) ? ' ✅' : ''], () => ctx.act({ type: 'toggle', playerId: p.id }), v.correct.includes(p.id) ? 'green' : ''))),
            nextBtn(v.correct.length ? `Valider (${v.correct.length} bonne${v.correct.length > 1 ? 's' : ''} réponse${v.correct.length > 1 ? 's' : ''}) ➜` : `Personne n’a trouvé : +1 pour ${author.name} ➜`, () => ctx.act({ type: 'next' })),
          ]
        : [
            h('p.lead', null, 'Qui a écrit ça ? Chacun annonce son suspect à voix haute… et l’auteur garde son sérieux !'),
            nextBtn('Révéler l’auteur 🎭', () => ctx.act({ type: 'reveal' })),
          ],
    );
  }
  return h('div.stage.top', null, h('div.title', null, '🙈 Fin de Qui l’a dit ?'), history(ctx, v), tallyList(ctx, v.tally));
}

export function player(ctx) {
  const v = ctx.view;
  const me = ctx.me;
  if (v.phase === 'write') {
    if (!v.written.includes(me.id)) return writeScreen(ctx, me, v.prompts[me.id]);
    return h('div.stage', null, h('div.emoji-xl', null, '🤫'), h('div.title', null, 'C’est noté !'), h('p.lead', null, 'On attend les anecdotes des autres…'));
  }
  if (v.phase === 'guess') {
    return h('div.stage', null,
      h('div.quote', null, `« ${v.text} »`),
      h('div.title', null, v.mine ? 'C’est la tienne ! Garde ton sérieux 😶' : v.authorId ? `C’était ${nameOf(ctx, v.authorId)} !` : 'Qui a écrit ça ?'),
    );
  }
  return h('div.stage', null, h('div.title', null, 'Fin du jeu !'), tallyList(ctx, v.tally));
}
