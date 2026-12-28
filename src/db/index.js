import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

const SCHEMA_SQL = fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8');

const REQUIRED_COLUMNS = {
  users: ['id', 'uuid', 'email', 'password_hash', 'role', 'disabled'],
  marks: ['user_id', 'game_id', 'played', 'rating', 'wishlist'],
  settings: ['key', 'value'],
  searches: ['id', 'uuid', 'user_id', 'prompt'],
};

const columnsOf = (conn, table) => conn.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

// Sans effet si la table n'existe pas encore : schema.sql la créera avec la colonne.
function addColumn(conn, table, column, definition) {
  const cols = columnsOf(conn, table);
  if (cols.length && !cols.includes(column)) conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

/**
 * Migrations numérotées : la base retient dans PRAGMA user_version combien ont été passées.
 * Toute colonne, contrainte ou donnée changée sur une table existante s'ajoute en fin de liste (schema.sql ne crée
 * que ce qui manque). Une migration publiée ne change plus. Elle passe avant schema.sql : une base neuve n'a
 * encore aucune table. Les quatre premières vérifient l'état réel, car les bases d'avant sont toutes à 0.
 */
const MIGRATIONS = [
  // 1. Les avis passent de trois valeurs (-1, 1, 2) à une note sur 10. SQLite ne sait pas changer une
  // contrainte : la table est reconstruite, et chaque ancien avis prend une note équivalente (3, 7 ou 9).
  (conn) => {
    const marks = conn.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'marks'").get();
    if (!marks?.sql.includes('IN (-1, 1, 2)')) return;
    conn.exec(`ALTER TABLE marks RENAME TO marks_v1; DROP INDEX IF EXISTS marks_user;
      CREATE TABLE marks (
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        game_id     INTEGER NOT NULL,
        played      INTEGER NOT NULL DEFAULT 0,
        rating      INTEGER CHECK (rating BETWEEN 1 AND 10),
        wishlist    INTEGER NOT NULL DEFAULT 0,
        hidden      INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, game_id)
      );
      INSERT INTO marks (user_id, game_id, played, rating, wishlist, hidden, updated_at)
        SELECT user_id, game_id, played, CASE rating WHEN 2 THEN 9 WHEN 1 THEN 7 WHEN -1 THEN 3 END, wishlist, hidden, updated_at FROM marks_v1;
      DROP TABLE marks_v1;`);
  },
  // 2. Comptes invités du mode démonstration.
  (conn) => addColumn(conn, 'users', 'guest', 'INTEGER NOT NULL DEFAULT 0'),
  // 3. Accès de chaque compte aux clés IA de l'instance.
  (conn) => addColumn(conn, 'users', 'instance_keys', 'INTEGER NOT NULL DEFAULT 1'),
  // 4. Inscriptions : l'ancien réglage oui ou non devient un choix à trois modes.
  (conn) => {
    if (!columnsOf(conn, 'settings').length) return;
    conn.exec(`INSERT OR IGNORE INTO settings (key, value) SELECT 'registrationMode', CASE value WHEN 'false' THEN '"closed"' ELSE '"open"' END FROM settings WHERE key = 'allowRegistration';
      DELETE FROM settings WHERE key = 'allowRegistration';`);
  },
];

function applyMigrations(conn) {
  for (let v = conn.prepare('PRAGMA user_version').get().user_version; v < MIGRATIONS.length; v++) {
    conn.exec('BEGIN');
    try {
      MIGRATIONS[v](conn);
      conn.exec(`PRAGMA user_version = ${v + 1}`);
      conn.exec('COMMIT');
    } catch (err) {
      conn.exec('ROLLBACK');
      throw err;
    }
  }
  conn.exec(SCHEMA_SQL);
}

/** Contrôle qu'une sauvegarde SQLite est intègre, compatible avec le schéma attendu et initialisable. */
export function validateBackup(filePath) {
  const ro = new DatabaseSync(filePath, { readOnly: true });
  try {
    const tables = new Set(ro.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
      if (!tables.has(table)) throw new Error(`table:${table}`);
      const present = new Set(ro.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
      if (!cols.every((c) => present.has(c))) throw new Error(`columns:${table}`);
    }
    if (ro.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('integrity');
  } finally {
    ro.close();
  }
  const probePath = `${filePath}.probe-${process.pid}-${Date.now()}`;
  fs.copyFileSync(filePath, probePath);
  try {
    const probe = new DatabaseSync(probePath);
    try {
      probe.exec('PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;');
      applyMigrations(probe);
      // Une sauvegarde qui annonce une version sans en avoir les colonnes saute leur migration : on la refuse.
      const userCols = columnsOf(probe, 'users');
      if (!['guest', 'instance_keys'].every((c) => userCols.includes(c))) throw new Error('columns:users');
      return {
        users: probe.prepare('SELECT COUNT(*) AS n FROM users').get().n,
        admins: probe.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0").get().n,
      };
    } finally {
      probe.close();
    }
  } finally {
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(probePath + ext, { force: true });
  }
}

/**
 * Restauration demandée depuis l'administration : la base téléversée attend dans restore-pending.db.
 * Elle est validée sur copie avant de remplacer la base active ; l'ancienne est gardée à côté.
 */
function applyPendingRestore() {
  const pending = path.join(config.dataDir, 'restore-pending.db');
  if (!fs.existsSync(pending)) return false;
  try {
    validateBackup(pending);
  } catch (err) {
    console.error('[base] Sauvegarde en attente invalide, restauration annulée :', err.message);
    fs.rmSync(pending, { force: true });
    return false;
  }
  if (fs.existsSync(config.dbPath)) {
    // Le journal WAL peut contenir des écritures pas encore reportées : on les reporte avant de mettre la base de côté.
    const old = new DatabaseSync(config.dbPath);
    old.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    old.close();
    fs.renameSync(config.dbPath, path.join(config.dataDir, 'gamefinder.before-restore.db'));
  }
  for (const ext of ['-wal', '-shm']) fs.rmSync(config.dbPath + ext, { force: true });
  fs.renameSync(pending, config.dbPath);
  console.log("[base] Sauvegarde restaurée. L'ancienne base est gardée dans gamefinder.before-restore.db.");
  return true;
}
const restored = applyPendingRestore();

export const db = new DatabaseSync(config.dbPath);
try {
  // trusted_schema = OFF : une base restaurée ne peut pas faire exécuter de fonctions par ses vues ou déclencheurs.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF; PRAGMA secure_delete = ON;');
  applyMigrations(db);
  if (restored) {
    // Une sauvegarde peut contenir d'anciens liens de réinitialisation ou des sessions révoquées depuis : on les purge.
    db.exec('DELETE FROM reset_tokens; DELETE FROM sessions;');
  }
} catch (err) {
  if (restored) {
    const before = path.join(config.dataDir, 'gamefinder.before-restore.db');
    try { db.close(); } catch {}
    if (fs.existsSync(before)) {
      for (const ext of ['', '-wal', '-shm']) fs.rmSync(config.dbPath + ext, { force: true });
      fs.renameSync(before, config.dbPath);
      console.error('[base] Échec de l’initialisation après restauration : ancienne base rétablie.');
    }
  }
  throw err;
}

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

const clean = (params) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p));

export const q = {
  one: (sql, ...p) => stmt(sql).get(...clean(p)),
  all: (sql, ...p) => stmt(sql).all(...clean(p)),
  run: (sql, ...p) => stmt(sql).run(...clean(p)),
};

/** Exécute fn (synchrone) dans une transaction ; un tx imbriqué rejoint la transaction en cours. */
let depth = 0;
export function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN');
  depth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

/** Horodatage SQLite (UTC, "YYYY-MM-DD HH:MM:SS"), décalé de offsetMs. */
export const now = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().replace('T', ' ').slice(0, 19);
export const uuid = () => crypto.randomUUID();
