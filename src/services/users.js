// Helpers métier liés aux comptes utilisateurs (profil client, langue, jetons de réinitialisation).
import { q, now, tx } from '../db/index.js';
import { config } from '../config.js';
import { sha256, randomToken } from '../lib/crypto.js';
import { jsonParse } from '../lib/util.js';
import { getSetting, rawgStatus, publicConfig, getConfigVersion } from './settings.js';
import { userLimits } from './limits.js';
import { userPlatforms } from './marks.js';
import { sanitizePrefs } from '../reco/taste.js';
import { enginesFor, usedToday, listEngines, hasInstanceAccess, canUseOwnKeys } from './engines.js';
import { askTelemetry } from './telemetry.js';
import { guestTtlMs } from './demo.js';

export const adminExists = () => !!q.one("SELECT 1 FROM users WHERE role = 'admin' AND disabled = 0");

export const validLanguage = (l) => (/^[a-z]{2}-[A-Z]{2}$/.test(String(l || '')) ? String(l) : null);

export function mePayload(userId) {
  const u = q.one('SELECT * FROM users WHERE id = ?', userId);
  const engines = enginesFor(u);
  const own = canUseOwnKeys(u) ? listEngines(u.id).length > 0 : false;
  const quota = u.guest ? (getSetting('demo.allowAi') ? Number(getSetting('demo.guestQuota')) || 0 : 0) : getSetting('dailyQuota');
  const counts = q.one(
    `SELECT SUM(played) AS played, SUM(rating IS NOT NULL) AS rated, SUM(wishlist) AS wishlist, SUM(rating >= 9) AS loved FROM marks WHERE user_id = ?`,
    u.id
  );
  return {
    telemetryAsk: askTelemetry(u.role === 'admin'),
    user: {
      id: u.uuid,
      email: u.email,
      name: u.name,
      role: u.role,
      language: u.language,
      social: !!u.social,
      limits: userLimits(u),
      tasteNote: u.taste_note,
      calibrated: !!u.calibrated,
      createdAt: u.created_at,
      platforms: userPlatforms(u),
      prefs: sanitizePrefs(jsonParse(u.prefs, {})),
      maxAge: u.max_age ?? null,
      sso: !!u.sso_user,
      hasPassword: !!u.password_hash,
      // Compte du portail sans adresse connue (ou déjà prise) : adresse de remplacement, à changer dans les réglages.
      noEmail: u.email.endsWith('@portail.invalid'),
      // Invité de la démonstration : compte jetable, supprimé après une période d'inactivité.
      guest: !!u.guest,
      guestTtlHours: u.guest ? Math.round(guestTtlMs() / 3600_000) : undefined,
    },
    ai: {
      available: engines.chain.length > 0,
      own,
      reason: engines.reason,
      // Faux : ce compte ne peut utiliser que sa propre clé.
      instanceKeys: hasInstanceAccess(u),
      quota: !own && hasInstanceAccess(u) && u.role !== 'admin' && quota > 0 ? { limit: quota, used: usedToday(u.id) } : null,
    },
    counts: { played: counts.played || 0, rated: counts.rated || 0, wishlist: counts.wishlist || 0, loved: counts.loved || 0 },
    instance: {
      name: getSetting('instanceName'),
      userKeys: canUseOwnKeys(u),
      rawg: rawgStatus().configured,
      portal: u.sso_user ? config.sso.portal || null : null,
      configVersion: getConfigVersion(),
      config: publicConfig(),
    },
  };
}

const RESET_TTL = 48 * 3600_000;

/** Crée un lien de réinitialisation (valable 48 h) ; les liens précédents de la personne sont annulés. */
export function createResetToken(userId) {
  const token = randomToken(24);
  const expiresAt = now(RESET_TTL);
  tx(() => {
    q.run('DELETE FROM reset_tokens WHERE user_id = ?', userId);
    q.run('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), userId, expiresAt);
  });
  return { token, path: `#/nouveau-mot-de-passe/${token}`, expiresAt };
}
