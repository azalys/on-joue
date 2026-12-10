import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Erreur de règle de jeu : message affiché tel quel au joueur. */
export class GameError extends HttpError {
  constructor(message) {
    super(400, message);
  }
}

export function uid(length = 12) {
  return crypto.randomBytes(length).toString('base64url').slice(0, length);
}

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans I ni O pour éviter les confusions
export function partyCode(rng = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_LETTERS[Math.floor(rng() * CODE_LETTERS.length)];
  return code;
}

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pick(list, rng = Math.random) {
  return list[Math.floor(rng() * list.length)];
}

export const AGES = ['enfant', 'ado', 'adulte'];

/** Tranche d'âge la plus jeune présente parmi les joueurs. */
export function youngestAge(players) {
  for (const age of AGES) if (players.some((p) => p.age === age)) return age;
  return 'adulte';
}
