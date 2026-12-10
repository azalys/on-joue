import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp } from './helpers.js';
import { addOneYear } from '../server/capsule.js';

const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function http(app, method, url, body) {
  await new Promise((r) => (app.server.listening ? r() : app.server.listen(0, '127.0.0.1', r)));
  const { port } = app.server.address();
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.arrayBuffer() };
}

test('date d’ouverture : un an plus tard, 29 février → 28 février', () => {
  const d = new Date(2026, 11, 10, 20, 15).getTime();
  assert.equal(new Date(addOneYear(d)).toString(), new Date(2027, 11, 10, 20, 15).toString());
  const leap = new Date(2028, 1, 29, 10, 0).getTime();
  assert.equal(new Date(addOneYear(leap)).toString(), new Date(2029, 1, 28, 10, 0).toString());
});

test('capsule : contenu verrouillé jusqu’à la date fixée par le serveur, photos comprises', async () => {
  const app = makeApp();
  try {
    let s = app.capsules.state(false);
    assert.equal(s.capsule.status, 'draft');
    assert.equal(s.opensAtPreview, addOneYear(app.clock.t));
    s = app.capsules.addEntry(false, { author: 'Léa', kind: 'message', text: 'Coucou le futur !' });
    s = app.capsules.addEntry(false, { author: 'Papa', kind: 'photo', photo: PHOTO, text: 'Le sapin' });
    s = app.capsules.addEntry(false, { author: 'Noé', kind: 'prediction', text: 'Je mesurerai 1,70 m' });
    assert.equal(s.capsule.entries.length, 3);
    assert.equal(JSON.stringify(s).includes('Coucou'), false, 'le contenu n’est jamais renvoyé avant l’ouverture');
    const id = s.capsule.id;
    const photoEntry = s.capsule.entries.find((e) => e.kind === 'photo').id;

    // Date affichée trop ancienne : on redemande confirmation.
    assert.throws(() => app.capsules.seal(false, app.clock.t), /a changé/);
    s = app.capsules.seal(false, s.opensAtPreview);
    assert.equal(s.capsule.status, 'sealed');
    const opensAt = s.capsule.opensAt;
    assert.equal(opensAt, addOneYear(app.clock.t));

    assert.throws(() => app.capsules.addEntry(false, { author: 'Léa', kind: 'message', text: 'encore' }), /scellée/);
    assert.throws(() => app.capsules.createNew(false), /déjà scellée/);

    // Le client ne peut rien forcer : seules l'horloge et la date du serveur comptent.
    let r = await http(app, 'GET', `/api/capsules/${id}/content`);
    assert.equal(r.status, 403);
    r = await http(app, 'GET', `/api/capsules/${id}/photos/${photoEntry}`);
    assert.equal(r.status, 403);
    r = await http(app, 'POST', '/api/capsule/open', { demo: false, now: opensAt + 1 });
    assert.equal(r.status, 403);

    app.clock.t = opensAt - 1000;
    assert.throws(() => app.capsules.open(false), /Patience/);

    app.clock.t = opensAt;
    s = app.capsules.open(false);
    assert.equal(s.capsule.status, 'opened');
    r = await http(app, 'GET', `/api/capsules/${id}/content`);
    assert.equal(r.status, 200);
    assert.equal(r.body.entries[0].text, 'Coucou le futur !');
    r = await http(app, 'GET', r.body.entries[1].photoUrl);
    assert.equal(r.status, 200);
    assert.ok(r.body.byteLength > 50);

    // Après ouverture : on garde l'ancienne et on peut en créer une nouvelle.
    s = app.capsules.createNew(false);
    assert.equal(s.capsule.status, 'draft');
    assert.notEqual(s.capsule.id, id);
    assert.equal(s.archive.length, 1);
    assert.throws(() => app.capsules.createNew(false), /en préparation/);
  } finally {
    app.server.close();
  }
});

test('capsule de démo : distincte de la vraie, ouverture rapide, réinitialisable', () => {
  const app = makeApp({ demoDelayMs: 60_000 });
  app.capsules.addEntry(false, { author: 'Léa', kind: 'message', text: 'vrai' });
  app.capsules.seal(false);
  let d = app.capsules.state(true);
  assert.equal(d.capsule.status, 'draft', 'la démo ne touche pas à la capsule familiale scellée');
  assert.equal(d.capsule.isDemo, true);
  app.capsules.addEntry(true, { author: 'Test', kind: 'message', text: 'démo' });
  d = app.capsules.seal(true);
  assert.equal(d.capsule.opensAt, app.clock.t + 60_000);
  app.clock.t += 60_000;
  d = app.capsules.open(true);
  assert.equal(d.capsule.status, 'opened');
  assert.equal(app.capsules.state(false).capsule.status, 'sealed');
  d = app.capsules.resetDemo();
  assert.equal(d.capsule.status, 'draft');
  assert.equal(d.capsule.entries.length, 0);
});
