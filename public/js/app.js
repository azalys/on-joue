import { h, mount, btn, toast, ask, store, plural } from './ui.js';
import { api } from './api.js';
import { hostParty } from './host.js';
import { playersForm } from './players-form.js';
import { joinScreen, phoneScreen, PHONE_KEY } from './player.js';
import { capsuleScreen } from './capsule.js';

const root = document.getElementById('app');

// ---------- accueil ----------

function home(root) {
  const phone = store.get(PHONE_KEY);
  const list = h('div.saved', null, h('p.muted', null, 'Chargement…'));
  mount(root, h('div.screen', null,
    h('div.home-hero', null,
      h('div.logo', null, 'On joue ', h('span', null, '!')),
      h('p.lead', { style: { margin: '10px auto 0' } }, 'La boîte à mini-jeux des soirées en famille. La tablette au centre, les téléphones en renfort.'),
    ),
    phone
      ? h('div.card.row', null, h('div.grow', null, h('b', null, `📱 Tu joues en tant que ${phone.name}`), h('div.small.muted', null, phone.partyName ?? '')), btn('Retourner au jeu ➜', () => (location.hash = '#/telephone'), 'primary'))
      : null,
    h('div.split', null,
      h('div.home-actions', null,
        btn([h('span.emoji', null, '➕'), h('span', null, h('b', null, 'Nouvelle partie'), h('small', null, 'Ajoute les joueurs et c’est parti'))], () => (location.hash = '#/nouvelle'), 'primary menu-card'),
        btn([h('span.emoji', null, '📱'), h('span', null, h('b', null, 'Rejoindre avec un code'), h('small', null, 'Sur un téléphone, sans compte'))], () => (location.hash = '#/rejoindre'), 'blue menu-card'),
        btn([h('span.emoji', null, '⏳'), h('span', null, h('b', null, 'Capsule temporelle'), h('small', null, 'Des souvenirs à rouvrir dans un an'))], () => (location.hash = '#/capsule'), 'yellow menu-card'),
        btn([h('span.emoji', null, '✨'), h('span', null, h('b', null, 'Essayer en mode démo'), h('small', null, 'Une partie avec 4 joueurs fictifs'))], async () => {
          try {
            const p = await api('POST', '/api/parties', { demo: true });
            location.hash = `#/partie/${p.id}`;
          } catch (e) {
            toast(e.message, 'error');
          }
        }, 'menu-card'),
      ),
      h('div.card', null, h('h2', null, '💾 Reprendre une partie'), list),
    ),
  ));

  api('GET', '/api/parties')
    .then((parties) => {
      if (!parties.length) return list.replaceChildren(h('p.muted', null, 'Aucune partie pour l’instant. Elles sont sauvegardées automatiquement.'));
      list.replaceChildren(...parties.map((p) =>
        h('div.saved-item', null,
          btn(h('span', null,
            h('b', null, `${p.isDemo ? '✨ ' : ''}${p.name}`),
            h('small', null, `${plural(p.players.length, 'joueur', 'joueurs')} · ${p.players.join(', ')}`),
            h('small', null, p.status === 'finished' ? 'Terminée' : p.currentGame ? 'Jeu en cours' : 'En pause'),
          ), () => (location.hash = `#/partie/${p.id}`), ''),
          btn('🗑️', async () => {
            if (!(await ask(`Supprimer « ${p.name} » ?`, { yes: 'Supprimer', yesCls: 'red', detail: 'Les scores de cette partie seront effacés.' }))) return;
            try {
              await api('DELETE', `/api/parties/${p.id}`);
              home(root);
            } catch (e) {
              toast(e.message, 'error');
            }
          }, 'small icon', { 'aria-label': `Supprimer ${p.name}` }),
        )));
    })
    .catch((e) => list.replaceChildren(h('p.muted', null, e.message)));
}

// ---------- nouvelle partie ----------

function newParty(root) {
  let count = null;
  const render = () => {
    if (!count) {
      return mount(root, h('div.screen', null,
        h('div.topbar', null, btn('←', () => (location.hash = '#/'), 'icon', { 'aria-label': 'Retour' }), h('div.topbar-title', null, 'Nouvelle partie')),
        h('div.stage', null,
          h('div.title', null, 'Combien de personnes jouent ?'),
          h('div.count-grid', null, Array.from({ length: 11 }, (_, i) => i + 2).map((n) => btn(String(n), () => {
            count = n;
            render();
          }, '', { 'aria-label': `${n} joueurs` }))),
        ),
      ));
    }
    const name = h('input.input', { placeholder: 'Nom de la partie (facultatif)', maxlength: 20 });
    mount(root, h('div.screen', null,
      h('div.topbar', null, btn('←', () => ((count = null), render()), 'icon', { 'aria-label': 'Retour' }), h('div.topbar-title', null, `${count} joueurs`)),
      h('div.stage.top', null,
        h('div.title', null, 'Qui joue ce soir ?'),
        h('p.lead', null, 'Un prénom ou un pseudo, et une tranche d’âge pour adapter les consignes. Pas d’inscription.'),
        playersForm({
          initial: Array.from({ length: count }, () => ({})),
          submitLabel: 'C’est parti ! 🎲',
          extra: name,
          onSubmit: async (players) => {
            try {
              const p = await api('POST', '/api/parties', { players, name: name.value });
              location.hash = `#/partie/${p.id}`;
            } catch (e) {
              toast(e.message, 'error');
            }
          },
        }),
      ),
    ));
  };
  render();
}

// ---------- code familial ----------

function accessScreen(root) {
  const input = h('input.input.code', { type: 'password', maxlength: 40, placeholder: '••••', autocomplete: 'current-password', 'aria-label': 'Code familial', style: { letterSpacing: '0.2em' } });
  const submit = async () => {
    try {
      await api('POST', '/api/auth', { code: input.value });
      location.hash = sessionStorage.getItem('onjoue.after') || '#/';
      sessionStorage.removeItem('onjoue.after');
    } catch (e) {
      toast(e.message, 'error');
      input.select();
    }
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
  mount(root, h('div.screen', null,
    h('div.stage', null,
      h('div.logo', null, 'On joue ', h('span', null, '!')),
      h('div.title', null, '🔐 Code familial'),
      h('p.lead', null, 'Tape le code de la famille pour créer des parties et ouvrir la capsule. Il est retenu sur cet appareil.'),
      input,
      btn('Entrer ➜', submit, 'primary big'),
      h('div.card.col', { style: { maxWidth: '520px', textAlign: 'center' } },
        h('b', null, '📱 Tu veux juste jouer sur ton téléphone ?'),
        h('p.muted', null, 'Pas besoin du code familial : le code de la partie affiché sur la tablette suffit.'),
        btn('Rejoindre une partie', () => (location.hash = '#/rejoindre'), 'blue'),
      ),
    ),
  ));
  input.focus();
}

window.addEventListener('onjoue:needcode', () => {
  if (location.hash.startsWith('#/acces')) return;
  try {
    sessionStorage.setItem('onjoue.after', location.hash || '#/');
  } catch {
    /* ignore */
  }
  location.hash = '#/acces';
});

// ---------- routeur ----------

const routes = [
  [/^#?\/?$/, () => home(root)],
  [/^#\/nouvelle$/, () => newParty(root)],
  [/^#\/partie\/([\w-]+)$/, (m) => hostParty(root, m[1])],
  [/^#\/rejoindre(?:\/(\w+))?$/, (m) => joinScreen(root, m[1])],
  [/^#\/telephone$/, () => phoneScreen(root)],
  [/^#\/capsule(?:\/(demo))?$/, (m) => capsuleScreen(root, m[1] === 'demo')],
  [/^#\/acces$/, () => accessScreen(root)],
];

let cleanup = null;
function route() {
  cleanup?.();
  cleanup = null;
  document.querySelectorAll('.modal-back').forEach((m) => m.remove());
  window.scrollTo(0, 0);
  const hash = location.hash || '#/';
  for (const [re, fn] of routes) {
    const m = re.exec(hash);
    if (m) {
      cleanup = fn(m) ?? null;
      return;
    }
  }
  location.hash = '#/';
}

window.addEventListener('hashchange', route);
route();
