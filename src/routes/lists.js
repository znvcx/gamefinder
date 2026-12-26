// Listes personnelles (« Pour les vacances », « À faire en coop »…).
import { Router } from 'express';
import { q, uuid, now, tx } from '../db/index.js';
import { HttpError, cleanText, jsonParse } from '../lib/util.js';
import { ensureGame, markOf } from '../services/marks.js';
import { forAge } from '../services/ages.js';
import { parseId } from '../services/catalog.js';
import { ownList, listItems, listSummaries, MAX_LISTS, MAX_ITEMS } from '../services/lists.js';

export const router = Router();

const listName = (v) => {
  const name = cleanText(v, 60);
  if (!name) throw new HttpError(400, 'Donne un nom à la liste.');
  return name;
};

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
