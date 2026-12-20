// Sélection immédiate, sans IA ni coût : sert à l'accueil, à « Choisis pour moi » et au match à plusieurs.
import { pool } from '../lib/util.js';
import { similarTo, discover, trending, popular, acclaimed } from '../rawg/api.js';
import { ref } from '../rawg/normalize.js';
import { groupScore, quality, favourites, editionKey } from '../reco/taste.js';
import { rejectReason, expandPlatforms } from '../reco/rank.js';
import { sanitizeIntent } from '../reco/intent.js';
import { userPlatforms } from './marks.js';

/**
 * Jeux proches de ce que la personne a aimé, et des univers qu'elle a choisis. Renvoie une Map
 * ref → { c, hits } : plus un jeu revient, plus il a de chances de plaire.
 */
export async function neighbours(profile, perPerson = 6) {
  const tally = new Map();
  const add = (c, w) => {
    if (!c.image) return;
    const cur = tally.get(ref(c)) || { c: { ...c, ref: ref(c) }, hits: 0 };
    cur.hits += w;
    tally.set(ref(c), cur);
  };
  const people = [profile, ...(profile.companions || [])];
  const anchors = people.flatMap((p) => [...p.lists.loved, ...p.lists.liked].filter((m) => m.game).slice(0, perPerson));
  const near = await pool(anchors, 3, (m) => similarTo({ ...m.game, id: m.game_id }, 24));
  near.forEach((list, i) => Array.isArray(list) && list.forEach((c, rank) => add(c, (anchors[i].rating === 2 ? 1.4 : 1) - rank * 0.03)));
  const themes = [...new Set(people.flatMap((p) => favourites(p).themes))].slice(0, 5);
  const byTheme = await pool(themes, 3, (t) => discover({ tags: t, ordering: '-added' }, 1, 3 * 86_400));
  for (const list of byTheme) if (Array.isArray(list)) list.forEach((c) => add(c, 0.3));
  return { tally, first: anchors[0] && Array.isArray(near[0]) ? { mark: anchors[0], list: near[0] } : null };
}

/**
 * Jusqu'à n jeux qui respectent les contraintes, les plus adaptés d'abord. Le hasard évite
 * de toujours reproposer les mêmes.
 */
export async function suggest({ user, context, mode = null, hoursMax = null, skip = new Set(), n = 1 }) {
  const { profile, maxAge, limits } = context;
  const intent = sanitizeIntent({ modes: mode ? [mode] : [], hoursMax });
  const platforms = expandPlatforms(userPlatforms(user));
  const { tally } = await neighbours(profile, 4);
  const add = (c, w) => {
    const cur = tally.get(ref(c)) || { c: { ...c, ref: ref(c) }, hits: 0 };
    cur.hits += w;
    tally.set(ref(c), cur);
  };
  // Ce que chacun a mis de côté compte le plus.
  for (const p of [profile, ...(profile.companions || [])]) for (const m of p.lists.wishlist.slice(0, 40)) if (m.game) add({ ...m.game, id: m.game_id }, 1.6);
  for (const r of await Promise.allSettled([trending(), popular(), acclaimed()])) if (r.status === 'fulfilled') for (const c of r.value) add(c, 0);
  const editions = new Set();
  return [...tally.values()]
    .filter(({ c }) => !rejectReason(c, intent, profile, { exclude: skip, maxAge, limits, platforms }))
    // Une durée demandée exclut les jeux dont on ne connaît pas la durée : le tirage doit tenir sa promesse.
    .filter(({ c }) => !hoursMax || c.playtime)
    .map(({ c, hits }) => ({ c, s: groupScore(c, profile) * 2.5 + quality(c) * 0.8 + Math.min(hits, 3) + Math.random() * 0.9 }))
    .sort((a, b) => b.s - a.s)
    .filter(({ c }) => !editions.has(editionKey(c.title)) && editions.add(editionKey(c.title)))
    .slice(0, n)
    .map((x) => x.c);
}
