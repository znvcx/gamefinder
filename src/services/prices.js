// Prix des jeux PC chez les revendeurs suivis par CheapShark (sans clé, en dollars).
import { config } from '../config.js';
import { getSetting } from './settings.js';
import { HttpError, pool } from '../lib/util.js';
import { cached, cacheKey, limiter } from '../lib/cached.js';
import { similarity, findGame, steamId } from '../rawg/api.js';
import { getRates, convertPriceObj, isCurrency } from './currency.js';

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
    .map((d) => ({ store: stores.get(String(d.storeID)) || 'Boutique', price: Number(d.price), retail: Number(d.retailPrice), savings: Math.round(Number(d.savings) || 0), url: dealUrl(d.dealID), currency: 'USD' }))
    .filter((d) => Number.isFinite(d.price) && d.url)
    .sort((a, b) => a.price - b.price);
  if (!deals.length) return null;
  const low = Number(raw.cheapestPriceEver?.price);
  return { ...deals[0], low: raw.cheapestPriceEver && Number.isFinite(low) ? low : null, deals: deals.slice(0, 6), currency: 'USD' };
}

const COUNTRY_BY_CURRENCY = { CHF: 'CH', EUR: 'FR', USD: 'US' };
const itadConfigured = () => getSetting('prices.provider') === 'itad' && !!getSetting('prices.itadKey');

async function itadPricesFor(games, targetCurrency = 'EUR') {
  const key = getSetting('prices.itadKey');
  const country = COUNTRY_BY_CURRENCY[String(targetCurrency || 'EUR').toUpperCase()] || 'FR';
  const base = (config.itadBase || 'https://api.isthereanydeal.com').replace(/\/+$/, '');
  const out = new Map();
  const resolved = await pool(games, 3, async (g) => {
    const id = await cached(cacheKey('itad:lookup:', g.id, { t: g.title }), 14 * DAY, async () => {
      const url = `${base}/games/lookup/v1?key=${encodeURIComponent(key)}&title=${encodeURIComponent(g.title)}`;
      const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': config.userAgent }, signal: AbortSignal.timeout(8_000), redirect: 'error' });
      if (!res.ok) throw new HttpError(502, `ITAD ${res.status}`);
      const json = await res.json();
      return json?.found && json?.game?.id ? String(json.game.id) : null;
    }).catch(() => null);
    return id ? { g, id } : null;
  });
  const wanted = resolved.filter(Boolean);
  if (!wanted.length) return out;
  const ids = [...new Set(wanted.map((x) => x.id))];
  const overview = await cached(cacheKey('itad:prices:', country, { ids: ids.slice().sort().join(',') }), priceTtl(), async () => {
    const res = await fetch(`${base}/games/prices/v3?key=${encodeURIComponent(key)}&country=${country}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': config.userAgent },
      body: JSON.stringify(ids),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (!res.ok) throw new HttpError(502, `ITAD ${res.status}`);
    return res.json();
  });
  const byId = new Map((Array.isArray(overview) ? overview : []).map((row) => [String(row.id), row]));
  for (const { g, id } of wanted) {
    const row = byId.get(id);
    const deals = (row?.deals || [])
      .map((d) => {
        const price = Number(d?.price?.amount);
        const retail = Number(d?.regular?.amount ?? price);
        const cur = isCurrency(d?.price?.currency) ? d.price.currency.toUpperCase() : targetCurrency;
        const url = /^https?:\/\//.test(d?.url || '') ? d.url : null;
        return { store: d?.shop?.name || 'Boutique', price, retail, savings: Math.round(Number(d?.cut) || 0), url, currency: cur };
      })
      .filter((d) => Number.isFinite(d.price) && d.url)
      .sort((a, b) => a.price - b.price);
    if (!deals.length) continue;
    const low = Number(row?.historyLow?.all?.amount);
    out.set(g.id, { ...deals[0], low: Number.isFinite(low) ? low : null, deals: deals.slice(0, 6) });
  }
  return out;
}

/** Prix d'une série de jeux ({ id, title }) : Map id → meilleur prix. Un jeu sans offre PC est absent. */
export async function pricesFor(games, { currency = null } = {}) {
  const out = new Map();
  if (!pricesEnabled() || !games.length) return out;
  if (itadConfigured()) {
    try {
      const itadOut = await itadPricesFor(games, currency || 'EUR');
      if (itadOut.size) {
        if (!currency) return itadOut;
        const rates = await getRates();
        return new Map([...itadOut].map(([id, p]) => [id, convertPriceObj(p, currency, rates)]));
      }
    } catch (err) {
      // Repli automatique sur CheapShark si IsThereAnyDeal échoue (sans jamais journaliser l'URL ni la clé).
      const reason = /^ITAD \d{3}$/.test(err?.message || '')
        ? err.message
        : err?.name === 'TimeoutError'
          ? 'délai dépassé'
          : err?.code || 'erreur réseau';
      console.warn(`[prix] IsThereAnyDeal indisponible (${reason}), repli sur CheapShark.`);
    }
  }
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
  if (!currency) return out;
  const rates = await getRates();
  return new Map([...out].map(([id, p]) => [id, convertPriceObj(p, currency, rates)]));
}

/** Bonnes affaires du moment, parmi les jeux bien notés, reliées à leur fiche RAWG. */
export async function topDeals(n = 30, { currency = null } = {}) {
  if (!pricesEnabled()) return [];
  const [list, stores] = await Promise.all([shark('/deals', { onSale: 1, metacritic: 72, steamRating: 75, sortBy: 'Reviews', pageSize: 60 }, priceTtl()), storeNames()]);
  const seen = new Set();
  const unique = [...list]
    .sort((a, b) => Number(a.salePrice) - Number(b.salePrice))
    .filter((d) => !seen.has(d.gameID) && seen.add(d.gameID))
    .sort((a, b) => Number(b.steamRatingCount) - Number(a.steamRatingCount))
    .slice(0, n);
  const found = await pool(unique, 6, (d) => findGame({ title: d.title }));
  const rates = currency ? await getRates() : null;
  return unique.flatMap((d, i) => {
    const c = found[i];
    const url = dealUrl(d.dealID);
    if (!c || c instanceof Error || c.adult || !c.image || !url) return [];
    const raw = { store: stores.get(String(d.storeID)) || 'Boutique', price: Number(d.salePrice), retail: Number(d.normalPrice), savings: Math.round(Number(d.savings) || 0), url, currency: 'USD' };
    return [{ ...c, price: currency ? convertPriceObj(raw, currency, rates) : raw }];
  });
}
