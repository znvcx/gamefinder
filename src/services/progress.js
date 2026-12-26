// Parties suivies : en cours, en pause, abandonnée ou terminée, avec le temps passé.
import { q, now, tx } from '../db/index.js';
import { HttpError, jsonParse, clamp } from '../lib/util.js';
import { ensureGame, writeMarkSync } from './marks.js';

export const STATES = ['playing', 'paused', 'dropped', 'done'];

const shape = (r) => (r ? { state: r.state, hours: r.hours, updatedAt: r.updated_at } : null);
export const progressOf = (userId, id) => shape(q.one('SELECT * FROM progress WHERE user_id = ? AND game_id = ?', userId, id));

export async function setProgress(user, id, body) {
  if (!STATES.includes(body.state)) throw new HttpError(400, 'Suivi invalide.');
  await ensureGame(id);
  const cur = q.one('SELECT hours FROM progress WHERE user_id = ? AND game_id = ?', user.id, id);
  const hasHours = body.hours !== undefined && body.hours !== null && body.hours !== '' && typeof body.hours !== 'boolean' && Number.isFinite(Number(body.hours));
  const hours = hasHours ? clamp(Math.round(Number(body.hours) * 2) / 2, 0, 20_000) : cur?.hours || 0;
  tx(() => {
    q.run(
      `INSERT INTO progress (user_id, game_id, state, hours, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, game_id) DO UPDATE SET state = excluded.state, hours = excluded.hours, updated_at = excluded.updated_at`,
      user.id,
      id,
      body.state,
      hours,
      now()
    );
    // Terminé : il compte comme joué. Commencé : il n'est plus « à jouer ».
    writeMarkSync(user, id, body.state === 'done' ? { played: true } : { wishlist: false });
  });
  return progressOf(user.id, id);
}

export const clearProgress = (user, id) => q.run('DELETE FROM progress WHERE user_id = ? AND game_id = ?', user.id, id);

/** Jeux suivis, avec leur fiche résumée. */
export const progressList = (userId) =>
  q
    .all('SELECT p.*, g.data FROM progress p JOIN games g ON g.id = p.game_id WHERE p.user_id = ? ORDER BY p.updated_at DESC LIMIT 500', userId)
    .map((r) => ({ ...jsonParse(r.data, {}), id: r.game_id, ref: `g${r.game_id}`, progress: shape(r) }));

/** Parties « en cours » dont on n'a plus de nouvelles depuis dix jours : l'accueil demande où elles en sont. */
export const stalled = (userId) =>
  q
    .all("SELECT p.*, g.data FROM progress p JOIN games g ON g.id = p.game_id WHERE p.user_id = ? AND p.state = 'playing' AND p.updated_at < ? ORDER BY p.updated_at DESC LIMIT 2", userId, now(-10 * 86_400_000))
    .map((r) => ({ ...jsonParse(r.data, {}), id: r.game_id, ref: `g${r.game_id}`, since: r.updated_at }));
