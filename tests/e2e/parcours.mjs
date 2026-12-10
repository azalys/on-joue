// Parcours complet dans un vrai navigateur : tablette (paysage) + téléphone (portrait).
// Lancement : node tests/e2e/parcours.mjs   (nécessite PHP 8.1+, Node, Playwright et Chromium)
// Le serveur PHP intégré est démarré avec un code d'inscription ; deux familles vérifient qu'elles ne se voient pas.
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
const BASE = process.env.E2E_BASE ?? `http://127.0.0.1:${PORT}`;
const DEMO_SECONDS = 4;
const SIGNUP_CODE = 'Bienvenue';
const FAMILY = { name: 'Les Martin', login: 'martin', code: 'tarte-aux-pommes' };

async function startServer() {
  // E2E_EXTERNAL=1 : serveur déjà lancé (ex. Apache) sur BASE ; rien à démarrer.
  if (process.env.E2E_EXTERNAL) return { pid: 0, once: (_e, cb) => cb(), kill() {} };
  const proc = spawn(process.env.PHP ?? 'php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public'], {
    cwd: root,
    env: {
      ...process.env,
      PHP_CLI_SERVER_WORKERS: '16',
      ONJOUE_DATA_DIR: dataDir,
      ONJOUE_DEMO_CAPSULE_SECONDS: String(DEMO_SECONDS),
      ONJOUE_SIGNUP_CODE: SIGNUP_CODE,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
    detached: true, // groupe de processus : on arrête aussi les workers PHP
  });
  let exited = false;
  proc.on('exit', () => (exited = true));
  for (let i = 0; i < 50 && !exited; i++) {
    try {
      if ((await fetch(`${BASE}/api.php?r=%2Ftime`)).ok) return proc;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Le serveur PHP n’a pas démarré');
}
function stopServer(proc) {
  if (!proc.pid) return Promise.resolve();
  return new Promise((resolve) => {
    proc.once('exit', resolve);
    try {
      process.kill(-proc.pid, 'SIGTERM');
    } catch {
      proc.kill();
    }
  });
}
let server = await startServer();

// Appels directs à l'API (hors navigateur), avec le cookie du code familial.
const apiUrl = (p) => {
  const [route, query] = p.split('?');
  return `${BASE}/api.php?r=${encodeURIComponent(route)}${query ? `&${query}` : ''}`;
};
let familyCookie = '';
const call = (p, init = {}) => fetch(apiUrl(p), { ...init, headers: { ...(init.headers ?? {}), cookie: familyCookie } });
const getJson = async (p) => (await call(p)).json();
assert.equal((await fetch(apiUrl('/parties'))).status, 401, 'sans code familial, la liste des parties est refusée');
const signupFamily = async (f) => {
  const r = await fetch(apiUrl('/auth/signup'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, signupCode: SIGNUP_CODE }) });
  assert.equal(r.status, 200, `inscription ${f.login}`);
  return r.headers.get('set-cookie').split(';')[0];
};

const browser = await chromium.launch();
const errors = [];
function watch(page, name) {
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/\b(401|403|404)\b/.test(m.text()) && errors.push(`[${name}] ${m.text()}`));
  return page;
}
const tabletCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
const phoneCtx = await browser.newContext({ ...devices['iPhone 13'] });
const tablet = watch(await tabletCtx.newPage(), 'tablette');
const phone = watch(await phoneCtx.newPage(), 'téléphone');
const trace = [];
if (process.env.E2E_TRACE) {
  for (const [page, name] of [[phone, 'tel'], [tablet, 'tab']]) {
    page.on('request', (r) => r.url().includes('api.php') && trace.push(`${Date.now() % 100000} ${name} → ${r.method()} ${decodeURIComponent(r.url().split('r=')[1] ?? '').slice(0, 40)}`));
    page.on('requestfinished', (r) => r.url().includes('api.php') && trace.push(`${Date.now() % 100000} ${name} ← ${decodeURIComponent(r.url().split('r=')[1] ?? '').slice(0, 40)}`));
    page.on('requestfailed', (r) => trace.push(`${Date.now() % 100000} ${name} ✗ ${r.url().slice(-40)} ${r.failure()?.errorText}`));
  }
}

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
  await see(tablet, 'Connexion de la famille');
  await tap(tablet, /Créer ma famille/);
  await tablet.getByPlaceholder(/Nom affiché/).fill(FAMILY.name);
  await tablet.getByPlaceholder(/Identifiant/).fill(FAMILY.login);
  await tablet.getByPlaceholder(/Code secret \(6/).fill(FAMILY.code);
  await tablet.getByPlaceholder(/encore une fois/).fill(FAMILY.code);
  await tablet.getByPlaceholder(/Code d’inscription/).fill('faux');
  await shot(tablet, 'creer-famille');
  await tap(tablet, /Créer ma famille ➜/);
  await see(tablet, 'Le code d’inscription n’est pas le bon');
  await tablet.getByPlaceholder(/Code d’inscription/).fill(SIGNUP_CODE.toLowerCase());
  await tap(tablet, /Créer ma famille ➜/);
  await see(tablet, 'Reprendre une partie');
  await see(tablet, FAMILY.name);
  const ck = (await tabletCtx.cookies()).find((c) => c.name === 'onjoue_famille');
  familyCookie = `${ck.name}=${ck.value}`;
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
  await see(phone, 'Tu veux juste jouer sur ton téléphone ?'); // pas de compte sur le téléphone
  await shot(phone, 'accueil-telephone');
  await tap(phone, /Rejoindre une partie/);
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
    // Le téléphone se met à jour par interrogation régulière : attendre l'écran du tour.
    await page.locator('canvas, .stage input.input').first().waitFor({ state: 'visible', timeout: 5000 });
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
      // La tablette se met à jour à la prochaine interrogation (≤ 1,5 s).
      await tablet.getByText('📱 Noé joue sur son téléphone').waitFor({ state: 'hidden', timeout: 5000 });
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

  // ---------- les 6 jeux de la deuxième série ----------
  const startGame = async (name) => {
    await tap(tablet, /Autre jeu/);
    await tablet.getByRole('button', { name: new RegExp(name) }).first().click();
    await tap(tablet, /C’est parti/);
  };
  const finishGame = async (label) => {
    await see(tablet, 'Voir les scores');
    await shot(tablet, `${label}-fin`);
    await tap(tablet, /Voir les scores/);
  };
  const phoneTurn = () => tablet.getByText('📱 Noé joue sur son téléphone').count();

  // Jeux à carte secrète : la carte va sur l'écran (ou le téléphone) de celui qui fait deviner.
  for (const [name, label] of [['Mime minute', 'mime'], ['Le mot interdit', 'interdit']]) {
    step(`Jeu seul : ${name}`);
    await startGame(name);
    for (let turn = 0; turn < 3; turn++) {
      await tablet.waitForTimeout(400);
      if (await tablet.getByRole('button', { name: /C’est moi/ }).count()) {
        await tap(tablet, /C’est moi/);
        await see(tablet, label === 'mime' ? 'mimer' : 'Fais deviner');
        if (turn === 0) await shot(tablet, `${label}-carte`);
        await tap(tablet, /Je suis prêt/);
      } else {
        assert.ok(await phoneTurn(), 'tour sur le téléphone');
        await see(phone, label === 'mime' ? 'mimer' : 'Fais deviner');
        await shot(phone, `${label}-carte-telephone`);
        await tap(phone, /Je suis prêt/);
      }
      await see(tablet, label === 'mime' ? 'Qui a trouvé ?' : 'Qui a trouvé le mot ?');
      if (turn === 0) await shot(tablet, `${label}-chrono`);
      if (label === 'interdit' && turn === 1) await tap(tablet, /Mot interdit prononcé/);
      else await tablet.locator('.object-grid .btn').first().click();
      await tablet.waitForTimeout(300);
    }
    await finishGame(label);
  }

  step('Jeu seul : La catégorie qui explose');
  await startGame('La catégorie qui explose');
  for (let round = 1; round <= 3; round++) {
    await tap(tablet, /Lancer la bombe/);
    await tap(tablet, /Réponse donnée/);
    if (round === 1) await shot(tablet, 'categorie-bombe');
    await tap(tablet, /Répétition ou pas de réponse/);
    if (round < 3) {
      await see(tablet, 'BOUM');
      await tap(tablet, /Nouvelle manche/);
    }
  }
  await finishGame('categorie');

  step('Jeu seul : Même idée ?');
  await startGame('Même idée');
  for (const same of [true, false, true]) {
    await tap(tablet, /Prêts \? 1, 2, 3/);
    await see(tablet, 'Répondez !');
    await tap(tablet, same ? /Même idée ! \+1/ : /Pas pareil/);
  }
  await finishGame('memeidee');

  step('Jeu seul : À combien près ? (estimation secrète sur le téléphone)');
  await startGame('À combien près');
  for (let round = 1; round <= 3; round++) {
    await tablet.getByLabel('Estimation de Léa').fill(String(10 + round));
    await tablet.getByLabel('Estimation de Maman').fill(String(20 + round));
    await phone.getByLabel('Mon estimation').fill(String(15 + round));
    if (round === 1) await shot(phone, 'combien-telephone');
    await tap(phone, /Envoyer/);
    await see(tablet, 'a répondu en secret');
    // Si l'écran se rafraîchit pile pendant l'appui (réponse du téléphone), on réappuie, comme un joueur.
    for (let tries = 0; tries < 3 && !(await tablet.getByLabel('Le vrai nombre').count()); tries++) {
      await tap(tablet, /Valider les estimations/);
      await tablet.getByLabel('Le vrai nombre').waitFor({ timeout: 3000 }).catch(() => {});
    }
    await tablet.getByLabel('Le vrai nombre').fill(String(16 + round));
    if (round === 1) await shot(tablet, 'combien-vrai-nombre');
    await tap(tablet, /Voir qui est le plus proche/);
    if (round < 3) await tap(tablet, /Nouvelle manche/);
  }
  await finishGame('combien');

  step('Jeu seul : Question piège (un joueur tient les 20 secondes)');
  await startGame('Question piège');
  for (let turn = 0; turn < 3; turn++) {
    await tap(tablet, /C’est parti : 20 secondes/);
    if (turn === 0) {
      assert.ok(await tablet.getByRole('button', { name: /Tenu jusqu’au bout/ }).isDisabled(), 'pas de victoire avant la fin du chrono');
      await shot(tablet, 'piege-chrono');
      await tablet.getByRole('button', { name: /Tenu jusqu’au bout/ }).waitFor({ state: 'visible' });
      await tablet.waitForFunction(() => !document.querySelector('.btn.green.big')?.disabled, null, { timeout: 25000 });
      await tap(tablet, /Tenu jusqu’au bout/);
    } else {
      await tap(tablet, /Le mot est sorti/);
    }
  }
  await finishGame('piege');

  step('Jeu seul : Fredonne-moi ça');
  await startGame('Fredonne-moi ça');
  for (let turn = 0; turn < 3; turn++) {
    await tablet.waitForTimeout(400);
    if (await tablet.getByRole('button', { name: /C’est moi/ }).count()) {
      await tap(tablet, /C’est moi/);
      await tablet.getByText(/fredonn/i).first().waitFor({ timeout: 5000 });
      await tap(tablet, /Je suis prêt/);
    } else {
      await phone.getByText(/fredonn/i).first().waitFor({ timeout: 5000 });
      await tap(phone, /Je suis prêt/);
    }
    await see(tablet, 'Qui a reconnu la chanson ?');
    await tablet.locator('.object-grid .btn').first().click();
    await tablet.waitForTimeout(300);
  }
  await finishGame('fredonne');

  step('Jeu seul : Qui l’a dit ? (anecdote secrète sur le téléphone)');
  await startGame('Qui l’a dit');
  const anecdotes = { Léa: 'J’ai déjà caché un escargot dans ma poche.', Maman: 'J’ai fait du théâtre au collège.' };
  for (let n = 0; n < 2; n++) {
    const who = await tablet.getByRole('button', { name: /C’est moi/ }).first().textContent();
    const name = who.includes('Léa') ? 'Léa' : 'Maman';
    await tap(tablet, /C’est moi/);
    await tablet.getByPlaceholder('Ton anecdote vraie…').fill(anecdotes[name]);
    if (n === 0) await shot(tablet, 'quiladit-ecriture');
    await tap(tablet, /Glisser mon anecdote/);
  }
  await phone.getByPlaceholder('Ton anecdote vraie…').fill('Je sais jongler avec trois oranges.');
  await tap(phone, /Glisser mon anecdote/);
  for (let i = 0; i < 3; i++) {
    await tap(tablet, /Révéler l’auteur/);
    if (i === 0) await shot(tablet, 'quiladit-revelation');
    if (i > 0) await tablet.locator('.object-grid .btn').first().click();
    await tablet.waitForTimeout(300);
    await tap(tablet, /Valider|Personne n’a trouvé/);
  }
  await finishGame('quiladit');

  step('Jeu seul : Le petit bac express (réponses secrètes, doublons écartés)');
  await startGame('Le petit bac express');
  for (let round = 1; round <= 2; round++) {
    const letter = async (page) => (await page.locator('.countdown').first().textContent()).trim();
    for (let n = 0; n < 2; n++) {
      await tap(tablet, /C’est moi/);
      const L = await letter(tablet);
      const inputs = tablet.locator('label.col input');
      await inputs.nth(0).fill(`${L}rbre`);
      await inputs.nth(1).fill(`${L}ouette${n}`);
      if (round === 1 && n === 0) await shot(tablet, 'petitbac-grille');
      await tap(tablet, /J’ai fini/);
    }
    await see(phone, 'Un mot qui commence par');
    const L = await letter(phone);
    await phone.locator('label.col input').nth(0).fill(`${L}rbre`);
    await tap(phone, /J’ai fini/);
    await see(tablet, 'on vérifie');
    if (round === 1) await shot(tablet, 'petitbac-verification');
    await tap(tablet, /Valider les points/);
    if (round === 1) await tap(tablet, /Nouvelle manche/);
  }
  await finishGame('petitbac');
  const after13 = await getJson(`/parties/${(await getJson('/parties'))[0].id}`);
  assert.equal(after13.scores.runs.length, 13, 'les 13 jeux sont comptés');
  const totals = await getJson('/parties');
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
  const demo = await getJson('/capsule?demo=1');
  const photoId = demo.capsule.entries.find((e) => e.kind === 'photo').id;
  assert.equal((await call(`/capsules/${demo.capsule.id}/content`)).status, 403);
  assert.equal((await call(`/capsules/${demo.capsule.id}/photos/${photoId}`)).status, 403);

  // Une tablette dont l'horloge avance de 2 ans ne peut pas ouvrir la capsule.
  const travelCtx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await travelCtx.addCookies([{ name: familyCookie.split('=')[0], value: familyCookie.split('=')[1], url: BASE }]);
  const timeTravel = watch(await travelCtx.newPage(), 'horloge modifiée');
  await timeTravel.clock.install({ time: new Date(Date.now() + 2 * 365 * 86400_000) });
  await timeTravel.goto(`${BASE}/#/capsule/demo`);
  await see(timeTravel, 'La capsule est scellée');
  await timeTravel.waitForTimeout(1500);
  assert.equal(await timeTravel.getByRole('button', { name: /Ouvrir la capsule/ }).count(), 0, 'pas de bouton d’ouverture avant la date serveur');
  const forced = await timeTravel.evaluate(async () => (await fetch('api.php?r=%2Fcapsule%2Fopen&demo=1', { method: 'POST' })).status);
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
  const fam = await getJson('/capsule');
  const expected = new Date(fam.serverNow);
  expected.setFullYear(expected.getFullYear() + 1);
  assert.ok(Math.abs(fam.opensAtPreview - expected.getTime()) < 5000);

  // ---------- capsule et accueil sur téléphone ----------
  // Sur un téléphone, la capsule demande de se connecter à la famille puis y revient.
  await phone.goto(`${BASE}/#/capsule`);
  await see(phone, 'Connexion de la famille');
  await phone.getByPlaceholder(/Identifiant/).fill(FAMILY.login);
  await phone.getByPlaceholder('Code secret').fill('mauvais code');
  await tap(phone, /Entrer/);
  await see(phone, 'Identifiant ou code secret incorrect');
  await phone.getByPlaceholder('Code secret').fill(FAMILY.code);
  await tap(phone, /Entrer/);
  await see(phone, 'Ajouter un souvenir');
  await shot(phone, 'capsule-telephone');

  // ---------- une autre famille ne voit rien ----------
  step('Une autre famille ne voit ni les parties ni la capsule des Martin');
  const otherCookie = await signupFamily({ name: 'Les Durand', login: 'durand', code: 'gateau-chocolat' });
  const asOther = (p, init = {}) => fetch(apiUrl(p), { ...init, headers: { ...(init.headers ?? {}), cookie: otherCookie } });
  assert.deepEqual(await (await asOther('/parties')).json(), [], 'liste vide pour les Durand');
  assert.equal((await asOther(`/parties/${totals[0].id}`)).status, 404);
  assert.equal((await asOther(`/parties/${totals[0].id}/command`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"type":"menu"}' })).status, 404);
  assert.equal((await asOther(`/capsules/${demo.capsule.id}/content`)).status, 404, 'capsule des Martin introuvable');
  assert.equal((await (await asOther('/capsule?demo=1')).json()).archive.length, 0, 'capsule de démo propre aux Durand');
  const otherCtx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await otherCtx.addCookies([{ name: otherCookie.split('=')[0], value: otherCookie.split('=')[1], url: BASE }]);
  const other = watch(await otherCtx.newPage(), 'autre famille');
  await other.goto(BASE);
  await see(other, 'Les Durand');
  await see(other, 'Aucune partie pour l’instant');
  await shot(other, 'autre-famille-vide');
  await other.goto(`${BASE}/#/partie/${totals[0].id}`);
  await see(other, 'Cette partie n’existe plus');

  // Sauvegarde : un redémarrage complet du serveur conserve la partie.
  step('Persistance après redémarrage du serveur');
  const before = await getJson(`/parties/${totals[0].id}`);
  await stopServer(server);
  server = await startServer();
  const after = await getJson(`/parties/${totals[0].id}`);
  assert.deepEqual(after.scores, before.scores, 'scores conservés');
  assert.equal(after.players.length, 3);
  assert.equal((await getJson('/capsule?demo=1')).archive.length, 1, 'capsule de démo ouverte conservée');
  await tablet.goto(`${BASE}/#/partie/${totals[0].id}`);
  await see(tablet, 'Après « Le petit bac express »');
  await see(phone, 'Ajouter un souvenir');

  assert.deepEqual(errors, [], 'aucune erreur JavaScript');
  console.log(`\n✅ Parcours complet réussi. ${n} captures dans ${shots}`);
} catch (err) {
  await shot(tablet, 'ECHEC-tablette').catch(() => {});
  await shot(phone, 'ECHEC-telephone').catch(() => {});
  console.error('\n❌ Échec du parcours :', err.message);
  if (trace.length) console.error(trace.slice(-40).join('\n'));
  if (process.env.E2E_TRACE) console.error('phone hidden ?', await phone.evaluate(() => document.visibilityState).catch((e) => e.message));
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  await stopServer(server);
  fs.rmSync(dataDir, { recursive: true, force: true });
}
