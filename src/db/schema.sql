CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  disabled      INTEGER NOT NULL DEFAULT 0,
  -- 0 : pas d'accès aux moteurs IA de l'instance, seulement à sa propre clé (sans effet pour un administrateur).
  instance_keys INTEGER NOT NULL DEFAULT 1,
  language      TEXT NOT NULL DEFAULT 'fr-FR',
  taste_note    TEXT NOT NULL DEFAULT '',
  calibrated    INTEGER NOT NULL DEFAULT 0,
  platforms     TEXT NOT NULL DEFAULT '[]',
  prefs         TEXT NOT NULL DEFAULT '{}',
  limits        TEXT NOT NULL DEFAULT '{}',
  max_age       INTEGER,
  social        INTEGER NOT NULL DEFAULT 0,
  sso_user      TEXT,
  guest         INTEGER NOT NULL DEFAULT 0,
  alerts_checked_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at  TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS users_sso ON users (sso_user) WHERE sso_user IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  device      TEXT NOT NULL DEFAULT '',
  last_used_at TEXT,
  via         TEXT NOT NULL DEFAULT 'password',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

-- Réglages de l'instance (clé RAWG chiffrée, inscriptions, quotas…)
CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);

-- Journal d'audit des modifications de la configuration dynamique (sans jamais stocker de secret en clair).
CREATE TABLE IF NOT EXISTS settings_audit (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '',
  diff        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS settings_audit_created ON settings_audit (created_at DESC);

-- Moteurs IA : user_id NULL = moteur de l'instance (administration), sinon moteur personnel.
CREATE TABLE IF NOT EXISTS ai_engines (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  user_id       INTEGER REFERENCES users(id) ON DELETE CASCADE,
  provider      TEXT NOT NULL,
  model         TEXT NOT NULL,
  label         TEXT,
  api_key_enc   TEXT,
  key_hint      TEXT,
  base_url      TEXT,
  is_default    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'ok',
  last_error    TEXT,
  last_error_at TEXT,
  price_in      REAL,
  price_out     REAL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ai_engines_user ON ai_engines (user_id);

-- Fiches RAWG résumées, gardées pour la bibliothèque et le profil de goût.
CREATE TABLE IF NOT EXISTS games (
  id          INTEGER PRIMARY KEY,
  data        TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Ce que chaque personne a joué, aimé, détesté, veut jouer ou a écarté.
-- rating : 2 = coup de cœur, 1 = aimé, -1 = pas aimé, NULL = pas d'avis.
CREATE TABLE IF NOT EXISTS marks (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id     INTEGER NOT NULL,
  played      INTEGER NOT NULL DEFAULT 0,
  rating      INTEGER CHECK (rating BETWEEN 1 AND 10),
  wishlist    INTEGER NOT NULL DEFAULT 0,
  hidden      INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_id)
);
CREATE INDEX IF NOT EXISTS marks_user ON marks (user_id, updated_at DESC);

-- Recherches IA : demande, compréhension, résultats ; parent_id pour les affinages successifs.
CREATE TABLE IF NOT EXISTS searches (
  id          INTEGER PRIMARY KEY,
  uuid        TEXT NOT NULL UNIQUE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id   INTEGER REFERENCES searches(id) ON DELETE SET NULL,
  prompt      TEXT NOT NULL,
  intent      TEXT,
  results     TEXT,
  engine      TEXT,
  instance_ai INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS searches_user ON searches (user_id, created_at DESC);
-- Affinages d'une recherche : comptés dans l'historique, et détachés à chaque suppression.
CREATE INDEX IF NOT EXISTS searches_parent ON searches (parent_id);

-- Consommation IA (jetons et coût estimé) par appel.
CREATE TABLE IF NOT EXISTS usage (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  engine_id   INTEGER REFERENCES ai_engines(id) ON DELETE SET NULL,
  instance_ai INTEGER NOT NULL DEFAULT 1,
  kind        TEXT NOT NULL,
  input       INTEGER NOT NULL DEFAULT 0,
  output      INTEGER NOT NULL DEFAULT 0,
  cost        REAL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS usage_created ON usage (created_at);
CREATE INDEX IF NOT EXISTS usage_user ON usage (user_id, created_at);

-- Requêtes envoyées à RAWG, par mois (l'offre gratuite en accorde 20 000).
CREATE TABLE IF NOT EXISTS api_calls (
  month  TEXT PRIMARY KEY,
  calls  INTEGER NOT NULL DEFAULT 0
);

-- Cache des réponses de RAWG et de CheapShark.
CREATE TABLE IF NOT EXISTS cache (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  expires_at  INTEGER NOT NULL
);

-- Listes personnelles (« Pour les vacances », « À faire en coop »…).
CREATE TABLE IF NOT EXISTS lists (
  id          INTEGER PRIMARY KEY,
  uuid        TEXT NOT NULL UNIQUE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS lists_user ON lists (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS list_items (
  list_id   INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  game_id     INTEGER NOT NULL,
  position  INTEGER,
  note      TEXT NOT NULL DEFAULT '',
  added_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (list_id, game_id)
);

-- Liens de partage en lecture seule : une recherche, une liste ou une fiche, lisibles sans compte.
-- target : uuid de la recherche ou de la liste, ou réf. du jeu (g123).
CREATE TABLE IF NOT EXISTS shares (
  token       TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('search', 'list', 'game')),
  target      TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, kind, target)
);

-- Liens de réinitialisation du mot de passe, créés par un administrateur (haché, usage unique).
CREATE TABLE IF NOT EXISTS reset_tokens (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Parties suivies : où la personne en est.
CREATE TABLE IF NOT EXISTS progress (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id     INTEGER NOT NULL,
  state       TEXT NOT NULL CHECK (state IN ('playing', 'paused', 'dropped', 'done')),
  hours       REAL NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_id)
);

-- Alertes affichées dans l'application ; key évite les doublons.
CREATE TABLE IF NOT EXISTS alerts (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  message     TEXT NOT NULL,
  link        TEXT NOT NULL,
  read_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, key)
);

-- Dernier état connu d'un jeu suivi (sortie, prix), pour repérer ce qui change.
CREATE TABLE IF NOT EXISTS watch_state (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id     INTEGER NOT NULL,
  data        TEXT NOT NULL,
  PRIMARY KEY (user_id, game_id)
);

-- Jeux conseillés d'une personne à une autre.
CREATE TABLE IF NOT EXISTS recos (
  id          INTEGER PRIMARY KEY,
  from_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id     INTEGER NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (from_id, to_id, game_id)
);

-- Match à plusieurs : chacun trie les mêmes jeux.
CREATE TABLE IF NOT EXISTS matches (
  id          INTEGER PRIMARY KEY,
  uuid        TEXT NOT NULL UNIQUE,
  host_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  items       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS match_members (
  match_id    INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (match_id, user_id)
);
CREATE TABLE IF NOT EXISTS match_votes (
  match_id    INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ref         TEXT NOT NULL,
  yes         INTEGER NOT NULL,
  PRIMARY KEY (match_id, user_id, ref)
);

-- Notifications par e-mail : le choix de chaque personne (désactivé par défaut), puis la file des messages à envoyer.
-- confirmed_email : l'adresse dont la personne a confirmé la propriété par un lien reçu ; si elle change, plus rien ne part.
CREATE TABLE IF NOT EXISTS mail_prefs (
  user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mode            TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'instant', 'daily')),
  confirmed_email TEXT NOT NULL DEFAULT '',
  last_sent_at    TEXT,
  checked_at      TEXT,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mail_outbox (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  link        TEXT NOT NULL DEFAULT '',
  tries       INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT,
  sent_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, key)
);
CREATE INDEX IF NOT EXISTS mail_outbox_pending ON mail_outbox (user_id) WHERE sent_at IS NULL;

-- Prix cible par jeu (liste d'envies) : alerte unique au franchissement, réarmée si le prix remonte.
CREATE TABLE IF NOT EXISTS price_targets (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id     INTEGER NOT NULL,
  target      REAL NOT NULL,
  currency    TEXT NOT NULL DEFAULT 'EUR',
  only_low    INTEGER NOT NULL DEFAULT 0,
  armed       INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_id)
);

-- Correspondance Steam appid → RAWG game_id (evite de réinterroger RAWG à chaque synchro).
CREATE TABLE IF NOT EXISTS steam_map (
  appid       INTEGER PRIMARY KEY,
  rawg_id     INTEGER,
  checked_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Mode démonstration : comptes invités ouverts chaque jour (plafond global, indépendant des suppressions).
CREATE TABLE IF NOT EXISTS demo_days (
  day         TEXT PRIMARY KEY,
  guests      INTEGER NOT NULL DEFAULT 0
);

-- Compteurs anonymes agrégés (sans identifiant de compte) pour suivre l'usage des premiers pas.
CREATE TABLE IF NOT EXISTS onboarding_stats (
  day         TEXT NOT NULL,
  event       TEXT NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event)
);
