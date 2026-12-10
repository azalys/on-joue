// Petits outils d'interface partagés par tous les écrans.

const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'textContent', 'innerHTML']);

export function h(sel, props, ...kids) {
  const [tag, ...classes] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
      else if (k === 'style' && typeof v === 'object') {
        for (const [prop, val] of Object.entries(v)) {
          if (prop.startsWith('--')) el.style.setProperty(prop, val);
          else el.style[prop] = val;
        }
      }
      else if (PROPS.has(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false || k === true) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function mount(root, node) {
  root.replaceChildren(node);
}

/** Bouton qui ignore les doubles appuis pendant une action en cours. */
export function btn(label, onClick, cls = '', extra = {}) {
  const b = h('button.btn' + (cls ? '.' + cls.trim().split(/\s+/).join('.') : ''), { type: 'button', ...extra }, label);
  b.addEventListener('click', async (e) => {
    if (b.dataset.busy) return;
    b.dataset.busy = '1';
    try {
      await onClick?.(e);
    } finally {
      delete b.dataset.busy;
    }
  });
  return b;
}

/** Bouton « prochain geste » : petite étiquette au-dessus du libellé. */
export function nextBtn(label, onClick, { hint = null, cls = 'primary big', disabled = false } = {}) {
  return btn([hint ? h('span.next-label', null, hint) : null, label], onClick, cls, { disabled });
}

let toastTimer;
export function toast(message, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), 3200);
}

export function ask(message, { yes = 'Oui', no = 'Annuler', yesCls = 'primary', detail = null } = {}) {
  return new Promise((resolve) => {
    const close = (v) => {
      back.remove();
      resolve(v);
    };
    const back = h(
      'div.modal-back',
      { onclick: (e) => e.target === back && close(false) },
      h('div.modal', { role: 'dialog', 'aria-modal': 'true' },
        h('div.big-text', null, message),
        detail ? h('p.lead', null, detail) : null,
        h('div.actions', null, no ? btn(no, () => close(false)) : null, btn(yes, () => close(true), yesCls)),
      ),
    );
    document.body.append(back);
  });
}

export function show(message, detailNode) {
  return new Promise((resolve) => {
    const back = h('div.modal-back', null,
      h('div.modal', null, h('div.big-text', null, message), detailNode, btn('OK', () => (back.remove(), resolve()), 'primary')));
    document.body.append(back);
  });
}

// ---------- joueurs ----------

export const AGE = {
  enfant: { label: 'Enfant', emoji: '🧒' },
  ado: { label: 'Ado', emoji: '🛹' },
  adulte: { label: 'Adulte', emoji: '☕' },
};
export const AGE_ORDER = ['enfant', 'ado', 'adulte'];

const COLORS = ['#ff5a36', '#3b6cff', '#17a865', '#a64dff', '#ff9f1c', '#e5366e', '#0fa3b1', '#7a5c3e', '#5c6bc0', '#c0392b', '#2e86de', '#8e44ad'];

const assigned = new Map();
/** Couleurs distinctes selon l'ordre des joueurs de la partie. */
export function registerPlayers(players) {
  players.forEach((p, i) => assigned.set(p.id, COLORS[i % COLORS.length]));
}

export function colorOf(id) {
  if (assigned.has(id)) return assigned.get(id);
  let n = 0;
  for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[n % COLORS.length];
}

export function avatar(player, size = '') {
  return h('span.avatar' + (size ? '.' + size : ''), { style: { '--c': colorOf(player.id) }, 'aria-hidden': 'true' }, (player.name || '?').trim()[0]?.toUpperCase());
}

export function byAge(age, texts) {
  return texts[age] ?? texts.adulte;
}

export function youngest(players) {
  return AGE_ORDER.find((a) => players.some((p) => p.age === a)) ?? 'adulte';
}

export function names(list) {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} et ${list.at(-1)}`;
}

export function plural(n, one, many) {
  return `${n} ${n > 1 ? many : one}`;
}

export function pts(n) {
  return `${n} point${Math.abs(n) > 1 ? 's' : ''}`;
}

export function fmtDateTime(ms) {
  const d = new Date(ms);
  const day = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const time = d.toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit' }).replace(':', ' h ');
  return `${day} à ${time}`;
}

export function fmtSeconds(ms) {
  return (ms / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' s';
}

export function beep(freq = 880, duration = 0.25) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = (beep.ctx ??= new Ctx());
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.2, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + duration);
  } catch {
    /* pas de son disponible */
  }
}

export function vibrate(ms = 150) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}

export const store = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* stockage indisponible */
    }
  },
};

// ---------- écrans de tour ----------

/** Écran « Passe la tablette à … » qui protège les informations privées. */
export function passScreen(player, onReady, note = null) {
  return h('div.pass', null,
    avatar(player, 'xl'),
    h('div.title', null, `Passe la tablette à ${player.name}`),
    h('p.lead', null, note ?? byAge(player.age, {
      enfant: 'Les autres, on ferme les yeux ou on regarde ailleurs ! 🙈',
      ado: 'Les autres, on ne regarde pas l’écran. 🙈',
      adulte: 'Les autres détournent le regard. 🙈',
    })),
    btn(`C’est moi, ${player.name} !`, onReady, 'primary big'),
  );
}

/** Le joueur joue sur son téléphone : la tablette n'affiche rien de privé. */
export function phoneWait(player, onUseTablet, what = 'joue sur son téléphone') {
  return h('div.stage', null,
    avatar(player, 'xl'),
    h('div.title', null, `📱 ${player.name} ${what}`),
    h('p.lead', null, player.online ? 'Connecté·e, on attend sa réponse…' : 'Son téléphone semble déconnecté.'),
    onUseTablet ? btn(`Continuer sur la tablette pour ${player.name}`, onUseTablet, 'ghost') : null,
  );
}

/**
 * Écran d'attente : un rond qui tourne, puis, si ça dure, l'erreur réelle et de quoi s'en sortir.
 * Jamais de chargement infini muet.
 */
export function loadingScreen({ since, error = '', actions = [] }) {
  const long = performance.now() - since > 6000;
  return h('div.screen', null, h('div.stage', null,
    h('div.spinner'),
    long ? h('div.title', null, 'Ça met du temps à charger…') : null,
    long ? h('p.lead', null, error ? `Dernière erreur : ${error}` : 'Le serveur ne répond pas encore. Vérifie la connexion (wifi, réseau mobile).') : null,
    long ? h('div.actions', null, btn('🔄 Réessayer', () => location.reload(), 'primary'), actions) : null,
  ));
}

/** Un écran qui plante ne doit pas tout bloquer : on l'explique et on propose de recharger. */
export function crashScreen(err) {
  console.error('Écran impossible à afficher :', err);
  return h('div.stage', null,
    h('div.emoji-xl', null, '😵'),
    h('div.title', null, 'Oups, cet écran n’a pas pu s’afficher.'),
    h('p.lead', null, String(err?.message ?? err)),
    btn('🔄 Recharger', () => location.reload(), 'primary'),
  );
}
