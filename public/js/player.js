import { h, mount, btn, nextBtn, toast, ask, avatar, AGE, store, vibrate, pts, registerPlayers, loadingScreen, crashScreen } from './ui.js';
import { api, poll, serverClock, loadGames } from './api.js';
import { SCREENS } from './games/index.js';
import { ranking } from './host.js';

export const PHONE_KEY = 'onjoue.phone';

// ---------- rejoindre une partie ----------

export function joinScreen(root, presetCode) {
  let found = null;
  const input = h('input.input.code', { value: presetCode ?? '', maxlength: 4, placeholder: 'ABCD', autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'Code de la partie' });

  async function lookup() {
    try {
      found = await api('GET', `/api/join/${encodeURIComponent(input.value.trim().toUpperCase())}`);
      registerPlayers(found.players);
      render();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function pick(p) {
    if (p.onPhone && !(await ask(`${p.name} est déjà relié à un téléphone.`, { yes: 'C’est moi, je reprends', detail: 'L’autre téléphone sera déconnecté.' }))) return;
    try {
      const res = await api('POST', '/api/join', { code: input.value.trim().toUpperCase(), playerId: p.id });
      store.set(PHONE_KEY, { ...res, name: p.name, partyName: found.name });
      location.hash = '#/telephone';
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function render() {
    mount(root, h('div.screen', null,
      h('div.topbar', null, btn('←', () => (location.hash = '#/'), 'icon', { 'aria-label': 'Retour' }), h('div.topbar-title', null, 'Rejoindre une partie')),
      found
        ? h('div.stage', null,
            h('div.title', null, found.name),
            h('p.lead', null, 'Qui es-tu ?'),
            h('div.actions.stack', null, found.players.map((p) =>
              btn([avatar(p), h('span', null, p.name), h('span.badge', null, AGE[p.age].emoji), p.onPhone ? h('span.badge.blue', null, '📱') : null], () => pick(p), 'block'))),
            btn('Ce n’est pas la bonne partie', () => ((found = null), render()), 'ghost'),
          )
        : h('div.stage', null,
            h('div.emoji-xl', null, '📱'),
            h('div.title', null, 'Tape le code affiché sur la tablette'),
            input,
            nextBtn('Valider ➜', lookup),
            h('p.muted', null, 'Pas de compte, pas d’inscription : il suffit du code.'),
          ),
    ));
    if (!found) {
      input.addEventListener('keydown', (e) => e.key === 'Enter' && lookup());
      input.focus();
    }
  }
  render();
  if (presetCode) lookup();
}

// ---------- jeu sur le téléphone ----------

export function phoneScreen(root) {
  const saved = store.get(PHONE_KEY);
  if (!saved?.token) {
    location.hash = '#/rejoindre';
    return null;
  }
  let party = null;
  let games = null;
  let timers = [];
  let lastKey = '';
  let lastTurnKey = '';
  let online = true;
  const locals = new Map();
  let poller = null;

  const forget = (message) => {
    store.set(PHONE_KEY, null);
    toast(message, 'error');
    location.hash = '#/rejoindre';
  };

  async function act(action) {
    try {
      const p = await api('POST', '/api/me/action', { token: saved.token, action });
      receive(p, true);
      poller?.setHash(p.h);
      return true;
    } catch (e) {
      if (e.status === 401) forget(e.message);
      else toast(e.message, 'error');
      return false;
    }
  }

  function receive(p, force = false) {
    serverClock.sync(p.serverNow);
    const key = JSON.stringify({ ...p, serverNow: 0, h: 0 });
    if (!force && key === lastKey) return;
    lastKey = key;
    party = p;
    registerPlayers(p.players);
    // Petite vibration quand c'est au tour de ce téléphone.
    const turnKey = p.run ? `${p.run.id}-${JSON.stringify(p.run.view.turn?.authorId === p.me.id ? p.run.view.turn.index : p.run.view.phase)}` : '';
    if (turnKey !== lastTurnKey && p.run?.view.turn?.authorId === p.me.id) vibrate(200);
    lastTurnKey = turnKey;
    render();
  }

  function render() {
    timers.forEach(clearInterval);
    timers = [];
    if (!party || !games) {
      return mount(root, loadingScreen({
        since: loadingSince,
        error: lastError,
        actions: [btn('Rejoindre à nouveau', () => forget('Rejoins la partie avec son code.'), '')],
      }));
    }
    try {
      renderGame();
    } catch (err) {
      mount(root, h('div.screen', null, crashScreen(err)));
    }
  }

  function renderGame() {
    const me = party.me;
    if (!me) throw new Error('Ton prénom n’est plus dans cette partie : rejoins-la à nouveau.');
    const header = h('div.topbar', null,
      avatar(me),
      h('div.grow', null, h('div.topbar-title', null, `Salut ${me.name} !`), h('div.topbar-sub', null, `${party.name} · ${pts(party.scores.totals[me.id] ?? 0)}`)),
      btn('Quitter', async () => {
        if (!(await ask('Quitter la partie sur ce téléphone ?', { yes: 'Quitter', detail: 'Tu pourras continuer sur la tablette.' }))) return;
        await api('POST', '/api/me/leave', { token: saved.token }).catch(() => {});
        store.set(PHONE_KEY, null);
        location.hash = '#/';
      }, 'small'),
    );
    let body;
    if (party.screen === 'game' && party.run) {
      const local = locals.get(party.run.id) ?? locals.set(party.run.id, {}).get(party.run.id);
      const ctx = {
        isHost: false,
        party,
        me,
        view: party.run.view,
        local,
        players: party.players,
        player: (id) => party.players.find((p) => p.id === id),
        act,
        rerender: render,
        interval: (fn, ms) => timers.push(setInterval(fn, ms)),
      };
      const meta = games[party.run.gameId];
      if (!SCREENS[party.run.gameId] || !meta) throw new Error('Ce téléphone a une ancienne version de l’appli : recharge la page.');
      body = [h('p.muted', { style: { textAlign: 'center' } }, `${meta.emoji} ${meta.name}`), SCREENS[party.run.gameId].player(ctx)];
    } else if (party.screen === 'scores' || party.screen === 'recap') {
      const rows = ranking(party.players, party.scores.totals);
      const mine = rows.find((r) => r.player.id === me.id);
      body = h('div.stage.top', null,
        h('div.title', null, party.screen === 'recap' ? (mine.rank === 1 && mine.total > 0 ? '🏆 Tu as gagné !' : 'Fin de la partie !') : 'Scores'),
        h('div.score-list', null, rows.map((r) => h('div.score-row', null, h('span.rank', null, r.rank), avatar(r.player), h('b', null, r.player.name), h('span.total', null, r.total)))),
        h('p.lead', null, 'La suite se passe sur la tablette 👀'),
      );
    } else {
      body = h('div.stage', null,
        h('div.emoji-xl', null, '✅'),
        h('div.title', null, 'Tu es connecté·e !'),
        h('p.lead', null, 'Garde ton téléphone près de toi : il servira pour les missions secrètes et les réponses privées.'),
      );
    }
    mount(root, h('div.screen', null, online ? null : h('div.offline', null, 'Connexion perdue… reconnexion en cours'), header, body));
  }

  const loadingSince = performance.now();
  let lastError = '';
  render();
  // La liste des jeux est réessayée tant qu'elle n'arrive pas (un échec passager ne bloque plus l'écran).
  const loadAllGames = () => loadGames().then((g) => ((games = g), render())).catch((e) => {
    lastError = e.message;
    setTimeout(loadAllGames, 2000);
  });
  loadAllGames();
  const waiting = setInterval(() => (party && games ? clearInterval(waiting) : render()), 2000);
  // Chaque interrogation signale aussi au serveur que ce téléphone est connecté.
  poller = poll(`/api/me?token=${encodeURIComponent(saved.token)}`, {
    onState: receive,
    onFatal: (e) => forget(e.status === 401 ? 'Ce téléphone a été déconnecté de la partie.' : e.message),
    onError: (e) => (lastError = e.message),
    onStatus: (ok) => {
      if (ok !== online) {
        online = ok;
        render();
      }
    },
  });
  return () => {
    poller.stop();
    clearInterval(waiting);
    timers.forEach(clearInterval);
  };
}
