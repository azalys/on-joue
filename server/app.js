import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createPartyService } from './parties.js';
import { createCapsuleService } from './capsule.js';
import { gameMeta } from './games/index.js';
import { HttpError } from './util.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MAX_BODY = 12 * 1024 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Envoi trop lourd.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Requête illisible.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function openStream(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
  return { send, onClose: (fn) => req.on('close', () => { clearInterval(ping); fn(); }) };
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Interdit.' });
  fs.stat(file, (err, st) => {
    const target = !err && st.isFile() ? file : path.join(PUBLIC_DIR, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(target)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(target).pipe(res);
  });
}

export function createApp({ dbFile, dataDir, now = () => Date.now(), demoDelayMs, rng } = {}) {
  const db = openDb(dbFile);
  const parties = createPartyService({ db, now, rng });
  const capsules = createCapsuleService({ db, dataDir, now, demoDelayMs });

  const routes = [];
  const on = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, re, keys, handler });
  };

  // --- jeux et parties ---
  on('GET', '/api/games', () => parties.games.map(gameMeta));
  on('GET', '/api/time', () => ({ serverNow: now() }));
  on('GET', '/api/parties', () => parties.list());
  on('POST', '/api/parties', ({ body }) => parties.create(body));
  on('GET', '/api/parties/:id', ({ params }) => parties.get(params.id));
  on('DELETE', '/api/parties/:id', ({ params }) => (parties.remove(params.id), { ok: true }));
  on('POST', '/api/parties/:id/command', ({ params, body }) => parties.hostCommand(params.id, body));
  on('GET', '/api/parties/:id/events', ({ params, req, res }) => {
    parties.get(params.id); // 404 si inconnue
    const s = openStream(req, res);
    s.onClose(parties.subscribeHost(params.id, s.send));
    return undefined;
  });

  // --- téléphones (sans compte) ---
  on('GET', '/api/join/:code', ({ params }) => parties.lookupCode(params.code));
  on('POST', '/api/join', ({ body }) => parties.join(body.code, body.playerId));
  on('GET', '/api/me', ({ query }) => parties.playerState(query.get('token')));
  on('POST', '/api/me/action', ({ body }) => parties.playerAction(body.token, body.action));
  on('POST', '/api/me/leave', ({ body }) => (parties.leave(body.token), { ok: true }));
  on('GET', '/api/me/events', ({ query, req, res }) => {
    const token = query.get('token');
    parties.device(token); // 401 si jeton invalide
    const s = openStream(req, res);
    s.onClose(parties.subscribePlayer(token, s.send));
    return undefined;
  });

  // --- capsule temporelle ---
  const demoOf = (query, body) => query.get('demo') === '1' || body?.demo === true;
  on('GET', '/api/capsule', ({ query }) => capsules.state(demoOf(query)));
  on('POST', '/api/capsule/entries', ({ query, body }) => capsules.addEntry(demoOf(query, body), body));
  on('DELETE', '/api/capsule/entries/:id', ({ query, params }) => capsules.removeEntry(demoOf(query), params.id));
  on('POST', '/api/capsule/seal', ({ query, body }) => capsules.seal(demoOf(query, body), body.expectedOpensAt));
  on('POST', '/api/capsule/open', ({ query, body }) => capsules.open(demoOf(query, body)));
  on('POST', '/api/capsule/new', ({ query, body }) => capsules.createNew(demoOf(query, body)));
  on('POST', '/api/capsule/demo/reset', () => capsules.resetDemo());
  on('GET', '/api/capsules/:id/content', ({ params }) => capsules.content(params.id));
  on('GET', '/api/capsules/:id/photos/:entry', ({ params, res }) => {
    const { file, type } = capsules.photo(params.id, params.entry);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, no-store' });
    fs.createReadStream(file).pipe(res);
    return undefined;
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Méthode non permise.' });
      return serveStatic(req, res, url.pathname);
    }
    try {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const body = req.method === 'POST' ? await readJson(req) : {};
        const result = await r.handler({ req, res, params, query: url.searchParams, body });
        if (result !== undefined) sendJson(res, 200, result);
        return;
      }
      sendJson(res, 404, { error: 'Adresse inconnue.' });
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) sendJson(res, err.status, { error: err.message, ...err.extra });
      } else {
        console.error(err);
        if (!res.headersSent) sendJson(res, 500, { error: 'Oups, une erreur est survenue.' });
      }
    }
  });

  return { server, db, parties, capsules };
}
