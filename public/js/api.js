/** '/api/parties/x?h=1' -> 'api.php?r=%2Fparties%2Fx&h=1' (fonctionne aussi dans un sous-dossier). */
export function apiUrl(url) {
  if (!url.startsWith('/api/')) return url;
  const [path, query] = url.slice(4).split('?');
  return `api.php?r=${encodeURIComponent(path)}${query ? `&${query}` : ''}`;
}

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(apiUrl(url), {
      credentials: 'same-origin',
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Pas de connexion avec le serveur.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.needFamily) window.dispatchEvent(new CustomEvent('onjoue:needfamily'));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Oups, une erreur est survenue.'), { status: res.status, data });
  return data;
}

/**
 * Mise à jour régulière : l'écran redemande l'état toutes les 1,5 s.
 * Le serveur répond « rien de neuf » (unchanged) tant que l'empreinte h n'a pas changé.
 * 401 / 404 sont définitifs (téléphone déconnecté, partie supprimée) : on s'arrête.
 */
export function poll(url, { onState, onFatal, onStatus, onError, interval = 1500 }) {
  let stopped = false;
  let hash = '';
  let timer = null;
  let failures = 0;
  let lastAction = 0; // instant de la dernière réponse à une action
  async function tick() {
    if (stopped) return;
    const sentAt = performance.now();
    try {
      const data = await api('GET', `${url}${url.includes('?') ? '&' : '?'}h=${hash}`);
      if (stopped) return;
      // Réponse partie avant la dernière action : elle décrit l'état d'avant, on l'ignore
      // (sinon l'écran reviendrait un instant en arrière et un appui pourrait se perdre).
      if (sentAt < lastAction) {
        timer = setTimeout(tick, 200);
        return;
      }
      serverClock.sync(data.serverNow);
      if (!data.unchanged) {
        try {
          onState(data);
          hash = data.h; // mémorisée seulement si l'écran a bien été affiché
        } catch (err) {
          console.error('Affichage impossible :', err); // on réessaiera à la prochaine interrogation
        }
      }
      if (failures) onStatus?.(true);
      failures = 0;
    } catch (e) {
      if (stopped) return;
      if (e.status === 401 || e.status === 404) {
        stopped = true;
        onFatal?.(e);
        return;
      }
      failures += 1;
      onError?.(e);
      if (failures === 2) onStatus?.(false);
    }
    timer = setTimeout(tick, document.hidden ? interval * 4 : interval);
  }
  tick();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    /** Après une action : l'empreinte de la réponse évite de renvoyer la même vue. */
    setHash(h) {
      lastAction = performance.now();
      if (h) hash = h;
    },
  };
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
