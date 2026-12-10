import { HttpError, GameError, uid, partyCode, AGES } from './util.js';
import { GAMES, gameById } from './games/index.js';
import { transaction } from './db.js';

const FAMILY_ID = 1;
const DEMO_PLAYERS = [
  { name: 'Léa', age: 'enfant' },
  { name: 'Noé', age: 'ado' },
  { name: 'Maman', age: 'adulte' },
  { name: 'Papa', age: 'adulte' },
];

function cleanName(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 20);
}

function cleanPlayers(list, previous = []) {
  if (!Array.isArray(list) || list.length < 2) throw new HttpError(400, 'Il faut au moins 2 joueurs.');
  if (list.length > 12) throw new HttpError(400, '12 joueurs maximum.');
  const seen = new Set();
  const prevById = new Map(previous.map((p) => [p.id, p]));
  return list.map((p) => {
    const name = cleanName(p?.name);
    if (!name) throw new HttpError(400, 'Chaque joueur a besoin d’un prénom.');
    const key = name.toLocaleLowerCase('fr');
    if (seen.has(key)) throw new HttpError(400, `Deux joueurs s’appellent « ${name} ». Ajoutez une initiale !`);
    seen.add(key);
    if (!AGES.includes(p.age)) throw new HttpError(400, `Choisis Enfant, Ado ou Adulte pour ${name}.`);
    const prev = prevById.get(p.id);
    return { id: prev ? prev.id : uid(8), name, age: p.age, device: prev?.device ?? 'tablet' };
  });
}

function defaultPartyName(ts) {
  const d = new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  return `Soirée du ${d}`;
}

export function createPartyService({ db, now = () => Date.now(), rng = Math.random }) {
  /** partyId -> Set<{ viewer: 'host' | playerId, token?, send(event, data) }> */
  const conns = new Map();

  const q = {
    insert: db.prepare('INSERT INTO parties (id, family_id, code, is_demo, status, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT data FROM parties WHERE id = ?'),
    byCode: db.prepare('SELECT data FROM parties WHERE code = ?'),
    codeTaken: db.prepare('SELECT 1 FROM parties WHERE code = ?'),
    update: db.prepare('UPDATE parties SET status = ?, data = ?, updated_at = ? WHERE id = ?'),
    list: db.prepare('SELECT data, updated_at FROM parties WHERE family_id = ? ORDER BY updated_at DESC LIMIT 30'),
    delete: db.prepare('DELETE FROM parties WHERE id = ?'),
    scores: db.prepare('SELECT run_id, game_id, player_id, points, reason FROM score_events WHERE party_id = ? ORDER BY id'),
    addScore: db.prepare('INSERT INTO score_events (party_id, run_id, game_id, player_id, points, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    device: db.prepare('SELECT party_id, player_id FROM devices WHERE token = ?'),
    addDevice: db.prepare('INSERT INTO devices (token, party_id, player_id, created_at) VALUES (?, ?, ?, ?)'),
    playerTokens: db.prepare('SELECT token FROM devices WHERE party_id = ? AND player_id = ?'),
    dropPlayerDevices: db.prepare('DELETE FROM devices WHERE party_id = ? AND player_id = ?'),
  };

  // ---------- chargement / sauvegarde ----------

  function load(id) {
    const row = q.get.get(id);
    if (!row) throw new HttpError(404, 'Partie introuvable.');
    return JSON.parse(row.data);
  }

  function save(party, awards = null) {
    transaction(db, () => {
      q.update.run(party.status, JSON.stringify(party), now(), party.id);
      if (awards) {
        for (const a of awards) {
          q.addScore.run(party.id, party.run.id, party.run.gameId, a.playerId, a.points, a.reason, now());
        }
      }
    });
    broadcast(party);
  }

  // ---------- scores (génériques, indépendants des jeux) ----------

  function scoreSummary(party) {
    const totals = Object.fromEntries(party.players.map((p) => [p.id, 0]));
    const runs = new Map(
      party.history.map((h) => [h.runId, { runId: h.runId, gameId: h.gameId, finishedAt: h.finishedAt, points: {}, details: [] }]),
    );
    for (const r of q.scores.all(party.id)) {
      totals[r.player_id] = (totals[r.player_id] ?? 0) + r.points;
      const run = runs.get(r.run_id);
      if (run) {
        run.points[r.player_id] = (run.points[r.player_id] ?? 0) + r.points;
        run.details.push({ playerId: r.player_id, points: r.points, reason: r.reason });
      }
    }
    return { totals, runs: [...runs.values()] };
  }

  function validateAwards(party, list) {
    if (!Array.isArray(list)) throw new Error('finish() attend une liste');
    const ids = new Set(party.players.map((p) => p.id));
    return list.map((a) => {
      if (!ids.has(a.playerId)) throw new Error(`Joueur inconnu dans les points : ${a.playerId}`);
      if (!Number.isInteger(a.points) || a.points < 1 || a.points > 100) throw new Error(`Points invalides : ${a.points}`);
      return { playerId: a.playerId, points: a.points, reason: String(a.reason ?? '') };
    });
  }

  // ---------- vues ----------

  function onlinePlayers(partyId) {
    const set = new Set();
    for (const c of conns.get(partyId) ?? []) if (c.viewer !== 'host') set.add(c.viewer);
    return set;
  }

  function gameCtx(party, viewer) {
    const byId = new Map(party.players.map((p) => [p.id, p]));
    // L'hôte (la tablette) voit les secrets des joueurs qui jouent sur la tablette,
    // jamais ceux des joueurs qui ont rejoint avec leur téléphone.
    const canSee = (pid) => viewer === pid || (viewer === 'host' && byId.has(pid) && byId.get(pid).device !== 'phone');
    return { viewer, players: party.players, player: (id) => byId.get(id), canSee, canActFor: canSee, now: now(), rng };
  }

  function runView(party, viewer) {
    if (!party.run) return null;
    const game = gameById[party.run.gameId];
    return {
      id: party.run.id,
      gameId: party.run.gameId,
      finished: party.run.finished,
      view: game.view(party.run.state, gameCtx(party, viewer)),
    };
  }

  function hostView(party) {
    const online = onlinePlayers(party.id);
    return {
      id: party.id,
      code: party.code,
      name: party.name,
      isDemo: party.isDemo,
      status: party.status,
      screen: party.screen,
      plan: party.plan,
      players: party.players.map((p) => ({ ...p, online: online.has(p.id) })),
      run: runView(party, 'host'),
      scores: scoreSummary(party),
      serverNow: now(),
    };
  }

  function playerView(party, playerId) {
    const me = party.players.find((p) => p.id === playerId);
    const scores = scoreSummary(party);
    return {
      id: party.id,
      code: party.code,
      name: party.name,
      status: party.status,
      screen: party.screen,
      plan: party.plan,
      me,
      players: party.players.map(({ id, name, age }) => ({ id, name, age })),
      run: runView(party, playerId),
      scores: { totals: scores.totals, runs: scores.runs.map(({ runId, gameId, points }) => ({ runId, gameId, points })) },
      serverNow: now(),
    };
  }

  // ---------- temps réel (Server-Sent Events) ----------

  function broadcast(party) {
    for (const c of conns.get(party.id) ?? []) {
      try {
        c.send('state', c.viewer === 'host' ? hostView(party) : playerView(party, c.viewer));
      } catch {
        /* connexion fermée : nettoyée par close() */
      }
    }
  }

  function subscribe(partyId, viewer, send, token = null) {
    if (!conns.has(partyId)) conns.set(partyId, new Set());
    const conn = { viewer, send, token };
    const set = conns.get(partyId);
    const wasOnline = viewer !== 'host' && onlinePlayers(partyId).has(viewer);
    set.add(conn);
    const party = load(partyId);
    send('state', viewer === 'host' ? hostView(party) : playerView(party, viewer));
    if (viewer !== 'host' && !wasOnline) broadcast(party);
    return () => {
      set.delete(conn);
      if (!set.size) conns.delete(partyId);
      if (viewer !== 'host') {
        try {
          broadcast(load(partyId));
        } catch {
          /* partie supprimée */
        }
      }
    };
  }

  function revokeTokens(partyId, tokens) {
    for (const c of conns.get(partyId) ?? []) {
      if (c.token && tokens.includes(c.token)) {
        try {
          c.send('revoked', {});
        } catch {
          /* ignore */
        }
      }
    }
  }

  // ---------- déroulé d'une partie ----------

  function startRun(party, gameId) {
    const game = gameById[gameId];
    if (!game) throw new HttpError(400, 'Jeu inconnu.');
    if (party.players.length < game.minPlayers) throw new GameError(`Il faut au moins ${game.minPlayers} joueurs.`);
    party.run = {
      id: uid(10),
      gameId,
      state: game.setup({ players: structuredClone(party.players), rng, now: now() }),
      finished: false,
      startedAt: now(),
    };
    party.screen = 'game';
    party.status = 'playing';
  }

  function gameAction(party, actor, action) {
    const run = party.run;
    if (!run || party.screen !== 'game') throw new GameError('Aucun jeu en cours.');
    if (run.finished) throw new GameError('Ce jeu est terminé.');
    const game = gameById[run.gameId];
    let awards = null;
    const ctx = {
      ...gameCtx(party, actor),
      isHost: actor === 'host',
      requireHost() {
        if (actor !== 'host') throw new GameError('C’est la tablette qui s’en occupe.');
      },
      finish(list) {
        if (awards) throw new Error('finish() appelé deux fois');
        awards = validateAwards(party, list);
      },
    };
    const state = structuredClone(run.state);
    game.act(state, action && typeof action === 'object' ? action : {}, ctx);
    run.state = state;
    if (awards) {
      run.finished = true;
      party.history.push({ runId: run.id, gameId: run.gameId, finishedAt: now() });
    }
    return awards;
  }

  function hostCommand(id, cmd = {}) {
    const party = load(id);
    let awards = null;
    switch (cmd.type) {
      case 'start': {
        if (party.run && !party.run.finished) throw new GameError('Un jeu est déjà en cours.');
        const games = Array.isArray(cmd.games) ? cmd.games : [];
        if (games.some((g) => !gameById[g])) throw new HttpError(400, 'Jeu inconnu.');
        if (cmd.kind === 'single') {
          if (games.length !== 1) throw new HttpError(400, 'Choisis un jeu.');
        } else if (cmd.kind === 'soiree') {
          if (games.length !== 3 || new Set(games).size !== 3) throw new HttpError(400, 'Une soirée, c’est 3 jeux différents.');
        } else throw new HttpError(400, 'Type de partie inconnu.');
        party.plan = { kind: cmd.kind, games, index: 0, startRunIndex: party.history.length };
        startRun(party, games[0]);
        break;
      }
      case 'game':
        awards = gameAction(party, 'host', cmd.action);
        break;
      case 'showScores':
        if (!party.run?.finished) throw new GameError('Le jeu n’est pas fini.');
        party.screen = 'scores';
        break;
      case 'next':
        if (!party.run?.finished || party.plan?.kind !== 'soiree' || party.plan.index >= party.plan.games.length - 1)
          throw new GameError('Pas de jeu suivant.');
        party.plan.index += 1;
        startRun(party, party.plan.games[party.plan.index]);
        break;
      case 'replay':
        if (!party.run?.finished) throw new GameError('Le jeu n’est pas fini.');
        party.plan = { kind: 'single', games: [party.run.gameId], index: 0, startRunIndex: party.history.length };
        startRun(party, party.run.gameId);
        break;
      case 'menu':
        // Quitter un jeu non terminé l'annule sans attribuer de points.
        party.run = null;
        party.plan = null;
        party.screen = 'menu';
        party.status = 'playing';
        break;
      case 'recap':
        party.run = null;
        party.screen = 'recap';
        party.status = 'finished';
        break;
      case 'players': {
        if (party.run && !party.run.finished) throw new GameError('Termine d’abord le jeu en cours.');
        const next = cleanPlayers(cmd.players, party.players);
        const scored = new Set(q.scores.all(party.id).map((r) => r.player_id));
        for (const p of party.players) {
          if (!next.some((n) => n.id === p.id) && scored.has(p.id))
            throw new GameError(`${p.name} a déjà des points : on ne peut pas le retirer.`);
        }
        party.players = next;
        break;
      }
      case 'useTablet': {
        const p = party.players.find((x) => x.id === cmd.playerId);
        if (!p) throw new HttpError(400, 'Joueur inconnu.');
        const tokens = q.playerTokens.all(party.id, p.id).map((r) => r.token);
        q.dropPlayerDevices.run(party.id, p.id);
        p.device = 'tablet';
        revokeTokens(party.id, tokens);
        break;
      }
      default:
        throw new HttpError(400, 'Commande inconnue.');
    }
    save(party, awards);
    return hostView(party);
  }

  // ---------- API publique du service ----------

  return {
    create({ players, name, demo = false }) {
      const ts = now();
      const list = demo ? cleanPlayers(DEMO_PLAYERS) : cleanPlayers(players);
      let code;
      do code = partyCode(rng);
      while (q.codeTaken.get(code));
      const party = {
        id: uid(10),
        code,
        name: demo ? 'Partie démo' : cleanName(name) || defaultPartyName(ts),
        isDemo: Boolean(demo),
        status: 'lobby',
        screen: 'menu',
        players: list,
        plan: null,
        run: null,
        history: [],
        createdAt: ts,
      };
      q.insert.run(party.id, FAMILY_ID, party.code, demo ? 1 : 0, party.status, JSON.stringify(party), ts, ts);
      return hostView(party);
    },

    list() {
      return q.list.all(FAMILY_ID).map((row) => {
        const p = JSON.parse(row.data);
        return {
          id: p.id,
          name: p.name,
          code: p.code,
          isDemo: p.isDemo,
          status: p.status,
          players: p.players.map((x) => x.name),
          currentGame: p.run && !p.run.finished ? p.run.gameId : null,
          updatedAt: row.updated_at,
        };
      });
    },

    get: (id) => hostView(load(id)),
    hostCommand,
    remove(id) {
      load(id);
      q.delete.run(id);
    },
    subscribeHost: (id, send) => subscribe(id, 'host', send),

    // --- téléphones ---
    lookupCode(code) {
      const row = q.byCode.get(String(code ?? '').trim().toUpperCase());
      if (!row) throw new HttpError(404, 'Aucune partie avec ce code.');
      const p = JSON.parse(row.data);
      return { partyId: p.id, name: p.name, players: p.players.map(({ id, name, age, device }) => ({ id, name, age, onPhone: device === 'phone' })) };
    },

    join(code, playerId) {
      const { partyId } = this.lookupCode(code);
      const party = load(partyId);
      const p = party.players.find((x) => x.id === playerId);
      if (!p) throw new HttpError(400, 'Choisis ton prénom dans la liste.');
      // Un seul téléphone par joueur : le précédent est déconnecté.
      const old = q.playerTokens.all(party.id, p.id).map((r) => r.token);
      q.dropPlayerDevices.run(party.id, p.id);
      revokeTokens(party.id, old);
      const token = uid(24);
      q.addDevice.run(token, party.id, p.id, now());
      p.device = 'phone';
      save(party);
      return { token, partyId: party.id, playerId: p.id };
    },

    device(token) {
      const row = q.device.get(String(token ?? ''));
      if (!row) throw new HttpError(401, 'Ce téléphone n’est plus relié à la partie.');
      return { partyId: row.party_id, playerId: row.player_id };
    },

    playerState(token) {
      const d = this.device(token);
      return playerView(load(d.partyId), d.playerId);
    },

    playerAction(token, action) {
      const d = this.device(token);
      const party = load(d.partyId);
      const awards = gameAction(party, d.playerId, action);
      save(party, awards);
      return playerView(party, d.playerId);
    },

    leave(token) {
      const d = this.device(token);
      const party = load(d.partyId);
      q.dropPlayerDevices.run(party.id, d.playerId);
      const p = party.players.find((x) => x.id === d.playerId);
      if (p) p.device = 'tablet';
      save(party);
    },

    subscribePlayer(token, send) {
      const d = this.device(token);
      return subscribe(d.partyId, d.playerId, send, token);
    },

    games: GAMES,
  };
}
