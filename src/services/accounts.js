// Données de compte : pour chaque table et colonne personnelle, sa règle de fusion (rattachement d'un compte
// du portail à un compte classique) et d'export. Toute nouvelle table ou colonne de schema.sql se déclare ici :
// test/accounts.test.js échoue sinon.
import { q } from '../db/index.js';
import { jsonParse } from '../lib/util.js';
import { mePayload } from './users.js';

const titled = (rows) => rows.map(({ data, ...r }) => {
  const g = jsonParse(data, {});
  return { title: g.title || null, year: g.year || null, ...r };
});

/** Change le propriétaire des lignes. En cas de doublon, celle de l'ancien compte prime (l'autre part avec le compte supprimé). */
const move = (table, ...columns) => (from, to) => {
  for (const column of columns) q.run(`UPDATE OR IGNORE ${table} SET ${column} = ? WHERE ${column} = ?`, to, from);
};

/**
 * columns : les colonnes qui désignent un compte. merge : null = abandonné avec le compte supprimé.
 * exports : { clé du fichier d'export: lecture }, vide = rien à exporter. L'ordre de la liste est celui de la fusion.
 */
export const ACCOUNT_TABLES = [
  {
    table: 'marks',
    columns: ['user_id'],
    merge: (from, to) =>
      q.run(
        `INSERT OR IGNORE INTO marks (user_id, game_id, played, rating, wishlist, hidden, updated_at)
         SELECT ?, game_id, played, rating, wishlist, hidden, updated_at FROM marks WHERE user_id = ?`,
        to,
        from
      ),
    exports: {
      marks: (id) =>
        titled(q.all('SELECT m.game_id AS gameId, m.played, m.rating, m.wishlist, m.hidden, m.updated_at AS updatedAt, g.data FROM marks m LEFT JOIN games g ON g.id = m.game_id WHERE m.user_id = ?', id))
          .map((m) => ({ ...m, played: !!m.played, wishlist: !!m.wishlist, hidden: !!m.hidden })),
    },
  },
  {
    table: 'lists',
    columns: ['user_id'],
    merge: move('lists', 'user_id'),
    exports: {
      lists: (id) =>
        q.all('SELECT id, name FROM lists WHERE user_id = ? ORDER BY updated_at DESC', id).map((l) => ({
          name: l.name,
          items: titled(q.all('SELECT i.game_id AS gameId, i.position, i.note, i.added_at AS addedAt, g.data FROM list_items i JOIN games g ON g.id = i.game_id WHERE i.list_id = ? ORDER BY COALESCE(i.position, 999999), i.added_at DESC', l.id)),
        })),
    },
  },
  // Les éléments suivent leur liste, et sont exportés avec elle.
  { table: 'list_items', columns: [], merge: null, exports: {} },
  {
    table: 'searches',
    columns: ['user_id'],
    merge: move('searches', 'user_id'),
    exports: { searches: (id) => q.all('SELECT prompt, created_at FROM searches WHERE user_id = ? ORDER BY id', id) },
  },
  {
    table: 'progress',
    columns: ['user_id'],
    merge: move('progress', 'user_id'),
    exports: { progress: (id) => titled(q.all('SELECT p.game_id AS gameId, p.state, p.hours, p.updated_at AS updatedAt, g.data FROM progress p LEFT JOIN games g ON g.id = p.game_id WHERE p.user_id = ?', id)) },
  },
  {
    table: 'recos',
    columns: ['from_id', 'to_id'],
    merge: move('recos', 'from_id', 'to_id'),
    exports: {
      recommendations: (id) => titled(q.all('SELECT r.game_id AS gameId, r.note, r.created_at AS createdAt, g.data FROM recos r LEFT JOIN games g ON g.id = r.game_id WHERE r.from_id = ?', id)),
      recommendationsReceived: (id) => titled(q.all('SELECT r.game_id AS gameId, r.note, r.created_at AS createdAt, g.data FROM recos r LEFT JOIN games g ON g.id = r.game_id WHERE r.to_id = ?', id)),
    },
  },
  {
    // Prix cibles : gardés seulement pour les jeux qui restent en liste d'envies après fusion des avis (après marks).
    table: 'price_targets',
    columns: ['user_id'],
    merge: (from, to) =>
      q.run(
        `INSERT OR IGNORE INTO price_targets (user_id, game_id, target, currency, only_low, armed, created_at)
         SELECT ?, pt.game_id, pt.target, pt.currency, pt.only_low, pt.armed, pt.created_at
         FROM price_targets pt
         JOIN marks m ON m.user_id = ? AND m.game_id = pt.game_id AND m.wishlist = 1
         WHERE pt.user_id = ?`,
        to,
        to,
        from
      ),
    exports: {
      priceTargets: (id) =>
        titled(q.all('SELECT t.game_id AS gameId, t.target, t.currency, t.only_low AS onlyLow, t.armed, t.created_at AS createdAt, g.data FROM price_targets t LEFT JOIN games g ON g.id = t.game_id WHERE t.user_id = ?', id))
          .map((t) => ({ ...t, onlyLow: !!t.onlyLow, armed: !!t.armed })),
    },
  },
  {
    table: 'alerts',
    columns: ['user_id'],
    merge: move('alerts', 'user_id'),
    exports: { alerts: (id) => q.all('SELECT message, link, read_at AS readAt, created_at AS createdAt FROM alerts WHERE user_id = ? ORDER BY id', id) },
  },
  // État technique des jeux suivis.
  { table: 'watch_state', columns: ['user_id'], merge: move('watch_state', 'user_id'), exports: {} },
  {
    table: 'ai_engines',
    columns: ['user_id'],
    merge: (from, to) => {
      if (q.one('SELECT 1 FROM ai_engines WHERE user_id = ?', to)) q.run('UPDATE ai_engines SET is_default = 0 WHERE user_id = ?', from);
      move('ai_engines', 'user_id')(from, to);
    },
    // Jamais la clé, même chiffrée.
    exports: { aiEngines: (id) => q.all('SELECT provider, model, label, created_at AS createdAt FROM ai_engines WHERE user_id = ? ORDER BY id', id) },
  },
  {
    table: 'usage',
    columns: ['user_id'],
    merge: move('usage', 'user_id'),
    exports: { aiUsage: (id) => q.all('SELECT kind, input, output, cost, created_at AS createdAt FROM usage WHERE user_id = ? ORDER BY id', id) },
  },
  {
    table: 'shares',
    columns: ['user_id'],
    merge: move('shares', 'user_id'),
    // Sans le jeton, qui suffit à lire le partage.
    exports: { shares: (id) => q.all('SELECT kind, target, created_at AS createdAt FROM shares WHERE user_id = ?', id) },
  },
  { table: 'matches', columns: ['host_id'], merge: move('matches', 'host_id'), exports: {} },
  {
    table: 'match_members',
    columns: ['user_id'],
    merge: move('match_members', 'user_id'),
    exports: {
      matches: (id) =>
        q.all('SELECT m.uuid AS id, m.host_id = x.user_id AS host, m.created_at AS createdAt FROM match_members x JOIN matches m ON m.id = x.match_id WHERE x.user_id = ?', id)
          .map((m) => ({ ...m, host: !!m.host })),
    },
  },
  {
    table: 'match_votes',
    columns: ['user_id'],
    merge: move('match_votes', 'user_id'),
    exports: {
      matchVotes: (id) =>
        q.all('SELECT m.uuid AS matchId, v.ref, v.yes FROM match_votes v JOIN matches m ON m.id = v.match_id WHERE v.user_id = ?', id)
          .map((v) => ({ ...v, yes: !!v.yes })),
    },
  },
  {
    // Le mode choisi suit la personne, pas la confirmation de l'adresse : sinon des envois suspendus après un
    // changement d'adresse reprendraient si l'ancien compte utilise l'adresse confirmée auparavant.
    table: 'mail_prefs',
    columns: ['user_id'],
    merge: (from, to) => {
      q.run("UPDATE mail_prefs SET confirmed_email = '' WHERE user_id = ?", from);
      move('mail_prefs', 'user_id')(from, to);
    },
    exports: { emailNotifications: (id) => q.all('SELECT mode, confirmed_email AS confirmedEmail, updated_at AS updatedAt FROM mail_prefs WHERE user_id = ?', id) },
  },
  // File d'envoi : seuls les e-mails déjà envoyés sont repris, pour ne pas annoncer deux fois la même chose. Ceux en
  // attente partent avec le compte supprimé : ils ne doivent pas être envoyés sur la foi du consentement de l'autre compte.
  {
    table: 'mail_outbox',
    columns: ['user_id'],
    merge: (from, to) => q.run('UPDATE OR IGNORE mail_outbox SET user_id = ? WHERE user_id = ? AND sent_at IS NOT NULL', to, from),
    exports: {},
  },
  // Appareils connectés et liens de réinitialisation : propres au compte supprimé, jamais transférés.
  { table: 'sessions', columns: ['user_id'], merge: null, exports: { devices: (id) => q.all('SELECT device, via, created_at AS createdAt, last_used_at AS lastUsedAt FROM sessions WHERE user_id = ?', id) } },
  { table: 'reset_tokens', columns: ['user_id'], merge: null, exports: {} },
  // Journal d'administration : l'auteur des modifications reste connu.
  { table: 'settings_audit', columns: ['user_id'], merge: move('settings_audit', 'user_id'), exports: {} },
];

/** Tables sans donnée rattachée à un compte. */
export const SHARED_TABLES = ['settings', 'games', 'api_calls', 'cache', 'steam_map', 'demo_days', 'onboarding_stats'];

/** Valeur du compte du portail reprise si l'ancien compte a encore la valeur par défaut. */
const ifDefault = (column, empty) => ({ sql: `CASE WHEN ${column} = '${empty}' THEN ? ELSE ${column} END`, params: (me) => [me[column] || empty] });

/**
 * Colonnes de users : 'target' = celle de l'ancien compte est gardée, sinon la règle de fusion.
 * L'export du profil passe par mePayload (rubrique account).
 */
export const USER_COLUMNS = {
  id: 'target',
  uuid: 'target',
  email: 'target',
  name: 'target',
  password_hash: 'target',
  role: { sql: "CASE WHEN ? = 'admin' THEN 'admin' ELSE role END", params: (me) => [me.role] },
  disabled: 'target',
  instance_keys: 'target',
  language: 'target',
  taste_note: ifDefault('taste_note', ''),
  calibrated: { sql: 'MAX(calibrated, ?)', params: (me) => [me.calibrated] },
  platforms: ifDefault('platforms', '[]'),
  prefs: ifDefault('prefs', '{}'),
  limits: ifDefault('limits', '{}'),
  // Contrôle parental : la limite la plus stricte l'emporte, sauf pour un administrateur.
  max_age: {
    sql: "CASE WHEN role = 'admin' OR ? = 'admin' THEN NULL ELSE COALESCE(MIN(max_age, ?), max_age, ?) END",
    params: (me) => [me.role, me.max_age, me.max_age],
  },
  social: 'target',
  sso_user: { sql: '?', params: (me) => [me.sso_user] },
  guest: 'target',
  alerts_checked_at: 'target',
  created_at: 'target',
  last_seen_at: 'target',
};

/** Verse les données de `me` dans le compte `targetId`, puis supprime `me`. À appeler dans une transaction. */
export function mergeAccounts(me, targetId) {
  for (const { merge } of ACCOUNT_TABLES) merge?.(me.id, targetId);
  q.run('DELETE FROM users WHERE id = ?', me.id);
  const rules = Object.entries(USER_COLUMNS).filter(([, rule]) => rule !== 'target');
  q.run(
    `UPDATE users SET ${rules.map(([column, rule]) => `${column} = ${rule.sql}`).join(', ')} WHERE id = ?`,
    ...rules.flatMap(([, rule]) => rule.params(me)),
    targetId
  );
}

/** Toutes les données d'un compte, pour l'export. */
export function exportAccount(userId) {
  const data = { exportedAt: new Date().toISOString(), ratingScale: 10, account: mePayload(userId).user };
  for (const { exports } of ACCOUNT_TABLES) {
    for (const [key, read] of Object.entries(exports)) data[key] = read(userId);
  }
  return data;
}
