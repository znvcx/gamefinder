// Alertes dans l'application : sortie d'un jeu attendu, baisse de prix.
// Elles sont calculées à la visite (et en arrière-plan pour les abonnés aux e-mails), au plus toutes les six heures,
// en comparant avec le dernier état connu.
import { q, now, tx } from '../db/index.js';
import { jsonParse, pool } from '../lib/util.js';
import { getGame } from '../rawg/api.js';
import { ageAllowed } from './ages.js';
import { pricesFor } from './prices.js';
import { queueMail } from './mail-notify.js';
import { userCurrency, convert, money, getRates } from './currency.js';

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
export function changes(game, prev, state, targetInfo = null) {
  const out = [];
  if (state.released && !prev.released) out.push({ key: `out:g${game.id}`, message: `« ${game.title} » est sorti.` });
  const p = state.price;
  const cur = state.currency || prev.currency || 'USD';
  const sameCurrency = !prev.currency || !state.currency || prev.currency === state.currency;
  const fmt = (v) => (state.currency ? money(v, cur, { approx: !!state.converted }) : dollars(v));

  if (p !== null && state.retail !== null && p < state.retail && sameCurrency && prev.price !== null && prev.price !== undefined && p <= prev.price * 0.9) {
    const record = state.low !== null && p <= state.low;
    out.push({ key: `price:g${game.id}:${p}`, message: `« ${game.title} » passe à ${fmt(p)} chez ${state.store}${record ? ', son prix le plus bas' : ''}.` });
  }

  // Prix cible : franchissement unique, puis désarmé jusqu'à remontée au-dessus.
  if (targetInfo && p !== null) {
    const target = Number(targetInfo.target);
    const matchesLow = !targetInfo.only_low || (state.low !== null && p <= state.low);
    if (Number.isFinite(target) && target > 0) {
      if (p <= target && matchesLow && targetInfo.armed) {
        out.push({
          key: `target:g${game.id}:${p}`,
          message: `« ${game.title} » est sous ton prix cible (${fmt(p)} ≤ ${money(target, cur)})${state.store ? ` chez ${state.store}` : ''}.`,
          disarm: true,
        });
      } else if (p > target && !targetInfo.armed) {
        out.push({ rearm: true });
      }
    }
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
  if (!games.length) return;
  const currency = userCurrency(user);
  const [prices, rates] = await Promise.all([
    pricesFor(games.filter((d) => d.platforms.includes(4)), { currency }).catch(() => new Map()),
    getRates().catch(() => null),
  ]);
  tx(() => {
    const ids = games.map((d) => d.id);
    const placeholders = ids.map(() => '?').join(',');
    const prevMap = new Map(
      q.all(`SELECT game_id, data FROM watch_state WHERE user_id = ? AND game_id IN (${placeholders})`, user.id, ...ids)
        .map((r) => [r.game_id, jsonParse(r.data, null)])
    );
    const targetMap = new Map(
      q.all(`SELECT game_id, target, currency, only_low, armed FROM price_targets WHERE user_id = ? AND game_id IN (${placeholders})`, user.id, ...ids)
        .map((r) => [r.game_id, r])
    );
    for (const d of games) {
      if (!ageAllowed(d, user.max_age)) continue;
      const p = prices.get(d.id);
      const prev = prevMap.get(d.id) ?? null;
      const state = {
        released: !!d.date && d.date <= today(),
        price: p?.price ?? null,
        retail: p?.retail ?? null,
        low: p?.low ?? null,
        store: p?.store || '',
        currency: p?.currency || currency,
        converted: !!p?.converted,
      };
      const rawTarget = targetMap.get(d.id);
      const targetInfo = rawTarget
        ? {
            ...rawTarget,
            target: rawTarget.currency === state.currency ? rawTarget.target : convert(rawTarget.target, rawTarget.currency, state.currency, rates),
          }
        : null;
      // Première observation : on note l'état, sans alerte de baisse (mais une cible peut quand même réarmer).
      if (prev) {
        for (const a of changes(d, prev, state, targetInfo)) {
          if (a.rearm) {
            q.run('UPDATE price_targets SET armed = 1 WHERE user_id = ? AND game_id = ?', user.id, d.id);
            continue;
          }
          // Une sortie n'arrive qu'une fois ; un prix peut revenir au même montant lors d'une autre promotion : le jour distingue les deux.
          // Une alerte du jour enregistrée sans date (avant la mise à jour) garde sa clé, pour ne pas être répétée.
          const undated = a.key.startsWith('out:') || q.one('SELECT 1 FROM alerts WHERE user_id = ? AND key = ? AND created_at >= ?', user.id, a.key, today());
          const key = undated ? a.key : `${a.key}:${today()}`;
          notify(user.id, { key, message: a.message, link: `#/j/${d.id}` });
          if (a.disarm) q.run('UPDATE price_targets SET armed = 0 WHERE user_id = ? AND game_id = ?', user.id, d.id);
        }
      }
      // Prix momentanément illisible : on garde le dernier connu (dans la même devise), pour ne pas manquer la prochaine baisse.
      if (prev && state.price === null && (!prev.currency || prev.currency === state.currency)) {
        state.price = prev.price;
      }
      q.run('INSERT INTO watch_state (user_id, game_id, data) VALUES (?, ?, ?) ON CONFLICT (user_id, game_id) DO UPDATE SET data = excluded.data', user.id, d.id, JSON.stringify(state));
    }
  });
}
