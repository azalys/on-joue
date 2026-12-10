// Parcours complet dans un vrai navigateur : tablette (paysage) + téléphone (portrait).
// Lancement : npm run e2e   (nécessite Playwright et Chromium installés)
// Captures d'écran : tests/e2e/captures/ (ou dossier indiqué par E2E_SHOTS)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  console.error('Playwright est introuvable. Installez-le avec : npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}
const { chromium, devices } = pw;

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shots = process.env.E2E_SHOTS ?? path.join(root, 'tests', 'e2e', 'captures');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onjoue-e2e-'));
const PORT = 3400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const DEMO_SECONDS = 4;

async function startServer() {
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', ONJOUE_DATA_DIR: dataDir, ONJOUE_DEMO_CAPSULE_SECONDS: String(DEMO_SECONDS) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => d.toString().includes('prêt') && resolve());
    proc.on('exit', (c) => reject(new Error(`serveur arrêté (${c})`)));
  });
  return proc;
}
let server = await startServer();

const browser = await chromium.launch();
const errors = [];
function watch(page, name) {
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('403') && errors.push(`[${name}] ${m.text()}`));
  return page;
}
const tabletCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
const phoneCtx = await browser.newContext({ ...devices['iPhone 13'] });
const tablet = watch(await tabletCtx.newPage(), 'tablette');
const phone = watch(await phoneCtx.newPage(), 'téléphone');

let n = 0;
const shot = async (page, name) => page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`) });
const tap = async (page, name) => {
  const b = page.getByRole('button', { name }).first();
  await b.waitFor({ state: 'visible', timeout: 5000 });
  await b.click({ force: true }); // certains boutons « prochain geste » pulsent en continu
  await page.waitForTimeout(250);
};
const see = (page, text) => page.getByText(text).first().waitFor({ state: 'visible', timeout: 5000 });
const step = (label) => console.log(`• ${label}`);

try {
  // ---------- création de la partie ----------
  step('Création de la partie sur la tablette');
  await tablet.goto(BASE);
  await shot(tablet, 'accueil-tablette');
  await tap(tablet, /Nouvelle partie/);
  await tap(tablet, '3 joueurs');
  const inputs = tablet.locator('.player-row input');
  const family = [['Léa', 'Enfant'], ['Noé', 'Ado'], ['Maman', 'Adulte']];
  for (const [i, [name, age]] of family.entries()) {
    await inputs.nth(i).fill(name);
    await tablet.locator('.player-row').nth(i).getByRole('radio', { name: new RegExp(age) }).click();
  }
  await shot(tablet, 'joueurs');
  await tap(tablet, /C’est parti/);
  await see(tablet, 'Que fait-on ce soir ?');
  const code = (await tablet.locator('.code-chip').first().textContent()).trim();
  assert.match(code, /^[A-Z]{4}$/);
  await shot(tablet, 'menu');

  // ---------- un téléphone rejoint avec le code ----------
  step(`Noé rejoint la partie ${code} avec son téléphone`);
  await phone.goto(BASE);
  await shot(phone, 'accueil-telephone');
  await tap(phone, /Rejoindre avec un code/);
  await phone.locator('input.code').fill(code.toLowerCase());
  await tap(phone, /Valider/);
  await tap(phone, /Noé/);
  await see(phone, 'Tu es connecté·e !');
  await see(tablet, '📱 connecté');
  await shot(phone, 'telephone-connecte');

  // ---------- soirée de 3 jeux ----------
  step('Soirée : Mission secrète, Le dessin qui déraille, Trente secondes pile');
  await tap(tablet, /Lancer une soirée de 3 jeux/);
  await tap(tablet, /Mission secrète/);
  await tap(tablet, /Le dessin qui déraille/);
  await tap(tablet, /Trente secondes pile/);
  await shot(tablet, 'choix-soiree');
  await tap(tablet, /Lancer la soirée/);
  await see(tablet, 'Règles enfant');
  await shot(tablet, 'mission-regles');
  await tap(tablet, /C’est parti/);

  // Mission secrète
  await see(tablet, 'Passe la tablette à Léa');
  await shot(tablet, 'mission-passe-tablette');
  await tap(tablet, /C’est moi, Léa/);
  await see(tablet, 'Ta mission secrète');
  await tap(tablet, /Changer \(2\)/);
  await see(tablet, 'Changer (1)');
  await shot(tablet, 'mission-carte-enfant');
  await tap(tablet, /J’accepte/);
  await see(tablet, 'Passe la tablette à Maman');
  assert.equal(await tablet.getByText('Ta mission secrète').count(), 0, 'la mission de Léa est masquée après acceptation');
  await tap(tablet, /C’est moi, Maman/);
  await see(tablet, 'Votre mission, si vous l’acceptez…');
  await tap(tablet, /J’accepte/);
  await see(tablet, '📱 Noé joue sur son téléphone');
  await see(phone, 'Ta mission secrète');
  await shot(phone, 'mission-telephone');
  await shot(tablet, 'mission-attente-telephone');
  await tap(phone, /J’accepte/);
  await see(tablet, 'Bon appétit');
  await shot(tablet, 'mission-repas');
  await tap(tablet, /Révéler les missions/);
  await tap(tablet, /Oui, on révèle/);
  for (const ok of [true, false, true]) {
    await tap(tablet, /Révéler la mission/);
    if (n < 20) await shot(tablet, 'mission-revelation');
    await tap(tablet, ok ? /Réussie/ : /Ratée/);
  }
  await see(tablet, '2 missions réussies');
  await tap(tablet, /Voir les scores/);
  await see(tablet, 'Après « Mission secrète »');
  await shot(tablet, 'scores-apres-mission');
  await tap(tablet, /Jeu suivant/);

  // Le dessin qui déraille
  await tap(tablet, /C’est parti/);
  const drawOn = async (page) => {
    const box = await page.locator('canvas').boundingBox();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * (0.3 + Math.sin(i) * 0.1));
    await page.mouse.up();
  };
  const playTurn = async (page) => {
    await page.waitForTimeout(200);
    if (await page.locator('canvas').count()) {
      await drawOn(page);
      await page.getByRole('button', { name: /Gomme/ }).click();
      await page.getByRole('button', { name: /Crayon/ }).click();
      await drawOn(page);
      await page.getByRole('button', { name: /Annuler/ }).click();
      await drawOn(page);
      if (n < 30) await shot(page, 'dessin-zone');
      await tap(page, /J’ai fini mon dessin/);
    } else if (await page.getByPlaceholder(/propre phrase/).count()) {
      await page.locator('.actions.stack .btn').first().click();
      await page.waitForTimeout(150);
      await tap(page, /C’est parti ➜/);
    } else {
      await page.locator('input.input').fill('Un animal bizarre qui danse');
      await tap(page, /Valider/);
    }
  };
  for (let guard = 0; guard < 12; guard++) {
    await tablet.waitForTimeout(300);
    if (await tablet.getByText('Le train entre en gare').count()) break;
    if (await tablet.getByRole('button', { name: /C’est moi/ }).count()) {
      await tap(tablet, /C’est moi/);
      await playTurn(tablet);
    } else if (await tablet.getByText('📱 Noé joue sur son téléphone').count()) {
      await shot(phone, 'dessin-telephone');
      await playTurn(phone);
    }
  }
  await see(tablet, 'Le train entre en gare');
  for (let i = 0; i < 3; i++) await tap(tablet, /Wagon suivant/);
  await shot(tablet, 'dessin-rediffusion');
  await tap(tablet, /Où ça a déraillé/);
  await tablet.locator('.passage').nth(1).click();
  await shot(tablet, 'dessin-vote');
  await tap(tablet, /Ça a déraillé ici/);
  await see(tablet, 'a fait dérailler le train');
  await tap(tablet, /Voir les scores/);
  await tap(tablet, /Jeu suivant/);

  // Trente secondes pile
  await tap(tablet, /C’est parti/);
  for (const name of ['Léa', 'Maman']) {
    await see(tablet, `À toi, ${name} !`);
    await tap(tablet, /Partez/);
    await tablet.waitForTimeout(name === 'Léa' ? 3400 : 1200);
    if (name === 'Léa') await shot(tablet, 'trente-chrono-cache');
    await tap(tablet, /STOP/);
  }
  await see(tablet, '📱 Noé joue sur son téléphone');
  await tap(phone, /Partez/);
  await phone.waitForTimeout(1500);
  await shot(phone, 'trente-telephone');
  await tap(phone, /STOP/);
  await see(tablet, 'Au plus près des 30 s');
  await shot(tablet, 'trente-ecarts');
  await tap(tablet, /Voir les scores/);
  await shot(tablet, 'scores-apres-trente');
  await tap(tablet, /Voir le récapitulatif/);
  await see(tablet, 'Récapitulatif');
  await shot(tablet, 'recapitulatif');
  await see(phone, 'Fin de la partie !');
  await shot(phone, 'recap-telephone');

  // ---------- un jeu seul : le plateau disparu ----------
  step('Jeu seul : Le plateau disparu');
  await tap(tablet, /On rejoue avec les mêmes joueurs/);
  await tap(tablet, /Jouer à un jeu/);
  await tap(tablet, /Le plateau disparu/);
  await tap(tablet, /C’est parti/);
  await see(tablet, 'Prépare le plateau');
  for (const o of ['Cuillère', 'Clé', 'Crayon', 'Gomme', 'Chaussette']) await tablet.getByRole('button', { name: o, exact: true }).click();
  await tablet.getByRole('button', { name: 'Moins' }).first().click();
  await tablet.getByRole('button', { name: 'Moins' }).first().click();
  await shot(tablet, 'plateau-preparation');
  await tap(tablet, /Le plateau est prêt/);
  await tap(tablet, /Lancer l’observation/);
  await tablet.waitForTimeout(1200);
  await shot(tablet, 'plateau-observation');
  await tap(tablet, /Fermez les yeux/);
  await shot(tablet, 'plateau-yeux-fermes');
  await tablet.getByRole('button', { name: 'Gomme', exact: true }).click();
  await see(phone, 'Quel objet a disparu ?');
  await phone.getByRole('button', { name: 'Gomme', exact: true }).click();
  await shot(phone, 'plateau-reponse-privee');
  await see(tablet, 'Noé a répondu');
  await tap(tablet, /Révéler la réponse/);
  await tap(tablet, /Maman/);
  await shot(tablet, 'plateau-validation');
  await tap(tablet, /Valider/);
  await tap(tablet, /Voir les scores/);
  await shot(tablet, 'scores-plateau');
  const totals = await (await fetch(`${BASE}/api/parties`)).json();
  assert.equal(totals.length, 1);

  // ---------- capsule temporelle ----------
  step('Capsule de test (démo) : remplir, sceller, verrou serveur, ouverture');
  await tablet.goto(`${BASE}/#/capsule/demo`);
  await see(tablet, 'Mode démo');
  await phone.goto(`${BASE}/#/telephone`);
  await see(phone, 'Salut Noé');
  await shot(phone, 'telephone-scores');
  await tablet.getByPlaceholder('Ton prénom').fill('Léa');
  await tablet.getByPlaceholder(/Un mot pour la famille/).fill('Coucou la famille du futur !');
  await tap(tablet, /Glisser dans la capsule/);
  await tablet.getByRole('button', { name: /Photo/ }).click();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await tablet.locator('input[type=file]').setInputFiles({ name: 'sapin.png', mimeType: 'image/png', buffer: png });
  await tablet.locator('img.photo-preview').waitFor();
  await tap(tablet, /Glisser dans la capsule/);
  await tablet.getByRole('button', { name: /Prédiction/ }).click();
  await tablet.getByPlaceholder(/Dans un an, je pense/).fill('Noé sera plus grand que Papa');
  await tap(tablet, /Glisser dans la capsule/);
  await see(tablet, '3 souvenirs dans la capsule');
  await shot(tablet, 'capsule-brouillon');
  await tap(tablet, /Sceller la capsule/);
  await see(tablet, 'Elle s’ouvrira le');
  await shot(tablet, 'capsule-confirmation-date');
  await tap(tablet, /🔒 Sceller/);
  await see(tablet, 'La capsule est scellée');
  await shot(tablet, 'capsule-scellee');
  const demo = await (await fetch(`${BASE}/api/capsule?demo=1`)).json();
  const photoId = demo.capsule.entries.find((e) => e.kind === 'photo').id;
  assert.equal((await fetch(`${BASE}/api/capsules/${demo.capsule.id}/content`)).status, 403);
  assert.equal((await fetch(`${BASE}/api/capsules/${demo.capsule.id}/photos/${photoId}`)).status, 403);

  // Une tablette dont l'horloge avance de 2 ans ne peut pas ouvrir la capsule.
  const timeTravel = watch(await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage(), 'horloge modifiée');
  await timeTravel.clock.install({ time: new Date(Date.now() + 2 * 365 * 86400_000) });
  await timeTravel.goto(`${BASE}/#/capsule/demo`);
  await see(timeTravel, 'La capsule est scellée');
  await timeTravel.waitForTimeout(1500);
  assert.equal(await timeTravel.getByRole('button', { name: /Ouvrir la capsule/ }).count(), 0, 'pas de bouton d’ouverture avant la date serveur');
  const forced = await timeTravel.evaluate(async () => (await fetch('/api/capsule/open?demo=1', { method: 'POST' })).status);
  assert.equal(forced, 403);
  await shot(timeTravel, 'capsule-horloge-modifiee');

  await tablet.waitForTimeout(DEMO_SECONDS * 1000 + 800);
  await tap(tablet, /Ouvrir la capsule/);
  await see(tablet, 'La capsule est ouverte');
  await see(tablet, 'Coucou la famille du futur !');
  await tablet.locator('.entry img').first().waitFor();
  await shot(tablet, 'capsule-ouverte');
  await tap(tablet, /Créer une nouvelle capsule/);
  await see(tablet, 'La capsule est vide');

  // La vraie capsule familiale reste séparée : un an plus tard.
  step('Capsule familiale : date d’ouverture un an plus tard');
  await tablet.goto(`${BASE}/#/capsule`);
  await see(tablet, 'La capsule est vide');
  const fam = await (await fetch(`${BASE}/api/capsule`)).json();
  const expected = new Date(fam.serverNow);
  expected.setFullYear(expected.getFullYear() + 1);
  assert.ok(Math.abs(fam.opensAtPreview - expected.getTime()) < 5000);

  // ---------- capsule et accueil sur téléphone ----------
  await phone.goto(`${BASE}/#/capsule`);
  await see(phone, 'Ajouter un souvenir');
  await shot(phone, 'capsule-telephone');

  // Sauvegarde : un redémarrage complet du serveur conserve la partie.
  step('Persistance après redémarrage du serveur');
  const before = await (await fetch(`${BASE}/api/parties/${totals[0].id}`)).json();
  server.kill();
  await new Promise((r) => server.once('exit', r));
  server = await startServer();
  const after = await (await fetch(`${BASE}/api/parties/${totals[0].id}`)).json();
  assert.deepEqual(after.scores, before.scores, 'scores conservés');
  assert.equal(after.players.length, 3);
  assert.equal((await (await fetch(`${BASE}/api/capsule?demo=1`)).json()).archive.length, 1, 'capsule de démo ouverte conservée');
  await tablet.goto(`${BASE}/#/partie/${totals[0].id}`);
  await see(tablet, 'Après « Le plateau disparu »');
  await see(phone, 'Ajouter un souvenir');

  assert.deepEqual(errors, [], 'aucune erreur JavaScript');
  console.log(`\n✅ Parcours complet réussi. ${n} captures dans ${shots}`);
} catch (err) {
  await shot(tablet, 'ECHEC-tablette').catch(() => {});
  await shot(phone, 'ECHEC-telephone').catch(() => {});
  console.error('\n❌ Échec du parcours :', err.message);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
