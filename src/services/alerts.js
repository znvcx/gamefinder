// Alertes dans l'application : sortie d'un jeu attendu, baisse de prix.
// Elles sont calculées à la visite, au plus toutes les six heures, en comparant avec le dernier état connu.
import { q, now, tx } from '../db/index.js';
import { jsonParse, pool } from '../lib/util.js';
import { getGame } from '../rawg/api.js';
import { ageAllowed } from './ages.js';
import { pricesFor } from './prices.js';
import { queueMail } from './mail-notify.js';

const EVERY_MS = 6 * 3600_000;
const RETRY_ON_FAILURE_MS = 15 * 60_000;

export function notify(userId, { key, message, link }) {
  const r = q.run('INSERT OR IGNORE INTO alerts (user_id, key, message, link) VALUES (?, ?, ?, ?)', userId, key, message, link);
  // Une alerte nouvelle part aussi par e-mail pour qui l'a demandé (la clé évite tout doublon).
  if (r.changes) queueMail(userId, { key, title: message, link });
}

export const listAlerts = (userId) =>
  q
    .all('SELECT id, message, link, read_at, created_at FROM alerts WHERE user_id = ? ORDER BY id DESC LIMIT 60', userId)
    .map((a) => ({ id: a.id, message: a.message, link: a.link, read: !!a.read_at, createdAt: a.created_at }));

const today = () => new Date().toISOString().slice(0, 10);
export const dollars = (n) => `${n.toFixed(2).replace('.', ',')} $`;

/** Ce qui a changé entre deux relevés d'un même jeu : liste d'alertes { key, message }. */
export function changes(game, prev, state) {
  const out = [];
  if (state.released && !prev.released) out.push({ key: `out:g${game.id}`, message: `« ${game.title} » est sorti.` });
  const p = state.price;
  if (p !== null && p < state.retail && (prev.price === null || prev.price === undefined ? false : p <= prev.price * 0.9)) {
    const record = state.low !== null && p <= state.low;
    out.push({ key: `price:g${game.id}:${p}`, message: `« ${game.title} » passe à ${dollars(p)} chez ${state.store}${record ? ', son prix le plus bas' : ''}.` });
  }
  return out;
}

export async function refreshAlerts(user) {
  const last = q.one('SELECT alerts_checked_at AS at FROM users WHERE id = ?', user.id)?.at;
  if (last && last > now(-EVERY_MS)) return;
  // Marqué tout de suite : deux requêtes simultanées ne calculent pas deux fois.
  q.run('UPDATE users SET alerts_checked_at = ? WHERE id = ?', now(), user.id);
  const followed = q.all('SELECT game_id AS id FROM marks WHERE user_id = ? AND wishlist = 1 ORDER BY updated_at DESC LIMIT 50', user.id);
  const games = (await pool(followed, 6, (f) => getGame(f.id))).filter((d) => d && !(d instanceof Error));
  if (followed.length && !games.length) {
    q.run('UPDATE users SET alerts_checked_at = ? WHERE id = ?', now(-(EVERY_MS - RETRY_ON_FAILURE_MS)), user.id);
    return;
  }
  const prices = await pricesFor(games.filter((d) => d.platforms.includes(4))).catch(() => new Map());
  tx(() => {
    for (const d of games) {
      if (!ageAllowed(d, user.max_age)) continue;
      const p = prices.get(d.id);
      const prev = jsonParse(q.one('SELECT data FROM watch_state WHERE user_id = ? AND game_id = ?', user.id, d.id)?.data, null);
      const state = { released: !!d.date && d.date <= today(), price: p?.price ?? null, retail: p?.retail ?? null, low: p?.low ?? null, store: p?.store || '' };
      // Première observation : on note l'état, sans alerte.
      if (prev) for (const a of changes(d, prev, state)) notify(user.id, { ...a, link: `#/j/${d.id}` });
      // Prix momentanément illisible : on garde le dernier connu, pour ne pas manquer la prochaine baisse.
      if (prev && state.price === null) state.price = prev.price;
      q.run('INSERT INTO watch_state (user_id, game_id, data) VALUES (?, ?, ?) ON CONFLICT (user_id, game_id) DO UPDATE SET data = excluded.data', user.id, d.id, JSON.stringify(state));
    }
  });
}
