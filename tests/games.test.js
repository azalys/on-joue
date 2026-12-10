import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp, newParty, game, FAMILY } from './helpers.js';
import { MISSIONS } from '../server/content/missions.js';

const ids = (v) => v.players.map((p) => p.id);

test('création : prénoms et âges obligatoires, pas de doublon', () => {
  const app = makeApp();
  assert.throws(() => app.parties.create({ players: [{ name: 'Léa', age: 'enfant' }] }), /au moins 2/);
  assert.throws(() => app.parties.create({ players: [{ name: 'Léa', age: 'enfant' }, { name: 'léa', age: 'ado' }] }), /Deux joueurs/);
  assert.throws(() => app.parties.create({ players: [{ name: 'Léa', age: 'enfant' }, { name: 'Tom', age: '12 ans' }] }), /Enfant, Ado ou Adulte/);
  const v = newParty(app);
  assert.equal(v.code.length, 4);
  assert.equal(v.screen, 'menu');
  assert.deepEqual(v.players.map((p) => p.age), ['enfant', 'ado', 'adulte']);
});

test('Mission secrète : mission adaptée à l’âge, 2 changements max, 2 points par réussite', () => {
  const app = makeApp();
  let v = newParty(app);
  const [lea, noe, maman] = ids(v);
  v = app.parties.hostCommand(v.id, { type: 'start', kind: 'single', games: ['mission'] });
  const secrets = v.run.view.secrets;
  assert.ok(MISSIONS.enfant.includes(secrets[lea].text));
  assert.ok(MISSIONS.ado.includes(secrets[noe].text));
  assert.ok(MISSIONS.adulte.includes(secrets[maman].text));

  v = game(app, v.id, { type: 'change', playerId: lea });
  v = game(app, v.id, { type: 'change', playerId: lea });
  assert.equal(v.run.view.secrets[lea].changesLeft, 0);
  assert.throws(() => game(app, v.id, { type: 'change', playerId: lea }), /Plus de changement/);
  assert.ok(MISSIONS.enfant.includes(v.run.view.secrets[lea].text));

  assert.throws(() => game(app, v.id, { type: 'startReveal' }), /pas encore sa mission/);
  for (const id of [lea, noe, maman]) v = game(app, v.id, { type: 'accept', playerId: id });
  assert.equal(v.run.view.phase, 'meal');
  v = game(app, v.id, { type: 'startReveal' });
  assert.equal(v.run.view.reveal.text, null, 'la mission reste cachée avant « Révéler »');
  v = game(app, v.id, { type: 'show' });
  assert.ok(v.run.view.reveal.text);
  v = game(app, v.id, { type: 'judge', success: true });
  v = game(app, v.id, { type: 'show' });
  v = game(app, v.id, { type: 'judge', success: false });
  v = game(app, v.id, { type: 'show' });
  v = game(app, v.id, { type: 'judge', success: true });
  assert.equal(v.run.finished, true);
  assert.deepEqual(v.scores.totals, { [lea]: 2, [noe]: 0, [maman]: 2 });
});

test('Mission secrète : la tablette ne reçoit pas la mission d’un joueur sur téléphone', () => {
  const app = makeApp();
  let v = newParty(app);
  const [lea, noe] = ids(v);
  const { token } = app.parties.join(v.code, noe);
  v = app.parties.hostCommand(v.id, { type: 'start', kind: 'single', games: ['mission'] });
  assert.ok(v.run.view.secrets[lea]);
  assert.equal(v.run.view.secrets[noe], undefined);
  assert.throws(() => game(app, v.id, { type: 'accept', playerId: noe }), /pas ta mission/);
  const pv = app.parties.playerState(token);
  assert.ok(pv.run.view.secrets[noe].text);
  assert.equal(pv.run.view.secrets[lea], undefined, 'un téléphone ne voit que sa propre mission');
  app.parties.playerAction(token, { type: 'accept', playerId: noe });
  assert.throws(() => app.parties.playerAction(token, { type: 'startReveal' }), /tablette/);
});

test('Le dessin qui déraille : chaque joueur ne voit que le wagon précédent, 1 point au wagon choisi', () => {
  const app = makeApp();
  let v = newParty(app);
  v = app.parties.hostCommand(v.id, { type: 'start', kind: 'single', games: ['dessin'] });
  const total = v.run.view.outline.length;
  assert.equal(total, 4, '3 joueurs : phrase + 3 contributions');
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const contents = [];
  for (let i = 0; i < total; i++) {
    const turn = v.run.view.turn;
    assert.equal(turn.index, i);
    if (i === 0) {
      assert.equal(turn.prev, null);
      assert.equal(turn.ideas.length, 3);
    } else {
      assert.deepEqual(turn.prev.content, contents[i - 1], 'seul le wagon précédent est visible');
      assert.equal(JSON.stringify(v.run.view).includes(contents[0]) && i > 1, false, 'la phrase de départ n’est plus envoyée');
    }
    const content = turn.kind === 'drawing' ? png + i : turn.kind === 'phrase' ? 'Un chat qui fait du skate' : `Description ${i}`;
    contents.push(content);
    v = game(app, v.id, { type: 'submit', playerId: turn.authorId, content });
  }
  assert.equal(v.run.view.phase, 'replay');
  assert.equal(v.run.view.slots.length, 1);
  assert.throws(() => game(app, v.id, { type: 'derail', slot: 2 }), /Regardez/);
  for (let i = 0; i < total; i++) v = game(app, v.id, { type: 'next' });
  assert.equal(v.run.view.phase, 'vote');
  assert.throws(() => game(app, v.id, { type: 'derail', slot: 0 }), /passage/);
  const author = v.run.view.slots[2].authorId;
  v = game(app, v.id, { type: 'derail', slot: 2 });
  assert.equal(v.scores.totals[author], 1);
  assert.equal(Object.values(v.scores.totals).reduce((a, b) => a + b), 1);
});

test('Le plateau disparu : 5 à 10 objets, le retireur ne marque pas, 1 point par bonne réponse', () => {
  const app = makeApp();
  let v = newParty(app);
  const [lea, noe, maman] = ids(v);
  v = app.parties.hostCommand(v.id, { type: 'start', kind: 'single', games: ['plateau'] });
  assert.equal(v.run.view.suggested.count, 5, 'un enfant joue : 5 objets conseillés');
  assert.throws(() => game(app, v.id, { type: 'configure', objects: ['a', 'b', 'c', 'd'] }), /entre 5 et 10/);
  assert.throws(() => game(app, v.id, { type: 'configure', objects: 'abcdefghijk'.split('') }), /entre 5 et 10/);
  v = game(app, v.id, { type: 'configure', objects: ['Clé', 'Tasse', 'Gomme', 'Pomme', 'Bouchon'], rounds: 2, observeSeconds: 30 });
  assert.equal(v.run.view.removerId, lea);
  v = game(app, v.id, { type: 'startObserve' });
  assert.equal(v.run.view.observeStartedAt, app.clock.t);
  v = game(app, v.id, { type: 'closeEyes' });
  v = game(app, v.id, { type: 'removed', index: 1 });
  assert.equal(v.run.view.removedIndex, null, 'la réponse reste cachée pendant les propositions');
  assert.throws(() => game(app, v.id, { type: 'guess', playerId: lea, index: 1 }), /retiré/);
  v = game(app, v.id, { type: 'guess', playerId: noe, index: 1 });
  v = game(app, v.id, { type: 'guess', playerId: maman, index: 3 });
  v = game(app, v.id, { type: 'revealAnswer' });
  assert.deepEqual(v.run.view.correct, [noe]);
  assert.throws(() => game(app, v.id, { type: 'toggleCorrect', playerId: lea }), /ne peut pas/);
  v = game(app, v.id, { type: 'validate' });
  assert.equal(v.run.view.phase, 'roundEnd');
  v = game(app, v.id, { type: 'nextRound' });
  assert.equal(v.run.view.removerId, noe, 'le retireur tourne');
  v = game(app, v.id, { type: 'startObserve' });
  v = game(app, v.id, { type: 'closeEyes' });
  v = game(app, v.id, { type: 'removed', index: 0 });
  v = game(app, v.id, { type: 'revealAnswer' });
  v = game(app, v.id, { type: 'toggleCorrect', playerId: lea });
  v = game(app, v.id, { type: 'toggleCorrect', playerId: maman });
  v = game(app, v.id, { type: 'validate' });
  assert.equal(v.run.finished, true);
  assert.deepEqual(v.scores.totals, { [lea]: 1, [noe]: 1, [maman]: 1 });
});

test('Trente secondes pile : écarts cachés jusqu’au dernier, ex æquo récompensés', () => {
  const app = makeApp();
  let v = newParty(app, [...FAMILY, { name: 'Papa', age: 'adulte' }]);
  const [lea, noe, maman, papa] = ids(v);
  v = app.parties.hostCommand(v.id, { type: 'start', kind: 'single', games: ['trente'] });
  v = game(app, v.id, { type: 'record', playerId: lea, ms: 29_000 });
  assert.equal(v.run.view.ranking, undefined);
  assert.throws(() => game(app, v.id, { type: 'record', playerId: lea, ms: 30_000 }), /déjà joué/);
  v = game(app, v.id, { type: 'record', playerId: noe, ms: 31_000 });
  v = game(app, v.id, { type: 'record', playerId: maman, ms: 35_000 });
  v = game(app, v.id, { type: 'record', playerId: papa, ms: 28_000 });
  assert.equal(v.run.view.phase, 'results');
  assert.deepEqual(new Set(v.run.view.winners), new Set([lea, noe]));
  assert.deepEqual(v.scores.totals, { [lea]: 2, [noe]: 2, [maman]: 0, [papa]: 0 });
  assert.equal(v.run.view.ranking[0].gapMs, 1000);
});

test('Soirée de 3 jeux : enchaînement, scores cumulés, récapitulatif', () => {
  const app = makeApp();
  let v = newParty(app);
  const [lea, noe, maman] = ids(v);
  assert.throws(() => app.parties.hostCommand(v.id, { type: 'start', kind: 'soiree', games: ['trente', 'trente', 'mission'] }), /3 jeux différents/);
  v = app.parties.hostCommand(v.id, { type: 'start', kind: 'soiree', games: ['trente', 'mission', 'dessin'] });
  for (const [id, ms] of [[lea, 30_050], [noe, 25_000], [maman, 33_000]]) v = game(app, v.id, { type: 'record', playerId: id, ms });
  v = app.parties.hostCommand(v.id, { type: 'showScores' });
  assert.equal(v.screen, 'scores');
  v = app.parties.hostCommand(v.id, { type: 'next' });
  assert.equal(v.run.gameId, 'mission');
  // Quitter puis reprendre n'est pas possible au milieu : on joue la mission jusqu'au bout.
  for (const id of [lea, noe, maman]) v = game(app, v.id, { type: 'accept', playerId: id });
  v = game(app, v.id, { type: 'startReveal' });
  for (const ok of [true, true, false]) {
    v = game(app, v.id, { type: 'show' });
    v = game(app, v.id, { type: 'judge', success: ok });
  }
  v = app.parties.hostCommand(v.id, { type: 'next' });
  assert.equal(v.run.gameId, 'dessin');
  assert.equal(v.plan.index, 2);
  assert.throws(() => app.parties.hostCommand(v.id, { type: 'next' }), /Pas de jeu suivant/);
  v = app.parties.hostCommand(v.id, { type: 'recap' });
  assert.equal(v.screen, 'recap');
  assert.equal(v.scores.runs.length, 2, 'le dessin abandonné ne compte pas');
  assert.deepEqual(v.scores.totals, { [lea]: 4, [noe]: 2, [maman]: 0 });
  // Sauvegarde : la partie se recharge depuis la base.
  assert.deepEqual(app.parties.get(v.id).scores.totals, v.scores.totals);
});

test('Un joueur peut reprendre sur la tablette : le téléphone est déconnecté', () => {
  const app = makeApp();
  const v = newParty(app);
  const noe = v.players[1].id;
  const { token } = app.parties.join(v.code, noe);
  assert.equal(app.parties.get(v.id).players[1].device, 'phone');
  app.parties.hostCommand(v.id, { type: 'useTablet', playerId: noe });
  assert.equal(app.parties.get(v.id).players[1].device, 'tablet');
  assert.throws(() => app.parties.playerState(token), /plus relié/);
});
