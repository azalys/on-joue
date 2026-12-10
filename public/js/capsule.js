import { h, mount, btn, nextBtn, toast, ask, store, fmtDateTime, plural, names } from './ui.js';
import { api, serverClock } from './api.js';

const KINDS = {
  message: { emoji: '💌', label: 'Message', placeholder: 'Un mot pour la famille dans un an…' },
  photo: { emoji: '📷', label: 'Photo', placeholder: 'Une légende (facultatif)' },
  prediction: { emoji: '🔮', label: 'Prédiction', placeholder: 'Dans un an, je pense que…' },
};
const AUTHORS_KEY = 'onjoue.capsule.authors';

/** Réduit la photo côté appareil (1600 px max) pour un envoi léger. */
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Impossible de lire cette photo.'));
    };
    img.src = url;
  });
}

function countdownParts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [
    [Math.floor(s / 86400), 'jours'],
    [Math.floor((s % 86400) / 3600), 'heures'],
    [Math.floor((s % 3600) / 60), 'minutes'],
    [s % 60, 'secondes'],
  ];
}

export function capsuleScreen(root, demo) {
  const q = demo ? '?demo=1' : '';
  let state = null;
  let timers = [];
  let content = null; // contenu d'une capsule ouverte
  let viewing = null; // id de capsule archivée affichée
  const form = { kind: 'message', author: store.get(AUTHORS_KEY, [])[0] ?? '', text: '', photo: null };

  async function load() {
    try {
      state = await api('GET', `/api/capsule${q}`);
      serverClock.sync(state.serverNow);
      const target = viewing ?? (state.capsule.status === 'opened' ? state.capsule.id : null);
      content = target ? await api('GET', `/api/capsules/${target}/content`) : null;
      render();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function call(method, url, body) {
    try {
      state = await api(method, url, body);
      serverClock.sync(state.serverNow);
      if (state.capsule.status === 'opened') content = await api('GET', `/api/capsules/${state.capsule.id}/content`);
      render();
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    }
  }

  async function addEntry() {
    if (!form.author.trim()) return toast('Indique qui écrit.', 'error');
    if (form.kind === 'photo' && !form.photo) return toast('Choisis une photo.', 'error');
    if (form.kind !== 'photo' && !form.text.trim()) return toast('Écris quelque chose.', 'error');
    const ok = await call('POST', `/api/capsule/entries${q}`, { author: form.author, kind: form.kind, text: form.text, photo: form.photo });
    if (ok) {
      store.set(AUTHORS_KEY, [form.author.trim(), ...store.get(AUTHORS_KEY, []).filter((a) => a !== form.author.trim())].slice(0, 12));
      form.text = '';
      form.photo = null;
      toast('Ajouté à la capsule 🔒');
      render();
    }
  }

  async function seal(opensAt = state.opensAtPreview) {
    const yes = await ask('Sceller la capsule ?', {
      yes: '🔒 Sceller',
      detail: `Elle s’ouvrira le ${fmtDateTime(opensAt)}. D’ici là, personne ne pourra voir ni modifier son contenu, photos comprises.`,
    });
    if (!yes) return;
    try {
      state = await api('POST', `/api/capsule/seal${q}`, { expectedOpensAt: opensAt });
      serverClock.sync(state.serverNow);
      render();
    } catch (e) {
      if (e.status === 409 && e.data?.opensAt) return seal(e.data.opensAt);
      toast(e.message, 'error');
    }
  }

  function render() {
    timers.forEach(clearInterval);
    timers = [];
    if (!state) return;
    const c = state.capsule;
    const tabs = h('div.seg', null,
      h('button', { type: 'button', class: demo ? '' : 'on', onclick: () => (location.hash = '#/capsule') }, '⏳ Capsule de la famille'),
      h('button', { type: 'button', class: demo ? 'on' : '', onclick: () => (location.hash = '#/capsule/demo') }, '🧪 Capsule de test'),
    );
    let body;
    if (viewing && content) body = openedView(content, true);
    else if (c.status === 'draft') body = draftView(c);
    else if (c.status === 'sealed') body = sealedView(c);
    else body = content ? openedView(content, false) : h('div.spinner');

    mount(root, h('div.screen', null,
      h('div.topbar', null,
        btn('🏠', () => (location.hash = '#/'), 'icon', { 'aria-label': 'Accueil' }),
        h('div.grow', null, h('div.topbar-title', null, 'Capsule temporelle'), h('div.topbar-sub', null, 'Sans points, juste des souvenirs')),
        tabs,
      ),
      demo
        ? h('div.demo-banner', null,
            '🧪 Mode démo : cette capsule de test est séparée de celle de la famille et s’ouvre peu après le scellage. ',
            btn('Réinitialiser la démo', async () => {
              if (await ask('Vider la capsule de test ?', { yes: 'Vider' })) {
                viewing = null;
                content = null;
                call('POST', '/api/capsule/demo/reset');
              }
            }, 'small'))
        : null,
      body,
      !viewing && state.archive.length && c.status !== 'opened' ? archiveList() : null,
    ));
  }

  function draftView(c) {
    const authors = store.get(AUTHORS_KEY, []);
    const k = KINDS[form.kind];
    return h('div.split', null,
      h('div.card.col', null,
        h('h2', null, '✍️ Ajouter un souvenir'),
        h('div.seg', null, Object.entries(KINDS).map(([id, v]) => h('button', { type: 'button', class: form.kind === id ? 'on' : '', onclick: () => ((form.kind = id), render()) }, `${v.emoji} ${v.label}`))),
        h('input.input', { value: form.author, placeholder: 'Ton prénom', maxlength: 30, list: 'capsule-authors', oninput: (e) => (form.author = e.target.value) }),
        h('datalist', { id: 'capsule-authors' }, authors.map((a) => h('option', { value: a }))),
        form.kind === 'photo'
          ? h('label.btn.block', null, form.photo ? '📷 Changer de photo' : '📷 Choisir une photo',
              h('input', {
                type: 'file',
                accept: 'image/*',
                class: 'hidden',
                onchange: async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    form.photo = await resizePhoto(file);
                    render();
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                },
              }))
          : null,
        form.photo && form.kind === 'photo' ? h('img.photo-preview', { src: form.photo, alt: 'Aperçu de la photo' }) : null,
        h('textarea.input', { placeholder: k.placeholder, maxlength: 1000, value: form.text, oninput: (e) => (form.text = e.target.value) }),
        nextBtn(`Glisser dans la capsule ${k.emoji}`, addEntry, { cls: 'primary' }),
      ),
      h('div.card.capsule-panel', null,
        h('div.capsule-head', null,
          h('span.capsule-head-icon', { 'aria-hidden': 'true' }, '📦'),
          h('div', null,
            h('div.capsule-head-title', null, c.entryCount ? `${plural(c.entryCount, 'souvenir', 'souvenirs')} dans la capsule` : 'La capsule est vide'),
            h('div.small.muted', null, 'Le contenu reste secret jusqu’à l’ouverture.'),
          ),
        ),
        c.entries.length
          ? h('div.entry-list', null, c.entries.map((e) => h('div.entry-row', null,
              h('span.entry-icon', { 'aria-hidden': 'true' }, KINDS[e.kind].emoji),
              h('div.entry-text', null, h('b', null, e.author), h('small', null, `${KINDS[e.kind].label} · contenu secret 🔒`)),
              h('button.entry-del', {
                type: 'button',
                title: 'Retirer',
                'aria-label': `Retirer le souvenir de ${e.author}`,
                onclick: async () => {
                  if (await ask(`Retirer ce souvenir de ${e.author} ?`, { yes: 'Retirer', yesCls: 'red' })) call('DELETE', `/api/capsule/entries/${e.id}${q}`);
                },
              }, '🗑️'),
            )))
          : h('p.muted', { style: { margin: '6px 0 0' } }, 'Chacun peut ajouter un message, une photo ou une prédiction.'),
        h('div.capsule-date', null,
          h('span', { 'aria-hidden': 'true', style: { fontSize: '1.6rem' } }, '🗓️'),
          h('div', null,
            h('div.small.muted', null, 'Si vous la scellez maintenant, elle s’ouvrira'),
            h('b', null, demo ? `dans ${plural(Math.max(1, Math.round((state.opensAtPreview - state.serverNow) / 60000)), 'minute', 'minutes')}, ${fmtDateTime(state.opensAtPreview)}` : `le ${fmtDateTime(state.opensAtPreview)}`),
          ),
        ),
        nextBtn('Sceller la capsule 🔒', () => seal(), { cls: 'blue big block', disabled: !c.entryCount }),
      ),
    );
  }

  function sealedView(c) {
    const clock = h('div.clock');
    const openBox = h('div.actions');
    const tick = () => {
      const left = c.opensAt - serverClock.now();
      clock.replaceChildren(...countdownParts(left).map(([n, label]) => h('div', null, h('b', null, String(n).padStart(2, '0')), h('span', null, label))));
      if (left <= 0 && !openBox.childElementCount) {
        openBox.append(nextBtn('Ouvrir la capsule 🎉', () => call('POST', `/api/capsule/open${q}`), { hint: 'C’est le grand jour !' }));
      }
    };
    tick();
    timers.push(setInterval(tick, 1000));
    // Resynchronisation régulière avec l'heure du serveur.
    timers.push(setInterval(async () => {
      try {
        serverClock.sync((await api('GET', '/api/time')).serverNow);
      } catch {
        /* hors ligne */
      }
    }, 30_000));
    const authors = [...new Set(c.entries.map((e) => e.author))];
    return h('div.stage', null,
      h('div.emoji-xl', null, '🔒'),
      h('div.title', null, 'La capsule est scellée'),
      h('p.lead', null, 'Ouverture le ', h('b', null, fmtDateTime(c.opensAt))),
      clock,
      h('p.muted', null, `${plural(c.entryCount, 'souvenir', 'souvenirs')} à l’intérieur${authors.length ? `, de ${names(authors)}` : ''}.`),
      h('p.small.muted', null, 'La date est gardée par le serveur : changer l’heure de la tablette n’ouvrira pas la capsule.'),
      openBox,
      c.canUnseal
        ? h('div.capsule-date', { style: { maxWidth: '560px', background: '#fff3e3' } },
            h('span', { 'aria-hidden': 'true', style: { fontSize: '1.6rem' } }, '↩️'),
            h('div', null,
              h('div.small.muted', null, `Scellée par erreur ? Possible jusqu’au ${fmtDateTime(c.unsealUntil)}.`),
              btn('Annuler le scellage', async () => {
                if (await ask('Annuler le scellage ?', { yes: 'Oui, annuler', detail: 'La capsule repart en préparation avec tous ses souvenirs, qui restent secrets.' }))
                  call('POST', `/api/capsule/unseal${q}`);
              }, 'small', { style: { marginTop: '6px' } }),
            ),
          )
        : null,
    );
  }

  function openedView(cap, archived) {
    return h('div.stage.top', null,
      h('div.emoji-xl', null, '🎉'),
      h('div.title', null, archived ? 'Capsule archivée' : 'La capsule est ouverte !'),
      h('p.lead', null, `Scellée le ${fmtDateTime(cap.sealedAt)}, ouverte le ${fmtDateTime(cap.openedAt)}.`),
      h('div.entries', null, cap.entries.map((e) => h('div.entry', null,
        h('div.who', null, `${KINDS[e.kind].emoji} ${e.author}`, e.kind === 'prediction' ? h('span.badge', { style: { marginLeft: '8px' } }, 'Prédiction') : null),
        e.photoUrl ? h('img', { src: e.photoUrl, alt: `Photo de ${e.author}`, loading: 'lazy' }) : null,
        e.text ? h('div.txt', null, e.text) : null,
      ))),
      h('div.actions', null,
        archived
          ? btn('← Retour', () => {
              viewing = null;
              load();
            }, '')
          : nextBtn('Créer une nouvelle capsule ✨', () => call('POST', `/api/capsule/new${q}`), { hint: 'Celle-ci reste dans les archives' }),
      ),
      !archived && state.archive.length > 1 ? archiveList() : null,
    );
  }

  function archiveList() {
    return h('div.card', null,
      h('h2', null, '🗂️ Capsules déjà ouvertes'),
      state.archive.map((a) => h('div.player-line', null,
        h('div.grow', null, h('b', null, `Ouverte le ${fmtDateTime(a.openedAt)}`), h('div.small.muted', null, plural(a.entryCount, 'souvenir', 'souvenirs'))),
        btn('Voir', async () => {
          viewing = a.id;
          await load();
        }, 'small'),
      )),
    );
  }

  mount(root, h('div.screen', null, h('div.stage', null, h('div.spinner'))));
  load();
  return () => timers.forEach(clearInterval);
}
