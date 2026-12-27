// Informations pratiques issues de la boutique Steam (langues, manette, Steam Deck, avis francophones, config min).
// Sans clé API, mis en cache 7 jours (réglable), tolérant aux pannes et à la limitation de débit.
import { config } from '../config.js';
import { getSetting } from './settings.js';
import { HttpError, cleanText } from '../lib/util.js';
import { cached, cacheKey, limiter } from '../lib/cached.js';
import { steamId } from '../rawg/api.js';

const slot = limiter(() => Math.max(1, Math.min(10, Number(getSetting('performance.steamInfoMaxInflight')) || 3)));
let pausedUntil = 0;

export const steamInfoEnabled = () => getSetting('features.enableSteamInfo') !== false;
const cacheTtl = () => Math.max(3600, Number(getSetting('performance.steamInfoCacheTtl')) || 7 * 86_400);

async function steamFetch(path, params) {
  if (pausedUntil > Date.now()) throw new HttpError(502, 'Steam demande une pause.');
  const base = (config.steamStoreBase || 'https://store.steampowered.com').replace(/\/+$/, '');
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let res;
  try {
    res = await slot(() =>
      fetch(url, {
        headers: { accept: 'application/json', 'user-agent': config.userAgent },
        signal: AbortSignal.timeout(8_000),
        redirect: 'error',
      })
    );
  } catch {
    throw new HttpError(502, 'Steam ne répond pas.');
  }
  if (res.status === 429) pausedUntil = Date.now() + Math.max(60, Math.min(1800, Number(res.headers.get('retry-after')) || 300)) * 1000;
  if (!res.ok) {
    res.body?.cancel?.().catch(() => {});
    throw new HttpError(502, `Steam a répondu ${res.status}.`);
  }
  return res.json();
}

const stripHtml = (s) =>
  String(s || '')
    .replace(/<br\s*\/?>/gi, ', ')
    .replace(/<\/li>/gi, ', ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/,\s*,+/g, ',')
    .trim();

const LANG_CODES = [
  ['fr', /fran[çc]ais|french/i],
  ['en', /anglais|english/i],
  ['de', /allemand|german/i],
  ['es', /espagnol|spanish/i],
  ['it', /italien|italian/i],
  ['pt', /portugais|portuguese/i],
  ['ja', /japonais|japanese/i],
];

/** Analyse le champ HTML `supported_languages` de Steam. */
export function parseLanguages(raw) {
  const cleaned = String(raw || '').replace(/<br[\s\S]*$/i, '');
  const parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const french = { interface: false, audio: false, subtitles: false };
  const codes = new Set();
  const names = [];
  for (const part of parts) {
    const hasAudio = /<strong>\s*\*\s*<\/strong>|\*/.test(part);
    const label = stripHtml(part).replace(/\*+/g, '').trim();
    if (!label) continue;
    names.push(label);
    const isFr = /fran[çc]ais|french/i.test(label);
    if (isFr) {
      french.interface = true;
      french.subtitles = true;
      if (hasAudio) french.audio = true;
    }
    for (const [code, re] of LANG_CODES) if (re.test(label)) codes.add(code);
  }
  return { french, codes: [...codes], list: names.slice(0, 12) };
}

const DECK_MAP = {
  1: 'unsupported',
  2: 'playable',
  3: 'verified',
};

/** Informations pratiques Steam pour un `appId` connu. Renvoie null si indisponible. */
export async function steamInfoByAppId(appId) {
  if (!steamInfoEnabled()) return null;
  const id = String(appId || '').trim();
  if (!/^\d{1,12}$/.test(id)) return null;
  try {
    return await cached(cacheKey('steam:info:', id, {}), cacheTtl(), async () => {
      const [detailsRes, reviewsRes, deckRes] = await Promise.allSettled([
        steamFetch('/api/appdetails', { appids: id, l: 'french' }),
        steamFetch(`/appreviews/${id}`, { json: 1, language: 'french', num_per_page: 0 }),
        steamFetch('/saleaction/ajaxgetdeckappcompatibilityreport', { nAppID: id }),
      ]);
      // Si les trois appels ont échoué (panne ou 429), on lève pour ne pas empoisonner le cache avec null.
      const fulfilled = [detailsRes, reviewsRes, deckRes].filter((r) => r.status === 'fulfilled');
      if (!fulfilled.length) throw detailsRes.reason;
      const detailsVal = detailsRes.status === 'fulfilled' ? detailsRes.value : null;
      const reviewsVal = reviewsRes.status === 'fulfilled' ? reviewsRes.value : null;
      const deckVal = deckRes.status === 'fulfilled' ? deckRes.value : null;
      const entry = detailsVal?.[id];
      const data = entry?.success ? entry.data : null;
      if (!data && !reviewsVal?.query_summary && !deckVal?.results) return null;

      const langInfo = data?.supported_languages ? parseLanguages(data.supported_languages) : { french: { interface: false, audio: false, subtitles: false }, codes: [], list: [] };
      const cats = Array.isArray(data?.categories) ? data.categories.map((c) => Number(c.id)) : [];
      const controllerRaw = String(data?.controller_support || '').toLowerCase();
      const controller = controllerRaw === 'full' ? 'full' : controllerRaw === 'partial' || cats.includes(18) ? 'partial' : data ? 'none' : null;

      const qs = reviewsVal?.query_summary;
      const total = Number(qs?.total_reviews) || 0;
      const positive = Number(qs?.total_positive) || 0;
      const reviews =
        total > 0
          ? {
              total,
              positive,
              percent: Math.round((positive / total) * 100),
              desc: cleanText(qs?.review_score_desc || '', 60),
              language: 'fr',
            }
          : null;

      const deckCat = Number(deckVal?.results?.resolved_category);
      const deck = DECK_MAP[deckCat] || null;
      const minReq = data?.pc_requirements?.minimum ? cleanText(stripHtml(data.pc_requirements.minimum), 420) : '';

      return {
        appId: Number(id),
        url: `https://store.steampowered.com/app/${id}/`,
        french: langInfo.french,
        languageCodes: langInfo.codes,
        languages: langInfo.list,
        controller,
        deck,
        reviews,
        minimumReq: minReq,
        source: 'Steam',
      };
    });
  } catch {
    return null;
  }
}

/** Informations pratiques Steam pour un jeu RAWG (résout son numéro Steam via le cache RAWG). */
export async function steamInfoForGame(gameId) {
  if (!steamInfoEnabled()) return null;
  try {
    const appId = await steamId(gameId);
    if (!appId) return null;
    return await steamInfoByAppId(appId);
  } catch {
    return null;
  }
}
