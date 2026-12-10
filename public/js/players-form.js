import { h, btn, nextBtn, toast, AGE, AGE_ORDER } from './ui.js';

/** Liste des joueurs : prénom ou pseudo + Enfant / Ado / Adulte (aucune date de naissance). */
export function playersForm({ initial = [], submitLabel, onSubmit, onCancel = null, extra = null }) {
  const rows = initial.map((p) => ({ id: p.id, name: p.name ?? '', age: p.age ?? null }));
  const root = h('div.player-form');
  let focusIndex = null;

  function render() {
    root.replaceChildren(
      ...rows.map((r, i) => {
        const input = h('input.input', {
          value: r.name,
          maxlength: 20,
          placeholder: 'Prénom ou pseudo',
          'aria-label': `Prénom du joueur ${i + 1}`,
          autocomplete: 'off',
          enterkeyhint: 'next',
          oninput: (e) => (r.name = e.target.value),
        });
        if (focusIndex === i) queueMicrotask(() => input.focus());
        return h('div.player-row', null,
          h('span.avatar', { style: { '--c': '#c9b8a3' } }, i + 1),
          input,
          h('div.seg', { role: 'radiogroup', 'aria-label': `Âge de ${r.name || `joueur ${i + 1}`}` },
            AGE_ORDER.map((a) => h('button', {
              type: 'button',
              role: 'radio',
              'aria-checked': String(r.age === a),
              class: r.age === a ? 'on' : '',
              onclick: () => {
                r.age = a;
                focusIndex = null;
                render();
              },
            }, `${AGE[a].emoji} ${AGE[a].label}`)),
          ),
          rows.length > 2 ? btn('✖', () => {
            rows.splice(i, 1);
            render();
          }, 'small icon remove', { 'aria-label': `Retirer le joueur ${i + 1}` }) : null,
        );
      }),
      rows.length < 12 ? btn('➕ Ajouter un joueur', () => {
        rows.push({ name: '', age: null });
        focusIndex = rows.length - 1;
        render();
      }, '') : null,
      extra,
      h('div.actions', null,
        onCancel ? btn('Annuler', onCancel, '') : null,
        nextBtn(submitLabel, () => {
          const missingName = rows.findIndex((r) => !r.name.trim());
          if (missingName >= 0) return toast(`Il manque le prénom du joueur ${missingName + 1}.`, 'error');
          const missingAge = rows.find((r) => !r.age);
          if (missingAge) return toast(`Choisis Enfant, Ado ou Adulte pour ${missingAge.name.trim()}.`, 'error');
          return onSubmit(rows.map((r) => ({ id: r.id, name: r.name.trim(), age: r.age })));
        }),
      ),
    );
    focusIndex = null;
  }
  render();
  return root;
}
