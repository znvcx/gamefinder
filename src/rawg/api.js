// Accès de haut niveau à RAWG : fiches, recherches, découverte, studios et jeux voisins.
import { rawg } from './client.js';
import { card, details, stored, imagePath, ref } from './normalize.js';
import { q, now } from '../db/index.js';
import { norm, pool } from '../lib/util.js';
import { THEMES, themesOf } from '../../public/js/vocab.js';

const DAY = 86_400;
const PAGE = 40;
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Fiche complète d'un jeu (et mise à jour de sa version résumée en base). */
export async function getGame(id) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const full = details(await rawg(`/games/${id}`, {}, 7 * DAY));
  q.run(
    'INSERT INTO games (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
    full.id,
    JSON.stringify(stored(full)),
    now()
  );
  return full;
}

/** Liens de boutiques officielles (PC et consoles) connus de RAWG. */
const KNOWN_STORES = {
  1: { name: 'Steam', kind: 'pc' },
  2: { name: 'Xbox Store', kind: 'console' },
  3: { name: 'PlayStation Store', kind: 'console' },
  5: { name: 'GOG', kind: 'pc' },
  6: { name: 'Nintendo eShop', kind: 'console' },
  11: { name: 'Epic Games', kind: 'pc' },
};

export async function storeLinks(id) {
  const { results = [] } = await rawg(`/games/${id}/stores`, {}, 30 * DAY);
  const seen = new Set();
  return results.flatMap((s) => {
    const url = String(s.url || '').trim();
    if (!/^https?:\/\//.test(url)) return [];
    const info = KNOWN_STORES[Number(s.store_id)];
    if (!info || seen.has(info.name)) return [];
    seen.add(info.name);
    return [{ store: info.name, kind: info.kind, url }];
  });
}

/** Numéro Steam d'un jeu, ou null. */
export async function steamId(id) {
  const { results = [] } = await rawg(`/games/${id}/stores`, {}, 30 * DAY);
  return results.map((s) => /store\.steampowered\.com\/app\/(\d+)/.exec(s.url || '')?.[1]).find(Boolean) || null;
}

/** Ce que la page d'un jeu montre en plus : captures, vidéo, série. Un volet en panne n'empêche pas les autres. */
export async function gameExtras(d) {
  const list = (path, when = true) => (when ? rawg(`/games/${d.id}/${path}`, {}, 14 * DAY).then((r) => r.results || []).catch(() => []) : []);
  const [shots, movies, series] = await Promise.all([list('screenshots'), list('movies'), list('game-series', d.seriesCount > 0)]);
  return {
    screenshots: shots.filter((s) => !s.is_deleted && !s.hidden).map((s) => imagePath(s.image)).filter(Boolean).slice(0, 10),
    trailer: movies.map((m) => m.data?.max || m.data?.['480']).find((u) => /^https?:\/\//.test(u || '')) || null,
    series: series.map(card).filter((c) => c.image && !c.adult),
  };
}

// ---------------------------------------------------------------- correspondance de titres

const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' };
const words = (s) =>
  norm(s)
    .replace(/[™®©'’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => ROMAN[w] || w);
const numbers = (w) => w.filter((x) => /^\d{1,2}$/.test(x)).join(',');

/** Ressemblance de deux titres, de 0 à 1. Un numéro d'épisode différent désigne un autre jeu. */
export function similarity(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return 0;
  const [sx, sy] = [x.join(' '), y.join(' ')];
  if (sx === sy) return 1;
  if (numbers(x) !== numbers(y)) return 0;
  if (` ${sx} `.includes(` ${sy} `) || ` ${sy} `.includes(` ${sx} `)) return 0.6 + 0.3 * (Math.min(x.length, y.length) / Math.max(x.length, y.length));
  const set = new Set(x);
  return (y.filter((w) => set.has(w)).length / Math.max(set.size, y.length)) * 0.75;
}

/** Retrouve sur RAWG un jeu cité par l'IA, ou null : c'est le garde-fou contre les titres inventés. */
export async function findGame({ title, year }) {
  if (!title) return null;
  const { results = [] } = await rawg('/games', { search: title, search_precise: true, page_size: 8 }, 14 * DAY);
  let best = null;
  for (const c of results.map(card)) {
    const sim = similarity(title, c.title);
    const gap = year && c.year ? Math.abs(year - c.year) : 0;
    const score = sim - Math.min(gap, 5) * 0.06 + Math.min(c.added, 5000) / 50_000;
    // Titre exact : l'année peut être celle d'un portage ; titre approché : elle doit coller.
    if (sim >= 0.6 && (sim === 1 || gap <= 2) && (!best || score > best.score)) best = { score, c };
  }
  return best?.c || null;
}

// ---------------------------------------------------------------- listes

export async function discover(params, pages = 1, ttl = DAY) {
  const out = [];
  const first = params.page || 1;
  for (let page = first; page < first + pages; page++) {
    const data = await rawg('/games', { exclude_additions: true, page_size: PAGE, ...params, page }, ttl).catch((err) => {
      // Page au-delà de la dernière : RAWG répond 404.
      if (err.status === 404) return { results: [] };
      throw err;
    });
    out.push(...(data.results || []).map(card));
    if (!data.next) break;
  }
  return out.filter((c) => !c.adult);
}

export const trending = () => discover({ dates: `${day(-120)},${day(0)}`, ordering: '-added' });
export const upcoming = () => discover({ dates: `${day(1)},${day(150)}`, ordering: '-added' });
export const popular = (page = 1) => discover({ ordering: '-added', page }, 1, 3 * DAY);
export const acclaimed = (page = 1) => discover({ metacritic: '86,100', ordering: '-added', page }, 1, 3 * DAY);

export async function quickSearch(query) {
  const { results = [] } = await rawg('/games', { search: query, page_size: 10 }, DAY);
  return results.map(card).filter((c) => !c.adult);
}

export async function studio(id) {
  const [d, works] = await Promise.all([rawg(`/developers/${id}`, {}, 7 * DAY), discover({ developers: id, ordering: '-added' }, 2, 3 * DAY)]);
  return { id: d.id, name: d.name || '', count: d.games_count || works.length, image: imagePath(d.image_background), works };
}

// ---------------------------------------------------------------- jeux voisins

/** Parenté de deux jeux : thèmes partagés (ceux de notre vocabulaire comptent plus), puis genres. */
export function kinship(a, b) {
  const total = (list) => list.reduce((s, t) => s + (THEMES[t] ? 1 : 0.35), 0);
  const ta = themesOf(a.tags);
  const tb = themesOf(b.tags);
  const size = Math.sqrt(total(ta) * total(tb)) || 1;
  const genres = new Set([...a.genres, ...b.genres]);
  const common = a.genres.filter((g) => b.genres.includes(g)).length;
  return (total(ta.filter((t) => tb.includes(t))) / size) * 0.7 + (genres.size ? common / genres.size : 0) * 0.3;
}

/**
 * Jeux proches. RAWG réserve ses suggestions à l'offre payante : on part des listes par thème
 * (communes à beaucoup de jeux, donc souvent en cache) et on classe par parenté.
 */
export async function similarTo(game, n = 24) {
  const themes = themesOf(game.tags).slice(0, 3);
  const genre = game.genres.find((g) => g !== 'indie') || game.genres[0];
  const queries = themes.map((t) => ({ tags: t, ordering: '-added' }));
  if (genre && themes[0]) queries.push({ genres: genre, tags: themes[0], ordering: '-rating', metacritic: '70,100' });
  if (!themes.length && genre) queries.push({ genres: genre, ordering: '-added' });
  const lists = await pool(queries, 4, (p) => discover(p, 1, 3 * DAY));
  const seen = new Set([ref(game)]);
  return lists
    .flatMap((l) => (Array.isArray(l) ? l : []))
    .filter((c) => c.image && !seen.has(ref(c)) && seen.add(ref(c)))
    .map((c) => ({ c, s: kinship(game, c) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.c);
}
