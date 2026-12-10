export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Pas de connexion avec le serveur.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Oups, une erreur est survenue.'), { status: res.status, data });
  return data;
}

/** Abonnement temps réel (Server-Sent Events) ; reconnexion automatique. */
export function listen(url, { onState, onRevoked, onStatus }) {
  const es = new EventSource(url);
  es.addEventListener('state', (e) => onState(JSON.parse(e.data)));
  es.addEventListener('revoked', () => {
    es.close();
    onRevoked?.();
  });
  es.onopen = () => onStatus?.(true);
  es.onerror = () => onStatus?.(false);
  return () => es.close();
}

/**
 * Heure du serveur, estimée sans dépendre de l'horloge de l'appareil :
 * on part de la dernière heure reçue et on ajoute le temps écoulé (performance.now()).
 */
export const serverClock = {
  base: null,
  perf: 0,
  sync(serverNow) {
    if (typeof serverNow !== 'number') return;
    this.base = serverNow;
    this.perf = performance.now();
  },
  now() {
    return this.base == null ? Date.now() : this.base + (performance.now() - this.perf);
  },
};

let gamesPromise;
export function loadGames() {
  gamesPromise ??= api('GET', '/api/games')
    .then((list) => Object.fromEntries(list.map((g) => [g.id, g])))
    .catch((e) => {
      gamesPromise = null;
      throw e;
    });
  return gamesPromise;
}
