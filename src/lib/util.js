export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Minuscule, sans accents : pour comparer des mots entre eux. */
export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

export const jsonParse = (s, fallback) => {
  try {
    return s == null ? fallback : JSON.parse(s);
  } catch {
    return fallback;
  }
};

export const truncate = (s, n) => (s && s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s || '');

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** Texte libre venu du client : chaîne, sans caractères de contrôle, bornée. */
export const cleanText = (v, max = 500) =>
  String(v ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);

/** Texte utilisateur pour un prompt encadré par """ : sans sauts de ligne ni """. */
export const promptText = (v, max = 1200) =>
  cleanText(String(v ?? '').replace(/[\r\n]+/g, ' '), max).replace(/"{3,}/g, "'''");

/** Exécute des tâches asynchrones avec au plus `limit` en parallèle ; garde l'ordre des résultats. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try {
        out[k] = await fn(items[k], k);
      } catch (err) {
        out[k] = err instanceof Error ? err : new Error(String(err));
      }
    }
  });
  await Promise.all(workers);
  return out;
}

/** Ouvre un flux NDJSON avec keep-alive optionnel et arrêt propre si le client se déconnecte. */
export function openNdjson(res, { keepAliveMs = 10_000 } = {}) {
  res.status(200);
  res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store' });
  res.flushHeaders();
  const ac = new AbortController();
  const send = (obj) => {
    if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(obj) + '\n');
  };
  const keepAlive = keepAliveMs > 0 ? setInterval(() => send({ type: 'ping' }), keepAliveMs) : null;
  res.on('close', () => {
    if (!res.writableFinished) {
      if (keepAlive) clearInterval(keepAlive);
      ac.abort();
    }
  });
  const close = () => {
    if (keepAlive) clearInterval(keepAlive);
    if (!res.writableEnded) res.end();
  };
  return { send, signal: ac.signal, close };
}
