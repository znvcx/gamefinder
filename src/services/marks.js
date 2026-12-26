// Avis d'une personne sur un jeu (joué, note sur 10, à jouer, écarté), partagés par les fiches, l'accueil et l'import.
import { q, now, tx } from '../db/index.js';
import { HttpError, jsonParse } from '../lib/util.js';
import { getGame } from '../rawg/api.js';
import { ref } from '../rawg/normalize.js';
import { isRating } from '../../public/js/score.js';

export const markOf = (m) => (m ? { played: !!m.played, rating: m.rating, wishlist: !!m.wishlist, hidden: !!m.hidden } : null);
export const marksMap = (userId) => new Map(q.all('SELECT * FROM marks WHERE user_id = ?', userId).map((m) => [`g${m.game_id}`, m]));
export const withMarks = (list, marks) => list.map((c) => ({ ...c, ref: ref(c), mark: markOf(marks.get(ref(c))) }));

/** Machines choisies par la personne (identifiants RAWG). */
export const sanitizePlatforms = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((x) => Number.isInteger(x) && x > 0 && x < 1e6))].slice(0, 20);
export const userPlatforms = (u) => sanitizePlatforms(jsonParse(u?.platforms, []));

export const storedGame = (id) => {
  const r = q.one('SELECT data FROM games WHERE id = ?', id);
  return r ? { ...jsonParse(r.data, {}), id } : null;
};

/** La fiche résumée sert à la bibliothèque et au profil de goût : on s'assure qu'elle est en base. */
export async function ensureGame(id) {
  if (!q.one('SELECT 1 FROM games WHERE id = ?', id)) await getGame(id);
}

/** Applique un avis en base en supposant la fiche déjà présente dans `games`. */
export function writeMarkSync(user, id, b) {
  const cur = q.one('SELECT * FROM marks WHERE user_id = ? AND game_id = ?', user.id, id) || { played: 0, rating: null, wishlist: 0, hidden: 0 };
  const next = { ...cur };
  if (b.rating !== undefined) {
    if (b.rating !== null && !isRating(b.rating)) throw new HttpError(400, 'La note va de 1 à 10.');
    next.rating = b.rating;
    // Donner son avis, c'est y avoir joué : le jeu quitte la liste « à jouer ».
    if (b.rating !== null) Object.assign(next, { played: 1, wishlist: 0, hidden: 0 });
  }
  if (b.played !== undefined) {
    next.played = b.played ? 1 : 0;
    if (next.played) next.wishlist = 0;
    else next.rating = null;
  }
  if (b.wishlist !== undefined) {
    next.wishlist = b.wishlist ? 1 : 0;
    if (next.wishlist) next.hidden = 0;
  }
  if (b.hidden !== undefined) {
    next.hidden = b.hidden ? 1 : 0;
    if (next.hidden) next.wishlist = 0;
  }
  return tx(() => {
    if (!next.played && next.rating == null && !next.wishlist && !next.hidden) {
      q.run('DELETE FROM marks WHERE user_id = ? AND game_id = ?', user.id, id);
      q.run('DELETE FROM price_targets WHERE user_id = ? AND game_id = ?', user.id, id);
      return null;
    }
    if (!next.wishlist) q.run('DELETE FROM price_targets WHERE user_id = ? AND game_id = ?', user.id, id);
    q.run(
      `INSERT INTO marks (user_id, game_id, played, rating, wishlist, hidden, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, game_id) DO UPDATE SET played = excluded.played, rating = excluded.rating, wishlist = excluded.wishlist,
       hidden = excluded.hidden, updated_at = excluded.updated_at`,
      user.id,
      id,
      next.played,
      next.rating,
      next.wishlist,
      next.hidden,
      b.at || now()
    );
    return markOf(next);
  });
}

/** Applique un avis (rating de 1 à 10, played, wishlist, hidden) et renvoie la marque résultante. */
export async function writeMark(user, id, b) {
  if (b.rating !== undefined && b.rating !== null && !isRating(b.rating)) throw new HttpError(400, 'La note va de 1 à 10.');
  await ensureGame(id);
  return writeMarkSync(user, id, b);
}
