-- Chaque table telle qu'à sa première publication (base de départ de test/migrations.test.js).
-- Ne pas y reporter les colonnes ajoutées ensuite : ce sont les migrations qui doivent le faire.
-- Une nouvelle table de schema.sql se recopie ici.
CREATE TABLE users (
  id INTEGER PRIMARY KEY, uuid TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  disabled INTEGER NOT NULL DEFAULT 0, language TEXT NOT NULL DEFAULT 'fr-FR', taste_note TEXT NOT NULL DEFAULT '',
  calibrated INTEGER NOT NULL DEFAULT 0, platforms TEXT NOT NULL DEFAULT '[]', prefs TEXT NOT NULL DEFAULT '{}',
  limits TEXT NOT NULL DEFAULT '{}', max_age INTEGER, social INTEGER NOT NULL DEFAULT 0, sso_user TEXT,
  alerts_checked_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_seen_at TEXT
);
CREATE UNIQUE INDEX users_sso ON users (sso_user) WHERE sso_user IS NOT NULL;
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL,
  device TEXT NOT NULL DEFAULT '', last_used_at TEXT, via TEXT NOT NULL DEFAULT 'password',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE settings_audit (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, action TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '', diff TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX settings_audit_created ON settings_audit (created_at DESC);
CREATE TABLE ai_engines (
  id INTEGER PRIMARY KEY, uuid TEXT NOT NULL UNIQUE, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, model TEXT NOT NULL, label TEXT, api_key_enc TEXT, key_hint TEXT, base_url TEXT,
  is_default INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ok', last_error TEXT, last_error_at TEXT,
  price_in REAL, price_out REAL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ai_engines_user ON ai_engines (user_id);
CREATE TABLE games (id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE marks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id INTEGER NOT NULL,
  played INTEGER NOT NULL DEFAULT 0, rating INTEGER CHECK (rating IN (-1, 1, 2)), wishlist INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_id)
);
CREATE INDEX marks_user ON marks (user_id, updated_at DESC);
CREATE TABLE searches (
  id INTEGER PRIMARY KEY, uuid TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES searches(id) ON DELETE SET NULL, prompt TEXT NOT NULL, intent TEXT, results TEXT,
  engine TEXT, instance_ai INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX searches_user ON searches (user_id, created_at DESC);
CREATE TABLE usage (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  engine_id INTEGER REFERENCES ai_engines(id) ON DELETE SET NULL, instance_ai INTEGER NOT NULL DEFAULT 1,
  kind TEXT NOT NULL, input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, cost REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX usage_created ON usage (created_at);
CREATE TABLE api_calls (month TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0);
CREATE TABLE cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE lists (
  id INTEGER PRIMARY KEY, uuid TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX lists_user ON lists (user_id, updated_at DESC);
CREATE TABLE list_items (
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE, game_id INTEGER NOT NULL, position INTEGER,
  note TEXT NOT NULL DEFAULT '', added_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (list_id, game_id)
);
CREATE TABLE shares (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('search', 'list', 'game')), target TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (user_id, kind, target)
);
CREATE TABLE reset_tokens (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('playing', 'paused', 'dropped', 'done')), hours REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, game_id)
);
CREATE TABLE alerts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL,
  message TEXT NOT NULL, link TEXT NOT NULL, read_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, key)
);
CREATE TABLE watch_state (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id INTEGER NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
CREATE TABLE recos (
  id INTEGER PRIMARY KEY, from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (from_id, to_id, game_id)
);
CREATE TABLE matches (
  id INTEGER PRIMARY KEY, uuid TEXT NOT NULL UNIQUE, host_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  items TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE match_members (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (match_id, user_id)
);
CREATE TABLE match_votes (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, ref TEXT NOT NULL, yes INTEGER NOT NULL,
  PRIMARY KEY (match_id, user_id, ref)
);
CREATE TABLE mail_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'instant', 'daily')),
  confirmed_email TEXT NOT NULL DEFAULT '', last_sent_at TEXT, checked_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE mail_outbox (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', tries INTEGER NOT NULL DEFAULT 0,
  last_error TEXT, sent_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (user_id, key)
);
CREATE INDEX mail_outbox_pending ON mail_outbox (user_id) WHERE sent_at IS NULL;
CREATE TABLE price_targets (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id INTEGER NOT NULL, target REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR', only_low INTEGER NOT NULL DEFAULT 0, armed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, game_id)
);
CREATE TABLE steam_map (appid INTEGER PRIMARY KEY, rawg_id INTEGER, checked_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE demo_days (day TEXT PRIMARY KEY, guests INTEGER NOT NULL DEFAULT 0);
CREATE TABLE onboarding_stats (day TEXT NOT NULL, event TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, event));
