// Helpers métier pour les listes personnelles de jeux.
import { q } from '../db/index.js';
import { HttpError, jsonParse } from '../lib/util.js';
import { markOf } from './marks.js';

export const MAX_LISTS = 100;
export const MAX_ITEMS = 1000;

export function ownList(user, id) {
  const l = q.one('SELECT * FROM lists WHERE uuid = ? AND user_id = ?', String(id), user.id);
  if (!l) throw new HttpError(404, 'Cette liste est introuvable.');
  return l;
}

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
