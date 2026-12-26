// Mode démonstration : des comptes invités jetables, sans adresse e-mail, pour essayer l'application en un clic.
// Plafonds par adresse IP et pour toute l'instance, IA coupée ou limitée, suppression automatique.
import { q, now } from '../db/index.js';
import { HttpError } from '../lib/util.js';
import { getSetting } from './settings.js';

export const demoEnabled = () => getSetting('behavior.demoMode') === true;
export const guestTtlMs = () => Math.max(1, Number(getSetting('demo.guestTtlHours')) || 24) * 3600_000;
const today = () => new Date().toISOString().slice(0, 10);

/** Comptes invités ouverts aujourd'hui. Compté à part : un invité supprimé compte toujours dans la journée. */
export const guestsToday = () => q.one('SELECT guests FROM demo_days WHERE day = ?', today())?.guests || 0;

/** Réserve une place d'invité pour aujourd'hui, ou refuse si la démo est complète. */
export function reserveGuestSlot() {
  const max = Number(getSetting('demo.maxGuestsPerDay')) || 200;
  if (guestsToday() >= max) throw new HttpError(429, 'La démonstration est complète pour aujourd’hui. Reviens demain, ou crée un compte.');
  q.run('INSERT INTO demo_days (day, guests) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET guests = guests + 1', today());
}

/**
 * Supprime les invités inactifs depuis plus longtemps que leur durée de vie, ou dont la session a expiré
 * (ils ne peuvent plus y revenir). Tout ce qui leur appartient part avec eux (clés étrangères en cascade).
 */
export function purgeGuests() {
  const r = q.run(
    `DELETE FROM users WHERE guest = 1 AND (COALESCE(last_seen_at, created_at) < ?
       OR NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = users.id AND s.expires_at > ?))`,
    now(-guestTtlMs()),
    now()
  );
  q.run('DELETE FROM demo_days WHERE day < ?', new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10));
  if (r.changes) console.log(`[démo] ${r.changes} compte${r.changes > 1 ? 's' : ''} invité${r.changes > 1 ? 's' : ''} supprimé${r.changes > 1 ? 's' : ''}.`);
  return r.changes;
}

let cleanupTimer = null;

/** Nettoyage au démarrage puis tous les quarts d'heure (même si le mode démo a été coupé entre-temps). */
export function startGuestCleanup() {
  if (cleanupTimer) return;
  purgeGuests();
  cleanupTimer = setInterval(purgeGuests, 15 * 60_000);
  cleanupTimer.unref();
}

export function stopGuestCleanup() {
  if (!cleanupTimer) return;
  clearInterval(cleanupTimer);
  cleanupTimer = null;
}

/** Ce qu'un invité ne peut pas faire : un message qui l'invite à créer son compte. */
export function denyGuests(req, _res, next) {
  if (req.user?.guest) throw new HttpError(403, 'Crée un compte pour utiliser cette fonction : ton essai et tes avis seront gardés.');
  next();
}
