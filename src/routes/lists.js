// Listes personnelles (« Pour les vacances », « À faire en coop »…).
import { Router } from 'express';
import { q, uuid, now, tx } from '../db/index.js';
import { HttpError, cleanText, jsonParse } from '../lib/util.js';
import { ensureGame, markOf } from '../services/marks.js';
import { forAge } from '../services/ages.js';
import { parseId } from './catalog.js';

export const router = Router();

const MAX_LISTS = 100;
const MAX_ITEMS = 1000;

export function ownList(user, id) {
  const l = q.one('SELECT * FROM lists WHERE uuid = ? AND user_id = ?', String(id), user.id);
  if (!l) throw new HttpError(404, 'Cette liste est introuvable.');
  return l;
}

const listName = (v) => {
  const name = cleanText(v, 60);
  if (!name) throw new HttpError(400, 'Donne un nom à la liste.');
  return name;
};

/** Jeux d'une liste, avec leur fiche résumée et l'avis de la personne. */
export function listItems(listId, userId) {
  return q
    .all(
      `SELECT i.game_id, i.added_at, i.position, i.note, g.data, m.played, m.rating, m.wishlist, m.hidden FROM list_items i
       JOIN games g ON g.id = i.game_id
       LEFT JOIN marks m ON m.user_id = ? AND m.game_id = i.game_id
       WHERE i.list_id = ? ORDER BY COALESCE(i.position, 100000), i.added_at DESC LIMIT ${MAX_ITEMS}`,
      userId,
      listId
    )
    .map((r) => ({ ...jsonParse(r.data, {}), id: r.game_id, ref: `g${r.game_id}`, mark: r.played == null ? null : markOf(r), markedAt: r.added_at, position: r.position, note: r.note }));
}

export function listSummaries(userId) {
  const lists = q.all(
    `SELECT l.*, (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id) AS n,
            (SELECT token FROM shares s WHERE s.user_id = l.user_id AND s.kind = 'list' AND s.target = l.uuid) AS share
     FROM lists l WHERE l.user_id = ? ORDER BY l.updated_at DESC`,
    userId
  );
  if (!lists.length) return [];
  const imagesByList = new Map();
  const imageRows = q.all(
    `SELECT i.list_id, g.data FROM (
       SELECT li.list_id, li.game_id, ROW_NUMBER() OVER (PARTITION BY li.list_id ORDER BY li.added_at DESC) AS rn
       FROM list_items li
       JOIN lists l ON l.id = li.list_id
       WHERE l.user_id = ?
     ) i
     JOIN games g ON g.id = i.game_id
     WHERE i.rn <= 4
     ORDER BY i.list_id, i.rn`,
    userId
  );
  for (const r of imageRows) {
    const image = jsonParse(r.data, {}).image;
    if (!image) continue;
    let arr = imagesByList.get(r.list_id);
    if (!arr) imagesByList.set(r.list_id, (arr = []));
    arr.push(image);
  }
  return lists.map((l) => ({
    id: l.uuid,
    name: l.name,
    count: l.n,
    shared: !!l.share,
    images: imagesByList.get(l.id) || [],
  }));
}

router.get('/', (req, res) => res.json({ lists: listSummaries(req.user.id) }));

router.post('/', async (req, res) => {
  const name = listName(req.body.name);
  const overQuota = () => q.one('SELECT COUNT(*) AS n FROM lists WHERE user_id = ?', req.user.id).n >= MAX_LISTS;
  if (overQuota()) throw new HttpError(400, `${MAX_LISTS} listes au plus.`);
  // Créer une liste depuis une fiche : le jeu y entre tout de suite. Il est récupéré avant la création,
  // pour ne pas laisser une liste vide s'il est refusé.
  const first = req.body.item;
  const firstId = first ? parseId(first.id) : null;
  if (first) await ensureGame(firstId);
  const id = uuid();
  // Après l'attente, le quota est revérifié et la liste créée dans la même transaction synchrone.
  tx(() => {
    if (overQuota()) throw new HttpError(400, `${MAX_LISTS} listes au plus.`);
    q.run('INSERT INTO lists (uuid, user_id, name) VALUES (?, ?, ?)', id, req.user.id, name);
    if (first) addItemSync(ownList(req.user, id), firstId);
  });
  res.status(201).json({ list: listSummaries(req.user.id).find((l) => l.id === id) });
});

router.get('/:id', (req, res) => {
  const l = ownList(req.user, req.params.id);
  const share = q.one("SELECT token FROM shares WHERE user_id = ? AND kind = 'list' AND target = ?", req.user.id, l.uuid);
  res.json({ id: l.uuid, name: l.name, createdAt: l.created_at, share: share?.token || null, items: forAge(listItems(l.id, req.user.id), req.user) });
});

router.patch('/:id', (req, res) => {
  const l = ownList(req.user, req.params.id);
  q.run('UPDATE lists SET name = ?, updated_at = ? WHERE id = ?', listName(req.body.name), now(), l.id);
  res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  const l = ownList(req.user, req.params.id);
  tx(() => {
    q.run("DELETE FROM shares WHERE user_id = ? AND kind = 'list' AND target = ?", req.user.id, l.uuid);
    q.run('DELETE FROM lists WHERE id = ?', l.id);
  });
  res.json({ ok: true });
});

function addItemSync(l, id) {
  if (q.one('SELECT COUNT(*) AS n FROM list_items WHERE list_id = ?', l.id).n >= MAX_ITEMS) throw new HttpError(400, `${MAX_ITEMS} jeux au plus par liste.`);
  q.run('INSERT INTO list_items (list_id, game_id) VALUES (?, ?) ON CONFLICT DO NOTHING', l.id, id);
  q.run('UPDATE lists SET updated_at = ? WHERE id = ?', now(), l.id);
}

router.put('/:id/items/:game', async (req, res) => {
  const id = parseId(req.params.game);
  ownList(req.user, req.params.id);
  await ensureGame(id);
  // Relue après l'attente : la liste a pu être supprimée entre-temps.
  addItemSync(ownList(req.user, req.params.id), id);
  res.json({ ok: true });
});

router.delete('/:id/items/:game', (req, res) => {
  const l = ownList(req.user, req.params.id);
  q.run('DELETE FROM list_items WHERE list_id = ? AND game_id = ?', l.id, parseId(req.params.game));
  res.json({ ok: true });
});
