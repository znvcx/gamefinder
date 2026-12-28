// Fusion et export des comptes : tout le schéma doit être déclaré, et rien ne se perd au rattachement.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamefinder-accounts-'));
process.env.DATA_DIR = dir;
const { db, q, now } = await import('../src/db/index.js');
const { ACCOUNT_TABLES, SHARED_TABLES, USER_COLUMNS, mergeAccounts, exportAccount } = await import('../src/services/accounts.js');

after(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const columnsOf = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

test('chaque table et colonne personnelle du schéma a sa règle', () => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
  const declared = [...ACCOUNT_TABLES.map((t) => t.table), ...SHARED_TABLES, 'users'];
  assert.deepEqual(tables.sort(), declared.sort());
  assert.deepEqual(columnsOf('users').sort(), Object.keys(USER_COLUMNS).sort());
  for (const table of tables) {
    const linked = db.prepare(`PRAGMA foreign_key_list(${table})`).all().filter((f) => f.table === 'users').map((f) => f.from);
    const known = ACCOUNT_TABLES.find((t) => t.table === table)?.columns || [];
    assert.deepEqual(linked.sort(), [...known].sort(), table);
  }
});

test('rattachement : matchs, choix des e-mails et limite d’âge suivent la personne', () => {
  const user = (uuid, extra = {}) => {
    const id = Number(q.run("INSERT INTO users (uuid, email, name, password_hash) VALUES (?, ?, ?, '')", uuid, `${uuid}@test.fr`, uuid).lastInsertRowid);
    for (const [column, value] of Object.entries(extra)) q.run(`UPDATE users SET ${column} = ? WHERE id = ?`, value, id);
    return id;
  };
  const target = user('ancien');
  const from = user('portail', { sso_user: 'alex', max_age: 12 });
  const match = Number(q.run("INSERT INTO matches (uuid, host_id, items, created_at) VALUES ('m1', ?, '[]', ?)", from, now()).lastInsertRowid);
  q.run('INSERT INTO match_members (match_id, user_id) VALUES (?, ?)', match, from);
  q.run("INSERT INTO match_votes (match_id, user_id, ref, yes) VALUES (?, ?, 'g1', 1)", match, from);
  // Adresse confirmée puis quittée par le compte du portail, mais utilisée par l'ancien compte : envois suspendus.
  q.run("INSERT INTO mail_prefs (user_id, mode, confirmed_email) VALUES (?, 'daily', 'ancien@test.fr')", from);

  q.run("INSERT INTO mail_outbox (user_id, key, title, sent_at) VALUES (?, 'envoye', 't', ?)", from, now());
  q.run("INSERT INTO mail_outbox (user_id, key, title) VALUES (?, 'attente', 't')", from);

  mergeAccounts(q.one('SELECT * FROM users WHERE id = ?', from), target);

  assert.deepEqual(q.all('SELECT user_id AS id, key FROM mail_outbox').map((r) => [r.id, r.key]), [[target, 'envoye']]);

  const data = exportAccount(target);
  assert.deepEqual(data.matches.map((m) => [m.id, m.host]), [['m1', true]]);
  assert.deepEqual(data.matchVotes, [{ matchId: 'm1', ref: 'g1', yes: true }]);
  assert.equal(data.emailNotifications[0].mode, 'daily');
  assert.equal(data.emailNotifications[0].confirmedEmail, '');
  assert.equal(data.account.maxAge, 12);
  assert.equal(data.account.sso, true);
  assert.equal(q.one('SELECT 1 FROM users WHERE id = ?', from), undefined);
});
