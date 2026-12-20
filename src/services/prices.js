// Prix des jeux PC chez les revendeurs suivis par CheapShark (sans clé, en dollars).
import { config } from '../config.js';
import { getSetting } from './settings.js';
import { HttpError, pool } from '../lib/util.js';
import { cached, cacheKey, limiter } from '../lib/cached.js';
import { similarity, findGame, steamId } from '../rawg/api.js';

const DAY = 86_400;
const slot = limiter(() => 4);
let pausedUntil = 0;

const shark = (path, params, ttl) =>
  cached(cacheKey('shark:', path, params), ttl, async () => {
    if (pausedUntil > Date.now()) throw new HttpError(502, 'CheapShark demande une pause : les prix reviennent bientôt.');
    const url = new URL(config.sharkBase + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    let res;
    try {
      // CheapShark refuse l'en-tête par défaut de Node : il faut s'annoncer.
      res = await slot(() => fetch(url, { headers: { accept: 'application/json', 'user-agent': config.userAgent }, signal: AbortSignal.timeout(10_000), redirect: 'error' }));
    } catch {
      throw new HttpError(502, 'CheapShark ne répond pas.');
    }
    if (res.status === 429) pausedUntil = Date.now() + Math.max(60, Math.min(3600, Number(res.headers.get('retry-after')) || 300)) * 1000;
    if (!res.ok) {
      res.body?.cancel?.().catch(() => {});
      throw new HttpError(502, `CheapShark a répondu ${res.status}.`);
    }
    return res.json();
  });

export const pricesEnabled = () => getSetting('features.enablePrices') !== false;
const priceTtl = () => Number(getSetting('performance.priceCacheTtl')) || 21_600;

async function storeNames() {
  const list = await shark('/stores', {}, 7 * DAY).catch(() => []);
  return new Map(list.map((s) => [String(s.storeID), s.storeName]));
}

// L'identifiant d'une offre arrive déjà encodé ; l'achat passe par la redirection de CheapShark.
const dealUrl = (id) => (/^[\w%.~-]+$/.test(String(id || '')) ? `https://www.cheapshark.com/redirect?dealID=${id}` : null);

/** Identifiant CheapShark d'un jeu : par son titre exact, sinon par son numéro Steam. */
async function sharkId(game) {
  const list = await shark('/games', { title: game.title, limit: 12 }, 14 * DAY);
  const exact = list.find((g) => similarity(game.title, g.external) === 1);
  if (exact) return exact.gameID;
  const steam = await steamId(game.id).catch(() => null);
  if (!steam) return null;
  return (await shark('/games', { steamAppID: steam }, 14 * DAY))[0]?.gameID || null;
}

function shape(raw, stores) {
  const deals = (raw?.deals || [])
    .map((d) => ({ store: stores.get(String(d.storeID)) || 'Boutique', price: Number(d.price), retail: Number(d.retailPrice), savings: Math.round(Number(d.savings) || 0), url: dealUrl(d.dealID) }))
    .filter((d) => Number.isFinite(d.price) && d.url)
    .sort((a, b) => a.price - b.price);
  if (!deals.length) return null;
  const low = Number(raw.cheapestPriceEver?.price);
  return { ...deals[0], low: raw.cheapestPriceEver && Number.isFinite(low) ? low : null, deals: deals.slice(0, 6) };
}

/** Prix d'une série de jeux ({ id, title }) : Map id → meilleur prix. Un jeu sans offre PC est absent. */
export async function pricesFor(games) {
  const out = new Map();
  if (!pricesEnabled() || !games.length) return out;
  const ids = await pool(games, 4, sharkId);
  const wanted = games.map((g, i) => ({ g, id: ids[i] })).filter((x) => typeof x.id === 'string');
  if (!wanted.length) return out;
  const stores = await storeNames();
  for (let i = 0; i < wanted.length; i += 25) {
    const part = wanted.slice(i, i + 25);
    const data = await shark('/games', { ids: [...new Set(part.map((x) => x.id))].sort().join(',') }, priceTtl()).catch(() => ({}));
    for (const { g, id } of part) {
      const p = shape(data[id], stores);
      if (p) out.set(g.id, p);
    }
  }
  return out;
}

/** Bonnes affaires du moment, parmi les jeux bien notés, reliées à leur fiche RAWG. */
export async function topDeals(n = 30) {
  if (!pricesEnabled()) return [];
  const [list, stores] = await Promise.all([shark('/deals', { onSale: 1, metacritic: 72, steamRating: 75, sortBy: 'Reviews', pageSize: 60 }, priceTtl()), storeNames()]);
  const seen = new Set();
  const unique = [...list]
    .sort((a, b) => Number(a.salePrice) - Number(b.salePrice))
    .filter((d) => !seen.has(d.gameID) && seen.add(d.gameID))
    .sort((a, b) => Number(b.steamRatingCount) - Number(a.steamRatingCount))
    .slice(0, n);
  const found = await pool(unique, 6, (d) => findGame({ title: d.title }));
  return unique.flatMap((d, i) => {
    const c = found[i];
    const url = dealUrl(d.dealID);
    if (!c || c instanceof Error || c.adult || !c.image || !url) return [];
    return [{ ...c, price: { store: stores.get(String(d.storeID)) || 'Boutique', price: Number(d.salePrice), retail: Number(d.normalPrice), savings: Math.round(Number(d.savings) || 0), url } }];
  });
}
