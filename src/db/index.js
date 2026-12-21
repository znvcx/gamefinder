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

function applyMigrations(conn) {
  // 0.2.0 : les avis passent de trois valeurs (-1, 1, 2) à une note sur 10. SQLite ne sait pas changer une
  // contrainte : la table est reconstruite, et chaque ancien avis prend une note équivalente (3, 7 ou 9).
  const marks = conn.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'marks'").get();
  if (marks?.sql.includes('IN (-1, 1, 2)')) {
    conn.exec('BEGIN');
    try {
      conn.exec('ALTER TABLE marks RENAME TO marks_v1; DROP INDEX IF EXISTS marks_user;');
      conn.exec(SCHEMA_SQL);
      conn.exec(`INSERT INTO marks (user_id, game_id, played, rating, wishlist, hidden, updated_at)
        SELECT user_id, game_id, played, CASE rating WHEN 2 THEN 9 WHEN 1 THEN 7 WHEN -1 THEN 3 END, wishlist, hidden, updated_at FROM marks_v1;
        DROP TABLE marks_v1;`);
      conn.exec('COMMIT');
    } catch (err) {
      conn.exec('ROLLBACK');
      throw err;
    }
  }
  conn.exec(SCHEMA_SQL);
  // 0.2 : comptes invités du mode démonstration.
  const userCols = new Set(conn.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  if (!userCols.has('guest')) conn.exec('ALTER TABLE users ADD COLUMN guest INTEGER NOT NULL DEFAULT 0');
  if (!userCols.has('instance_keys')) conn.exec('ALTER TABLE users ADD COLUMN instance_keys INTEGER NOT NULL DEFAULT 1');
  // Inscriptions : l'ancien réglage oui ou non devient un choix à trois modes.
  conn.exec(`INSERT OR IGNORE INTO settings (key, value) SELECT 'registrationMode', CASE value WHEN 'false' THEN '"closed"' ELSE '"open"' END FROM settings WHERE key = 'allowRegistration';
    DELETE FROM settings WHERE key = 'allowRegistration';`);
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
