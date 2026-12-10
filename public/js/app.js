import { h, mount, btn, toast, ask, store, plural } from './ui.js';
import { api } from './api.js';
import { hostParty } from './host.js';
import { playersForm } from './players-form.js';
import { joinScreen, phoneScreen, PHONE_KEY } from './player.js';
import { capsuleScreen } from './capsule.js';

const root = document.getElementById('app');

// ---------- accueil ----------

/** « il y a 5 min », « hier », « le 3 décembre ». */
function since(ms) {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `il y a ${hours} h`;
  if (hours < 48) return 'hier';
  return `le ${new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
}

function home(root) {
  const phone = store.get(PHONE_KEY);
  const list = h('div.saved', null, h('p.muted', null, 'Chargement…'));
  const familyBar = h('div.topbar');
  mount(root, h('div.screen', null,
    familyBar,
    h('div.home-hero', null,
      h('div.logo', null, h('img.logo-icon', { src: 'logo.svg', alt: '' }), 'On joue ', h('span', null, '!')),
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

  api('GET', '/api/auth')
    .then(({ family }) => {
      if (!family) return;
      familyBar.replaceChildren(
        h('div.grow', null, h('div.topbar-title', null, `👨‍👩‍👧‍👦 ${family.name}`), h('div.topbar-sub', null, `Identifiant : ${family.login}`)),
        btn('Changer de famille', async () => {
          if (!(await ask(`Déconnecter « ${family.name} » de cet appareil ?`, { yes: 'Déconnecter', detail: 'Les parties restent sauvegardées dans votre compte famille.' }))) return;
          await api('POST', '/api/auth/logout').catch(() => {});
          location.hash = '#/famille';
        }, 'small'),
      );
    })
    .catch(() => {});

  api('GET', '/api/parties')
    .then((parties) => {
      if (!parties.length) return list.replaceChildren(h('p.muted', null, 'Aucune partie pour l’instant. Elles sont sauvegardées automatiquement.'));
      list.replaceChildren(...parties.map((p) => {
        const status = p.status === 'finished' ? ['Terminée', ''] : p.currentGame ? ['Jeu en cours', 'ok'] : ['En pause', 'blue'];
        return h('div.saved-item', null,
          h('button.saved-main', { type: 'button', onclick: () => (location.hash = `#/partie/${p.id}`), 'aria-label': `Reprendre ${p.name}` },
            h('span.saved-icon', { 'aria-hidden': 'true' }, p.isDemo ? '✨' : '🎲'),
            h('span.saved-text', null,
              h('b', null, p.name),
              h('small', null, `${p.players.join(', ')}`),
              h('span.saved-meta', null, h('span.badge', { class: status[1] }, status[0]), h('small', null, since(p.updatedAt))),
            ),
            h('span.saved-go', { 'aria-hidden': 'true' }, '›'),
          ),
          h('button.saved-del', {
            type: 'button',
            'aria-label': `Supprimer ${p.name}`,
            title: 'Supprimer',
            onclick: async () => {
              if (!(await ask(`Supprimer « ${p.name} » ?`, { yes: 'Supprimer', yesCls: 'red', detail: 'Les scores de cette partie seront effacés.' }))) return;
              try {
                await api('DELETE', `/api/parties/${p.id}`);
                home(root);
              } catch (e) {
                toast(e.message, 'error');
              }
            },
          }, '🗑️'),
        );
      }));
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

// ---------- famille (compte) ----------

function familyScreen(root) {
  const state = { mode: 'login', name: '', login: '', code: '', code2: '', signupCode: '', needSignupCode: false };
  const goBack = () => {
    let next = '#/';
    try {
      next = sessionStorage.getItem('onjoue.after') || '#/';
      sessionStorage.removeItem('onjoue.after');
    } catch {
      /* ignore */
    }
    location.hash = next === '#/famille' ? '#/' : next;
  };
  const field = (key, props) => h('input.input', { value: state[key], oninput: (e) => (state[key] = e.target.value), ...props });

  async function submit() {
    try {
      if (state.mode === 'login') {
        await api('POST', '/api/auth/login', { login: state.login, code: state.code });
      } else {
        if (state.code !== state.code2) return toast('Les deux codes secrets ne sont pas identiques.', 'error');
        await api('POST', '/api/auth/signup', { name: state.name, login: state.login, code: state.code, signupCode: state.signupCode });
        toast(`Bienvenue, ${state.name.trim()} ! 🎉`);
      }
      goBack();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function render() {
    const login = state.mode === 'login';
    const onEnter = (e) => e.key === 'Enter' && submit();
    mount(root, h('div.screen', null,
      h('div.stage', null,
        h('div.logo', null, h('img.logo-icon', { src: 'logo.svg', alt: '' }), 'On joue ', h('span', null, '!')),
        h('div.seg', { role: 'tablist', style: { maxWidth: '520px' } },
          h('button', { type: 'button', class: login ? 'on' : '', onclick: () => ((state.mode = 'login'), render()) }, '🔑 J’ai déjà ma famille'),
          h('button', { type: 'button', class: login ? '' : 'on', onclick: () => ((state.mode = 'signup'), render()) }, '✨ Créer ma famille'),
        ),
        h('div.card.col', { style: { width: '100%', maxWidth: '520px' } },
          login
            ? [
                h('h2', null, 'Connexion de la famille'),
                field('login', { placeholder: 'Identifiant de la famille', autocomplete: 'username', autocapitalize: 'none', onkeydown: onEnter }),
                field('code', { type: 'password', placeholder: 'Code secret', autocomplete: 'current-password', onkeydown: onEnter }),
              ]
            : [
                h('h2', null, 'Nouvelle famille'),
                h('p.muted.small', null, 'Un seul compte pour toute la famille : les enfants n’ont rien à créer. Vos parties et votre capsule ne sont visibles que par vous.'),
                field('name', { placeholder: 'Nom affiché (ex. : Les Martin)', maxlength: 40 }),
                field('login', { placeholder: 'Identifiant (ex. : martin)', maxlength: 30, autocomplete: 'username', autocapitalize: 'none' }),
                h('p.small.muted', null, '3 à 30 caractères : lettres sans accent, chiffres ou tirets.'),
                field('code', { type: 'password', placeholder: 'Code secret (6 caractères minimum)', autocomplete: 'new-password' }),
                field('code2', { type: 'password', placeholder: 'Code secret, encore une fois', autocomplete: 'new-password', onkeydown: onEnter }),
                state.needSignupCode ? field('signupCode', { placeholder: 'Code d’inscription (donné par l’administrateur)' }) : null,
              ],
          btn(login ? 'Entrer ➜' : 'Créer ma famille ➜', submit, 'primary big block'),
        ),
        h('div.card.col', { style: { maxWidth: '520px', textAlign: 'center' } },
          h('b', null, '📱 Tu veux juste jouer sur ton téléphone ?'),
          h('p.muted', null, 'Pas besoin de compte : le code de la partie affiché sur la tablette suffit.'),
          btn('Rejoindre une partie', () => (location.hash = '#/rejoindre'), 'blue'),
        ),
      ),
    ));
  }
  render();
  api('GET', '/api/auth')
    .then((a) => {
      if (a.family) return goBack();
      if (a.signupCodeRequired) {
        state.needSignupCode = true;
        render();
      }
    })
    .catch(() => {});
}

window.addEventListener('onjoue:needfamily', () => {
  if (location.hash.startsWith('#/famille')) return;
  try {
    sessionStorage.setItem('onjoue.after', location.hash || '#/');
  } catch {
    /* ignore */
  }
  location.hash = '#/famille';
});

// ---------- routeur ----------

const routes = [
  [/^#?\/?$/, () => home(root)],
  [/^#\/nouvelle$/, () => newParty(root)],
  [/^#\/partie\/([\w-]+)$/, (m) => hostParty(root, m[1])],
  [/^#\/rejoindre(?:\/(\w+))?$/, (m) => joinScreen(root, m[1])],
  [/^#\/telephone$/, () => phoneScreen(root)],
  [/^#\/capsule(?:\/(demo))?$/, (m) => capsuleScreen(root, m[1] === 'demo')],
  [/^#\/famille$/, () => familyScreen(root)],
];

let cleanup = null;
function route() {
  window.__onjoueDemarre = true; // l'appli a bien démarré (voir le diagnostic dans index.html)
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
