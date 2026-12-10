import fs from 'node:fs';
import path from 'node:path';
import { HttpError, uid } from './util.js';

const FAMILY_ID = 1;
const KINDS = ['message', 'photo', 'prediction'];
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Même jour, même heure, un an plus tard (le 29 février devient le 28). */
export function addOneYear(ms) {
  const d = new Date(ms);
  const month = d.getMonth();
  d.setFullYear(d.getFullYear() + 1);
  if (d.getMonth() !== month) d.setDate(0);
  return d.getTime();
}

export function createCapsuleService({ db, dataDir, now = () => Date.now(), demoDelayMs = 2 * 60 * 1000 }) {
  const photoDir = path.join(dataDir, 'capsules');

  const q = {
    active: db.prepare("SELECT * FROM capsules WHERE family_id = ? AND is_demo = ? AND status IN ('draft', 'sealed')"),
    lastOpened: db.prepare("SELECT * FROM capsules WHERE family_id = ? AND is_demo = ? AND status = 'opened' ORDER BY opened_at DESC LIMIT 1"),
    archive: db.prepare("SELECT c.*, (SELECT COUNT(*) FROM capsule_entries e WHERE e.capsule_id = c.id) AS n FROM capsules c WHERE family_id = ? AND is_demo = ? AND status = 'opened' ORDER BY opened_at DESC"),
    byId: db.prepare('SELECT * FROM capsules WHERE id = ?'),
    insert: db.prepare("INSERT INTO capsules (id, family_id, is_demo, status, created_at) VALUES (?, ?, ?, 'draft', ?)"),
    seal: db.prepare("UPDATE capsules SET status = 'sealed', sealed_at = ?, opens_at = ? WHERE id = ? AND status = 'draft'"),
    open: db.prepare("UPDATE capsules SET status = 'opened', opened_at = ? WHERE id = ? AND status = 'sealed' AND opens_at <= ?"),
    entries: db.prepare('SELECT * FROM capsule_entries WHERE capsule_id = ? ORDER BY created_at'),
    entry: db.prepare('SELECT * FROM capsule_entries WHERE id = ? AND capsule_id = ?'),
    addEntry: db.prepare('INSERT INTO capsule_entries (id, capsule_id, author, kind, text, photo_file, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    delEntry: db.prepare('DELETE FROM capsule_entries WHERE id = ?'),
    demoIds: db.prepare('SELECT id FROM capsules WHERE family_id = ? AND is_demo = 1'),
    delCapsule: db.prepare('DELETE FROM capsules WHERE id = ?'),
  };

  const flag = (demo) => (demo ? 1 : 0);

  function opensAtFrom(ts, demo) {
    return demo ? ts + demoDelayMs : addOneYear(ts);
  }

  /** Capsule courante : brouillon ou scellée, sinon la dernière ouverte, sinon un nouveau brouillon. */
  function current(demo) {
    let c = q.active.get(FAMILY_ID, flag(demo)) ?? q.lastOpened.get(FAMILY_ID, flag(demo));
    if (!c) {
      const id = uid(12);
      q.insert.run(id, FAMILY_ID, flag(demo), now());
      c = q.byId.get(id);
    }
    return c;
  }

  // Le contenu n'est accessible que si la capsule a été ouverte, et jamais avant la date fixée par le serveur.
  function contentAllowed(c) {
    return c.status === 'opened' && c.opens_at !== null && now() >= c.opens_at;
  }

  function summary(c) {
    const entries = q.entries.all(c.id);
    const t = now();
    return {
      id: c.id,
      isDemo: Boolean(c.is_demo),
      status: c.status,
      createdAt: c.created_at,
      sealedAt: c.sealed_at,
      opensAt: c.opens_at,
      openedAt: c.opened_at,
      canOpen: c.status === 'sealed' && t >= c.opens_at,
      entryCount: entries.length,
      // Avant l'ouverture, seuls l'auteur et le type sont visibles : le contenu reste une surprise.
      entries: entries.map((e) => ({ id: e.id, author: e.author, kind: e.kind, createdAt: e.created_at })),
    };
  }

  function requireDraft(demo) {
    const c = current(demo);
    if (c.status !== 'draft') {
      throw new HttpError(409, c.status === 'sealed' ? 'La capsule est scellée : impossible d’y toucher.' : 'Crée d’abord une nouvelle capsule.');
    }
    return c;
  }

  function loadCapsule(id) {
    const c = q.byId.get(id);
    if (!c) throw new HttpError(404, 'Capsule introuvable.');
    return c;
  }

  return {
    state(demo) {
      const c = current(demo);
      const t = now();
      return {
        capsule: summary(c),
        archive: q.archive.all(FAMILY_ID, flag(demo)).map((a) => ({ id: a.id, openedAt: a.opened_at, sealedAt: a.sealed_at, entryCount: a.n })),
        opensAtPreview: c.status === 'draft' ? opensAtFrom(t, demo) : null,
        serverNow: t,
      };
    },

    addEntry(demo, { author, kind, text, photo }) {
      const c = requireDraft(demo);
      const name = String(author ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
      if (!name) throw new HttpError(400, 'Indique qui écrit.');
      if (!KINDS.includes(kind)) throw new HttpError(400, 'Type de souvenir inconnu.');
      const body = String(text ?? '').trim().slice(0, 1000);
      let photoFile = null;
      const id = uid(12);
      if (kind === 'photo') {
        const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(String(photo ?? ''));
        if (!m) throw new HttpError(400, 'Ajoute une photo.');
        const bytes = Buffer.from(m[2], 'base64');
        if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) throw new HttpError(400, 'Photo trop lourde (8 Mo maximum).');
        fs.mkdirSync(path.join(photoDir, c.id), { recursive: true });
        photoFile = `${id}.${PHOTO_TYPES[m[1]]}`;
        fs.writeFileSync(path.join(photoDir, c.id, photoFile), bytes);
      } else if (!body) {
        throw new HttpError(400, kind === 'prediction' ? 'Écris ta prédiction.' : 'Écris ton message.');
      }
      q.addEntry.run(id, c.id, name, kind, body || null, photoFile, now());
      return this.state(demo);
    },

    removeEntry(demo, entryId) {
      const c = requireDraft(demo);
      const e = q.entry.get(entryId, c.id);
      if (!e) throw new HttpError(404, 'Souvenir introuvable.');
      if (e.photo_file) fs.rmSync(path.join(photoDir, c.id, e.photo_file), { force: true });
      q.delEntry.run(e.id);
      return this.state(demo);
    },

    /**
     * Scelle la capsule. La date d'ouverture est calculée ici, par le serveur.
     * Si elle s'écarte de plus de 5 minutes de celle affichée à l'écran, on redemande confirmation.
     */
    seal(demo, expectedOpensAt) {
      const c = requireDraft(demo);
      if (!q.entries.all(c.id).length) throw new HttpError(400, 'Ajoute au moins un souvenir avant de sceller.');
      const t = now();
      const opensAt = opensAtFrom(t, demo);
      if (expectedOpensAt != null && Math.abs(Number(expectedOpensAt) - opensAt) > 5 * 60 * 1000) {
        throw new HttpError(409, 'La date d’ouverture a changé, vérifie-la avant de sceller.', { opensAt });
      }
      q.seal.run(t, opensAt, c.id);
      return this.state(demo);
    },

    open(demo) {
      const c = current(demo);
      if (c.status !== 'sealed') throw new HttpError(409, 'Aucune capsule scellée à ouvrir.');
      if (now() < c.opens_at) throw new HttpError(403, 'Patience ! La capsule n’est pas encore prête.', { opensAt: c.opens_at });
      q.open.run(now(), c.id, now());
      return this.state(demo);
    },

    createNew(demo) {
      const active = q.active.get(FAMILY_ID, flag(demo));
      if (active) {
        throw new HttpError(409, active.status === 'sealed' ? 'Une capsule est déjà scellée : attendez son ouverture.' : 'Une capsule est déjà en préparation.');
      }
      q.insert.run(uid(12), FAMILY_ID, flag(demo), now());
      return this.state(demo);
    },

    resetDemo() {
      for (const { id } of q.demoIds.all(FAMILY_ID)) {
        fs.rmSync(path.join(photoDir, id), { recursive: true, force: true });
        q.delCapsule.run(id);
      }
      return this.state(true);
    },

    content(capsuleId) {
      const c = loadCapsule(capsuleId);
      if (!contentAllowed(c)) throw new HttpError(403, 'Contenu verrouillé jusqu’à l’ouverture de la capsule.', { opensAt: c.opens_at });
      return {
        ...summary(c),
        entries: q.entries.all(c.id).map((e) => ({
          id: e.id,
          author: e.author,
          kind: e.kind,
          text: e.text,
          photoUrl: e.photo_file ? `/api/capsules/${c.id}/photos/${e.id}` : null,
          createdAt: e.created_at,
        })),
      };
    },

    photo(capsuleId, entryId) {
      const c = loadCapsule(capsuleId);
      if (!contentAllowed(c)) throw new HttpError(403, 'Photo verrouillée jusqu’à l’ouverture de la capsule.');
      const e = q.entry.get(entryId, c.id);
      if (!e?.photo_file) throw new HttpError(404, 'Photo introuvable.');
      const ext = path.extname(e.photo_file).slice(1);
      return { file: path.join(photoDir, c.id, e.photo_file), type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` };
    },
  };
}
