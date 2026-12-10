import { h, mount, btn, nextBtn, toast, ask, show, avatar, registerPlayers, loadingScreen, crashScreen, AGE, AGE_ORDER, youngest, names, pts, passScreen, phoneWait, plural } from './ui.js';
import { api, poll, serverClock, loadGames } from './api.js';
import { SCREENS } from './games/index.js';
import { playersForm } from './players-form.js';

/** Classement avec ex æquo : même total = même rang. */
export function ranking(players, totals) {
  const sorted = [...players].sort((a, b) => (totals[b.id] ?? 0) - (totals[a.id] ?? 0));
  return sorted.map((p) => ({ player: p, total: totals[p.id] ?? 0, rank: 1 + sorted.filter((q) => (totals[q.id] ?? 0) > (totals[p.id] ?? 0)).length }));
}

export function hostParty(root, partyId) {
  let party = null;
  let games = null;
  let lastKey = '';
  let timers = [];
  let online = true;
  const locals = new Map(); // état local d'écran, par jeu lancé
  const ui = { sub: null, picks: [] }; // sous-écrans du menu
  let poller = null;

  const localFor = (runId) => {
    if (!locals.has(runId)) locals.set(runId, { unlocked: new Set() });
    return locals.get(runId);
  };

  async function command(cmd) {
    try {
      const p = await api('POST', `/api/parties/${partyId}/command`, cmd);
      receive(p, true);
      poller?.setHash(p.h);
      return true;
    } catch (e) {
      toast(e.message, 'error');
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
    render();
  }

  function render() {
    timers.forEach(clearInterval);
    timers = [];
    if (!party || !games) {
      return mount(root, loadingScreen({ since: loadingSince, error: lastError, actions: [btn('🏠 Accueil', () => (location.hash = '#/'), '')] }));
    }
    const screen = { menu: menuScreen, game: gameScreen, scores: scoresScreen, recap: recapScreen }[party.screen] ?? menuScreen;
    let content;
    try {
      content = screen();
    } catch (err) {
      content = [topbar(party.name, ''), crashScreen(err)];
    }
    mount(root, h('div.screen', null, online ? null : h('div.offline', null, 'Connexion perdue… reconnexion en cours'), content));
  }

  // ---------- éléments communs ----------

  function topbar(title, sub, extra = null) {
    return h('div.topbar', null,
      btn('🏠', () => (location.hash = '#/'), 'icon', { 'aria-label': 'Accueil' }),
      h('div.grow', null, h('div.topbar-title', null, title), sub ? h('div.topbar-sub', null, sub) : null),
      extra,
      btn(['📱 ', h('span.code-chip', null, party.code)], joinHelp, 'small', { 'aria-label': `Code de la partie : ${party.code}` }),
    );
  }

  function joinHelp() {
    const origin = location.origin;
    const local = /localhost|127\.0\.0\.1/.test(location.hostname);
    show('Rejoindre avec un téléphone', h('div.col', { style: { textAlign: 'left' } },
      h('p', null, '1. Sur le téléphone, ouvre ', h('b', null, local ? 'l’adresse réseau affichée au lancement du serveur' : origin)),
      h('p', null, '2. Touche « Rejoindre avec un code »'),
      h('p', null, '3. Tape le code ', h('b.code-chip', { style: { fontSize: '1.6rem' } }, party.code), ' et choisis ton prénom'),
      h('p.muted.small', null, 'Pas de compte à créer. Les téléphones servent surtout aux missions secrètes et aux réponses privées.'),
    ));
  }

  function playerPanel() {
    return h('div.card', null,
      h('h2', null, `👨‍👩‍👧‍👦 ${plural(party.players.length, 'joueur', 'joueurs')}`),
      party.players.map((p) => h('div.player-line', null,
        avatar(p),
        h('div.grow', null, h('div.name', null, p.name), h('span.badge', null, `${AGE[p.age].emoji} ${AGE[p.age].label}`)),
        p.device === 'phone'
          ? h('span.badge', { class: p.online ? 'ok' : 'warn' }, p.online ? '📱 connecté' : '📱 hors ligne')
          : h('span.badge', null, 'tablette'),
        p.device === 'phone' ? btn('↩︎', () => command({ type: 'useTablet', playerId: p.id }), 'small icon', { 'aria-label': `${p.name} joue sur la tablette` }) : null,
      )),
      h('div.row', { style: { marginTop: '12px' } },
        btn('✏️ Modifier les joueurs', () => ((ui.sub = 'players'), render()), 'small'),
        btn('📱 Relier des téléphones', joinHelp, 'small'),
      ),
    );
  }

  // ---------- menu ----------

  function gameCard(g, { onClick, order = null, selected = false }) {
    return btn([
      order ? h('span.order', null, order) : null,
      h('span.emoji', null, g.emoji),
      h('b', null, g.name),
      h('small', null, g.tagline),
      h('span.badge.pts', null, `🏅 ${g.pointsLabel}`),
    ], onClick, `game-card ${selected ? 'selected' : ''}`);
  }

  function menuScreen() {
    if (ui.sub === 'players') {
      return [
        topbar('Modifier les joueurs', party.name),
        h('div.stage.top', null, playersForm({
          initial: party.players,
          submitLabel: 'Enregistrer ✅',
          onCancel: () => ((ui.sub = null), render()),
          onSubmit: async (players) => {
            if (await command({ type: 'players', players })) {
              ui.sub = null;
              render();
            }
          },
        })),
      ];
    }
    if (ui.sub === 'one') {
      return [
        topbar('Jouer à un jeu', party.name, btn('← Retour', () => ((ui.sub = null), render()), 'small')),
        h('div.stage.top', null,
          h('div.title', null, 'À quoi on joue ?'),
          h('div.game-grid', null, Object.values(games).map((g) => gameCard(g, { onClick: () => command({ type: 'start', kind: 'single', games: [g.id] }) }))),
        ),
      ];
    }
    if (ui.sub === 'soiree') {
      const picks = ui.picks;
      return [
        topbar('Soirée de 3 jeux', party.name, btn('← Retour', () => ((ui.sub = null), render()), 'small')),
        h('div.stage.top', null,
          h('div.title', null, 'Choisis 3 jeux, dans l’ordre'),
          h('div.game-grid', null, Object.values(games).map((g) => {
            const i = picks.indexOf(g.id);
            return gameCard(g, {
              order: i >= 0 ? i + 1 : null,
              selected: i >= 0,
              onClick: () => {
                if (i >= 0) picks.splice(i, 1);
                else if (picks.length < 3) picks.push(g.id);
                else return toast('3 jeux maximum : retire-en un d’abord.', 'error');
                render();
              },
            });
          })),
          h('div.actions', null,
            btn('🎲 Au hasard', () => {
              ui.picks = Object.keys(games).sort(() => Math.random() - 0.5).slice(0, 3);
              render();
            }, 'yellow'),
            nextBtn('Lancer la soirée 🎉', () => command({ type: 'start', kind: 'soiree', games: picks }), { disabled: picks.length !== 3, hint: `${picks.length}/3 jeux` }),
          ),
        ),
      ];
    }
    const hasPoints = party.scores.runs.length > 0;
    return [
      topbar(party.name, party.isDemo ? 'Mode démo' : 'Partie sauvegardée automatiquement'),
      h('div.split', null,
        h('div.col', null,
          h('div.title', null, hasPoints ? 'On continue ?' : 'Que fait-on ce soir ?'),
          btn([h('span.emoji', null, '🎯'), h('span', null, h('b', null, 'Jouer à un jeu'), h('small', null, 'Choisis un mini-jeu'))], () => ((ui.sub = 'one'), render()), 'primary menu-card'),
          btn([h('span.emoji', null, '🎉'), h('span', null, h('b', null, 'Lancer une soirée de 3 jeux'), h('small', null, 'Trois jeux à la suite, scores cumulés'))], () => {
            ui.sub = 'soiree';
            ui.picks = [];
            render();
          }, 'blue menu-card'),
          hasPoints ? btn([h('span.emoji', null, '🏆'), h('span', null, h('b', null, 'Voir le récapitulatif'), h('small', null, 'Classement de la partie'))], () => command({ type: 'recap' }), 'menu-card') : null,
        ),
        h('div.col', null, playerPanel(), hasPoints ? miniScores() : null),
      ),
    ];
  }

  function miniScores() {
    return h('div.card', null,
      h('h2', null, '🏅 Scores'),
      ranking(party.players, party.scores.totals).map((r) => h('div.player-line', null, h('b', null, r.rank), avatar(r.player, 'sm'), h('div.grow.name', null, r.player.name), h('b', null, pts(r.total)))),
    );
  }

  // ---------- jeu ----------

  function introScreen(meta, run) {
    const ages = AGE_ORDER.filter((a) => party.players.some((p) => p.age === a));
    const L = localFor(run.id);
    L.rulesAge ??= youngest(party.players);
    return h('div.stage', null,
      h('div.emoji-xl', null, meta.emoji),
      h('div.title', null, meta.name),
      ages.length > 1
        ? h('div.seg', { role: 'tablist' }, ages.map((a) => h('button', { type: 'button', class: L.rulesAge === a ? 'on' : '', onclick: () => ((L.rulesAge = a), render()) }, `${AGE[a].emoji} Règles ${AGE[a].label.toLowerCase()}`)))
        : null,
      h('ol.rules', null, meta.rules[L.rulesAge].map((r) => h('li', null, r))),
      h('span.badge', null, `🏅 ${meta.pointsLabel}`),
      nextBtn('C’est parti !', () => {
        sessionStorage.setItem(`intro-${run.id}`, '1');
        render();
      }),
    );
  }

  function gameScreen() {
    const run = party.run;
    const meta = games[run.gameId];
    const plan = party.plan;
    const sub = plan?.kind === 'soiree' ? `Soirée · jeu ${plan.index + 1} sur ${plan.games.length}` : meta.tagline;
    const quit = run.finished
      ? null
      : btn('✖ Quitter', async () => {
          if (await ask('Quitter ce jeu ?', { yes: 'Quitter', yesCls: 'red', detail: 'Les points de ce jeu ne seront pas comptés.' })) command({ type: 'menu' });
        }, 'small');
    let introSeen = false;
    try {
      introSeen = sessionStorage.getItem(`intro-${run.id}`) === '1';
    } catch {
      introSeen = true;
    }
    if (!introSeen && !run.finished) return [topbar(`${meta.emoji} ${meta.name}`, sub, quit), introScreen(meta, run)];

    const local = localFor(run.id);
    const ctx = {
      isHost: true,
      party,
      run,
      view: run.view,
      local,
      players: party.players,
      youngest: youngest(party.players),
      player: (id) => party.players.find((p) => p.id === id),
      act: (action) => command({ type: 'game', action }),
      rerender: render,
      interval: (fn, ms) => timers.push(setInterval(fn, ms)),
      lock: (key) => local.unlocked.delete(key),
      gate(pid, key, fn) {
        const p = ctx.player(pid);
        if (p.device === 'phone') {
          return phoneWait(p, async () => {
            if (await ask(`${p.name} continue sur la tablette ?`, { yes: 'Oui', detail: 'Son téléphone sera déconnecté de la partie.' }))
              command({ type: 'useTablet', playerId: p.id });
          });
        }
        if (local.unlocked.has(key)) return fn();
        return passScreen(p, () => {
          local.unlocked.add(key);
          render();
        });
      },
    };
    if (!SCREENS[run.gameId]) throw new Error('Cet appareil a une ancienne version de l’appli : recharge la page.');
    const body = SCREENS[run.gameId].host(ctx);
    return [
      topbar(`${meta.emoji} ${meta.name}`, sub, quit),
      body,
      run.finished ? h('div.actions', null, nextBtn('Voir les scores 🏅', () => command({ type: 'showScores' }), { hint: 'Jeu terminé' })) : null,
    ];
  }

  // ---------- scores ----------

  function scoresScreen() {
    const lastRun = party.scores.runs.at(-1);
    const meta = games[lastRun.gameId];
    const plan = party.plan;
    const rows = ranking(party.players, party.scores.totals);
    const max = Math.max(1, ...rows.map((r) => r.total));
    let actions;
    if (plan?.kind === 'soiree' && plan.index < plan.games.length - 1) {
      const next = games[plan.games[plan.index + 1]];
      actions = [nextBtn(`${next.emoji} ${next.name}`, () => command({ type: 'next' }), { hint: `Jeu suivant (${plan.index + 2}/3)` })];
    } else if (plan?.kind === 'soiree') {
      actions = [nextBtn('Voir le récapitulatif 🏆', () => command({ type: 'recap' }), { hint: 'Fin de la soirée' })];
    } else {
      actions = [
        btn('🔁 Rejouer', () => command({ type: 'replay' }), 'yellow'),
        btn('🎯 Autre jeu', () => {
          ui.sub = 'one';
          command({ type: 'menu' });
        }, 'blue'),
        nextBtn('Terminer : récapitulatif 🏆', () => command({ type: 'recap' }), { cls: 'primary' }),
      ];
    }
    return [
      topbar('Scores', plan?.kind === 'soiree' ? `Soirée · après le jeu ${plan.index + 1} sur 3` : party.name),
      h('div.stage.top', null,
        h('div.title', null, `${meta.emoji} Après « ${meta.name} »`),
        h('div.score-list', null, rows.map((r) => {
          const gain = lastRun.points[r.player.id] ?? 0;
          const reasons = lastRun.details.filter((d) => d.playerId === r.player.id).map((d) => d.reason);
          return h('div.score-row', null,
            h('span.rank', null, r.rank === 1 && r.total > 0 ? '👑' : r.rank),
            avatar(r.player),
            h('div', null,
              h('b', null, r.player.name), ' ',
              gain ? h('span.gain', null, `+${gain}`) : h('span.muted.small', null, '+0'),
              reasons.length ? h('div.small.muted', null, reasons.join(' · ')) : null,
              h('div.bar', null, h('i', { style: { width: `${(r.total / max) * 100}%` } })),
            ),
            h('span.total', null, r.total),
          );
        })),
        h('div.actions', null, actions),
      ),
    ];
  }

  function recapScreen() {
    const rows = ranking(party.players, party.scores.totals);
    const runs = party.scores.runs;
    const top = rows.filter((r) => r.rank === 1 && r.total > 0);
    const step = (rank, cls, medal) => {
      const who = rows.filter((r) => r.rank === rank);
      return h(`div.step.${cls}`, null,
        h('div.row.center', null, who.map((r) => avatar(r.player))),
        h('div.names', null, who.length ? names(who.map((r) => r.player.name)) : '—'),
        h('div.block', null, medal),
      );
    };
    return [
      topbar('Récapitulatif', party.name),
      h('div.stage.top', null,
        h('div.title', null, top.length ? `🏆 Bravo ${names(top.map((r) => r.player.name))} !` : 'Pas encore de points… on rejoue ?'),
        runs.length ? h('div.podium', null, step(2, 'p2', '🥈'), step(1, 'p1', '🥇'), step(3, 'p3', '🥉')) : null,
        runs.length
          ? h('div.table-wrap', null,
              h('table.recap', null,
                h('thead', null, h('tr', null, h('th', null, 'Joueur'), runs.map((r) => h('th', { title: games[r.gameId].name }, games[r.gameId].emoji)), h('th', null, 'Total'))),
                h('tbody', null, rows.map((r) => h('tr', null,
                  h('td', null, h('span.row', null, avatar(r.player, 'sm'), r.player.name)),
                  runs.map((run) => h('td', null, run.points[r.player.id] ?? 0)),
                  h('td.tot', null, r.total),
                ))),
              ),
            )
          : null,
        h('p.muted', null, runs.length ? `${plural(runs.length, 'jeu terminé', 'jeux terminés')} · ${runs.map((r) => games[r.gameId].name).join(', ')}` : ''),
        h('div.actions', null,
          btn('🏠 Accueil', () => (location.hash = '#/'), ''),
          nextBtn('On rejoue avec les mêmes joueurs', () => {
            ui.sub = null;
            return command({ type: 'menu' });
          }, { cls: 'primary' }),
        ),
      ),
    ];
  }

  // ---------- démarrage ----------

  const loadingSince = performance.now();
  let lastError = '';
  render();
  const loadAllGames = () => loadGames().then((g) => ((games = g), render())).catch((e) => {
    lastError = e.message;
    setTimeout(loadAllGames, 2000);
  });
  loadAllGames();
  const waiting = setInterval(() => (party && games ? clearInterval(waiting) : render()), 2000);
  poller = poll(`/api/parties/${partyId}`, {
    onState: receive,
    onFatal: (e) => {
      if (e.status === 404) {
        toast('Cette partie n’existe plus.', 'error');
        location.hash = '#/';
      }
    },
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
