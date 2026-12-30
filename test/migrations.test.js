// Une ancienne base mise à niveau doit avoir la même structure qu'une base neuve.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamefinder-migrations-'));
const sql = (file) => fs.readFileSync(path.join(import.meta.dirname, file), 'utf8');

const old = new DatabaseSync(path.join(dir, 'gamefinder.db'));
old.exec(sql('schema-ancien.sql'));
old.exec(`INSERT INTO users (id, uuid, email, name, password_hash) VALUES (1, 'u', 'a@exemple.org', 'a', '');
  INSERT INTO marks (user_id, game_id, rating) VALUES (1, 1, 2), (1, 2, 1), (1, 3, -1);
  INSERT INTO settings VALUES ('allowRegistration', 'false');`);
const tablesOf = (conn) => conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
const oldTables = tablesOf(old);
old.close();

process.env.DATA_DIR = dir;
const { db, validateBackup } = await import('../src/db/index.js');
const fresh = new DatabaseSync(':memory:');
fresh.exec(sql('../src/db/schema.sql'));

after(() => {
  db.close();
  fresh.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

// L'ordre des colonnes diffère entre une colonne ajoutée et une colonne d'origine : on compare par nom.
const columns = (conn, table) => conn.prepare(`PRAGMA table_info(${table})`).all()
  .map(({ cid, ...c }) => c).sort((a, b) => a.name.localeCompare(b.name));
const indexes = (conn) => conn.prepare("SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name").all().map((r) => r.name);

test('une ancienne base mise à niveau a les colonnes et les index d’une base neuve', () => {
  assert.deepEqual(oldTables, tablesOf(fresh), 'toute table de schema.sql doit figurer dans schema-ancien.sql');
  assert.deepEqual(tablesOf(db), tablesOf(fresh));
  for (const table of tablesOf(fresh)) assert.deepEqual(columns(db, table), columns(fresh, table), table);
  assert.deepEqual(indexes(db), indexes(fresh));
});

// L'historique et la consommation IA comptent ligne par ligne : sans index, chaque ligne relit toute la table.
test('les comptages de l’historique et de la consommation passent par un index', () => {
  const plan = (query) => db.prepare(`EXPLAIN QUERY PLAN ${query}`).all().map((r) => r.detail).join('\n');
  assert.match(plan('SELECT COUNT(*) FROM searches WHERE parent_id = 1'), /searches_parent/);
  assert.match(plan('SELECT (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.instance_ai = 1) FROM users u'), /usage_user/);
});

test('les données sont reprises et la version de la base est notée', () => {
  assert.deepEqual(db.prepare('SELECT rating FROM marks ORDER BY game_id').all().map((r) => r.rating), [9, 7, 3]);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'registrationMode'").get().value, '"closed"');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
});

test('une sauvegarde qui annonce la dernière version sans ses colonnes est refusée', () => {
  const file = path.join(dir, 'incomplete.db');
  const incomplete = new DatabaseSync(file);
  incomplete.exec(sql('schema-ancien.sql'));
  incomplete.exec('PRAGMA user_version = 4');
  incomplete.close();
  assert.throws(() => validateBackup(file), /columns:users/);
});
