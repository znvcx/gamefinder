// Rassembler des candidats réels depuis RAWG, par plusieurs chemins à la fois :
// jeux cités par l'IA (vérifiés un par un), découverte filtrée, « comme X », studios.
import { MODES } from '../../public/js/vocab.js';
import { ref } from '../rawg/normalize.js';
import { findGame, discover, similarTo } from '../rawg/api.js';
import { norm, pool } from '../lib/util.js';
import { favourites } from './taste.js';

/** Ajoute un candidat à la réserve, en cumulant ses provenances. */
function add(reserve, c, source, rank = 0) {
  if (!c || !c.id || c.adult) return;
  const k = ref(c);
  const cur = reserve.get(k);
  if (cur) cur.sources[source] = Math.min(cur.sources[source] ?? Infinity, rank);
  else reserve.set(k, { ...c, ref: k, sources: { [source]: rank } });
}

/** Requêtes de découverte : un thème et un genre à la fois, puis par notoriété et par note. */
export function discoverTasks(intent, profile, platforms) {
  const today = new Date().toISOString().slice(0, 10);
  const base = {
    dates: `${intent.yearFrom || 1970}-01-01,${intent.yearTo ? `${intent.yearTo}-12-31` : today}`,
    ...(platforms.length ? { platforms: platforms.join(',') } : {}),
  };
  let { genres, themes } = intent;
  // Demande sans critère précis (« surprends-moi ») : on part des goûts de la personne.
  if (!genres.length && !themes.length && !intent.similarTo.length && !intent.studios.length) ({ genres, themes } = favourites(profile));
  const modeTag = intent.modes.length ? MODES[intent.modes[0]].tags[0] : null;
  if (intent.priceMax === 0) themes = ['free-to-play', ...themes];
  const genre = genres[0];
  const combos = [];
  for (const t of themes.slice(0, 3)) combos.push({ ...(genre ? { genres: genre } : {}), tags: t });
  for (const g of genres.slice(0, 2)) if (!themes.length || g !== genre) combos.push({ genres: g });
  if (modeTag) combos.push({ ...(genre ? { genres: genre } : {}), tags: modeTag });
  if (!combos.length) combos.push({});
  const quality =
    intent.popularity === 'hidden'
      ? [{ ordering: 'added', metacritic: '75,100' }, { ordering: '-rating' }]
      : intent.popularity === 'mainstream'
        ? [{ ordering: '-added' }]
        : [{ ordering: '-added' }, { ordering: '-metacritic' }];
  return combos.flatMap((c, i) => quality.slice(0, i < 2 ? 2 : 1).map((o) => ({ ...base, ...c, ...o })));
}

async function discoverAll(intent, profile, platforms, reserve, onProgress) {
  const results = await pool(discoverTasks(intent, profile, platforms), 4, async (params) => {
    const list = await discover(params);
    list.forEach((c, i) => add(reserve, c, 'discover', i));
    onProgress?.();
  });
  const failed = results.filter((r) => r instanceof Error);
  if (failed.length && failed.length === results.length) throw failed[0];
}

/** Jeux proposés par l'IA : chacun est retrouvé sur RAWG, ceux qui n'existent pas disparaissent. */
async function verifyCandidates(intent, reserve) {
  const found = await pool(intent.candidates, 6, findGame);
  let verified = 0;
  found.forEach((c, i) => {
    if (c && !(c instanceof Error)) {
      add(reserve, c, 'ai', i);
      verified++;
    }
  });
  return { proposed: intent.candidates.length, verified };
}

async function similarAll(intent, reserve) {
  const anchors = [];
  await pool(intent.similarTo, 3, async (s) => {
    const base = await findGame(s);
    if (!base) return;
    anchors.push(base);
    (await similarTo(base, 40)).forEach((c, i) => add(reserve, c, 'similar', i));
  });
  return anchors;
}

const slugify = (name) => norm(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const studiosAll = (intent, reserve) =>
  pool(intent.studios, 3, async (name) => (await discover({ developers: slugify(name), ordering: '-added' })).forEach((c, i) => add(reserve, c, 'studio', i)));

/** Réserve de candidats (Map ref → carte avec sources). Les erreurs d'un chemin n'arrêtent pas les autres. */
export async function gather(intent, { profile, platforms = [], onProgress } = {}) {
  const reserve = new Map();
  const results = await Promise.allSettled([verifyCandidates(intent, reserve), discoverAll(intent, profile, platforms, reserve, onProgress), similarAll(intent, reserve), studiosAll(intent, reserve)]);
  // Tout a échoué (RAWG injoignable, clé refusée) : on remonte l'erreur plutôt qu'une liste vide.
  const failure = results.find((r) => r.status === 'rejected');
  if (!reserve.size && failure) throw failure.reason;
  const ai = results[0].status === 'fulfilled' ? results[0].value : { proposed: intent.candidates.length, verified: 0 };
  const anchors = results[2].status === 'fulfilled' ? results[2].value : [];
  return { reserve, ai, anchors };
}
