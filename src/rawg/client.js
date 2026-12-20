// Client RAWG : cache SQLite, parallélisme borné, et compte des requêtes du mois (l'offre gratuite en accorde 20 000).
import { q } from '../db/index.js';
import { config } from '../config.js';
import { rawgKey, getSetting } from '../services/settings.js';
import { HttpError } from '../lib/util.js';
import { cached, cacheKey, limiter } from '../lib/cached.js';

export class RawgError extends HttpError {}

const slot = limiter(() => Math.max(2, Math.min(20, Number(getSetting('performance.rawgMaxInflight')) || 8)));
const month = () => new Date().toISOString().slice(0, 7);
export const rawgCalls = () => q.one('SELECT calls FROM api_calls WHERE month = ?', month())?.calls || 0;

async function fetchJson(path, params, key = rawgKey()) {
  if (!key) throw new RawgError(503, "La base de jeux n'est pas encore branchée : un administrateur doit saisir une clé RAWG.");
  const url = new URL(config.rawgBase + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  url.searchParams.set('key', key);
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await slot(() => {
        q.run('INSERT INTO api_calls (month, calls) VALUES (?, 1) ON CONFLICT (month) DO UPDATE SET calls = calls + 1', month());
        return fetch(url, { headers: { accept: 'application/json', 'user-agent': config.userAgent }, signal: AbortSignal.timeout(12_000), redirect: 'error' });
      });
    } catch (err) {
      if (attempt < 2) continue;
      throw new RawgError(502, `RAWG ne répond pas (${err.name === 'TimeoutError' ? 'délai dépassé' : 'réseau'}).`);
    }
    if (res.ok) {
      try {
        return await res.json();
      } catch {
        throw new RawgError(502, 'RAWG a renvoyé une réponse illisible.');
      }
    }
    res.body?.cancel?.().catch(() => {});
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, Math.min(5, Number(res.headers.get('retry-after')) || attempt + 1) * 1000));
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new RawgError(503, 'RAWG refuse la clé configurée : un administrateur doit la vérifier (ou le quota du mois est épuisé).');
    if (res.status === 404) throw new RawgError(404, 'Ce jeu est introuvable sur RAWG.');
    if (res.status === 429) throw new RawgError(502, 'RAWG est saturé, réessaie dans un instant.');
    throw new RawgError(502, `RAWG a répondu ${res.status}.`);
  }
}

/** GET RAWG avec cache. ttl en secondes. */
export const rawg = (path, params = {}, ttl) =>
  cached(cacheKey('rawg:', path, params), ttl ?? (Number(getSetting('performance.rawgCacheTtl')) || 86_400), () => fetchJson(path, params));

/** Vérifie une clé avant de l'enregistrer (sans cache). */
export const testKey = async (key) => Array.isArray((await fetchJson('/genres', { page_size: 1 }, key))?.results);
