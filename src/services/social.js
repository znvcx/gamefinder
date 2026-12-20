// Les autres personnes de l'instance. Rien n'est partagé sans accord : il faut s'être rendu visible
// (réglages) pour voir les autres, chercher à plusieurs ou se conseiller des jeux.
import { q } from '../db/index.js';
import { HttpError } from '../lib/util.js';
import { buildProfile } from '../reco/taste.js';
import { userLimits, mergeLimits } from './limits.js';

export function members(user) {
  if (!user.social) return [];
  return q.all('SELECT uuid AS id, name FROM users WHERE social = 1 AND disabled = 0 AND id <> ? ORDER BY name COLLATE NOCASE LIMIT 100', user.id);
}

/** Comptes désignés par leur identifiant public. strict : refuse dès qu'un n'est pas disponible. */
export function resolveCompanions(user, ids, { strict = true } = {}) {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(String))].slice(0, 6);
  if (!wanted.length) return [];
  const rows = user.social ? wanted.map((id) => q.one('SELECT * FROM users WHERE uuid = ? AND social = 1 AND disabled = 0 AND id <> ?', id, user.id)).filter(Boolean) : [];
  if (strict && rows.length !== wanted.length) throw new HttpError(400, "Une de ces personnes n'est plus disponible pour jouer à plusieurs.");
  return rows;
}

/**
 * Profil et contraintes d'une recherche à plusieurs : ce que quelqu'un a joué ou détesté est écarté,
 * l'âge le plus bas et toutes les limites s'appliquent. La liste « à jouer » des compagnons n'est pas lue.
 */
export function groupContext(user, companions = []) {
  const profile = buildProfile(user);
  const others = companions.map((u) => buildProfile(u, { wishlist: false }));
  for (const p of others) {
    for (const r of p.played) profile.played.add(r);
    for (const t of p.playedTitles) profile.playedTitles.add(t);
    for (const r of p.disliked) profile.disliked.add(r);
  }
  profile.companions = others;
  const ages = [user, ...companions].map((u) => u.max_age).filter((a) => a !== null && a !== undefined);
  return { profile, maxAge: ages.length ? Math.min(...ages) : null, limits: mergeLimits([user, ...companions].map(userLimits)) };
}
