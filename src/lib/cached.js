// Cache SQLite commun aux bases externes : requêtes identiques fusionnées, copie périmée servie en cas de panne.
import { q } from '../db/index.js';

const pending = new Map();
// Trêve en mémoire (clé → fin en ms) après un échec couvert par une copie périmée ; `expires_at` reste intact pour la purge.
const truces = new Map();
const TRUCE_MS = 60_000;

/** Clé stable : chemin et paramètres triés, sans jamais la clé API. */
export const cacheKey = (prefix, path, params) =>
  `${prefix}${path}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]).sort())}`;

/** Valeur en cache, sinon `load()`. ttl en secondes. */
export async function cached(key, ttl, load) {
  const hit = q.one('SELECT value, expires_at FROM cache WHERE key = ?', key);
  if (hit && hit.expires_at > Date.now()) return JSON.parse(hit.value);
  if (hit && truces.get(key) > Date.now()) return JSON.parse(hit.value);
  truces.delete(key);
  if (pending.has(key)) return pending.get(key);
  const p = (async () => {
    try {
      const data = await load();
      q.run(
        'INSERT INTO cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at',
        key,
        JSON.stringify(data ?? null),
        Date.now() + ttl * 1000
      );
      return data;
    } catch (err) {
      if (!hit || err.status === 404) throw err;
      truces.set(key, Date.now() + TRUCE_MS);
      return JSON.parse(hit.value);
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, p);
  return p;
}

/** File d'attente qui borne le nombre de requêtes simultanées. */
export function limiter(max) {
  let running = 0;
  const queue = [];
  return async (fn) => {
    if (running >= max()) await new Promise((resolve) => queue.push(resolve));
    else running++;
    try {
      return await fn();
    } finally {
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  };
}

let cleanupTimer = null;

/** Purge horaire des entrées expirées depuis plus d'une semaine (elles servent encore de secours entre-temps). */
export function startCacheCleanup() {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    q.run('DELETE FROM cache WHERE expires_at < ?', Date.now() - 7 * 86_400_000);
    for (const [k, until] of truces) if (until <= Date.now()) truces.delete(k);
  }, 3600_000);
  cleanupTimer.unref();
}

export function stopCacheCleanup() {
  if (!cleanupTimer) return;
  clearInterval(cleanupTimer);
  cleanupTimer = null;
}
