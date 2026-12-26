import { Router } from 'express';
import { q, db, now } from '../db/index.js';
import { HttpError, cleanText, jsonParse } from '../lib/util.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { destroySession, revokeOtherSessions, rateLimit, createSession, currentSessionHash } from '../lib/auth.js';
import { checkNewPassword, EMAIL_RE } from '../lib/password.js';
import { availableModels, listEngines, publicEngine, addEngine, updateEngine, removeEngine, setDefault, testEngine, canUseOwnKeys } from '../services/engines.js';
import { PROVIDERS } from '../llm/index.js';
import { mePayload, validLanguage } from '../services/users.js';
import { readFile, runImport } from '../services/import.js';
import { sanitizeLimits } from '../services/limits.js';
import { sanitizePlatforms, ensureGame, storedGame } from '../services/marks.js';
import { sanitizePrefs } from '../reco/taste.js';
import { userCurrency, isCurrency } from '../services/currency.js';
import { importSteamLibrary } from '../services/steamimport.js';

export const router = Router();

router.patch('/', (req, res) => {
  const b = req.body;
  const u = req.user;
  const name = b.name === undefined ? u.name : cleanText(b.name, 40);
  if (!name) throw new HttpError(400, 'Indique un prénom ou un pseudo.');
  const language = b.language === undefined ? u.language : validLanguage(b.language);
  if (!language) throw new HttpError(400, 'Langue invalide.');
  const note = b.tasteNote === undefined ? u.taste_note : cleanText(b.tasteNote, 800);
  const calibrated = b.calibrated === undefined ? u.calibrated : b.calibrated ? 1 : 0;
  const platforms = b.platforms === undefined ? u.platforms : JSON.stringify(sanitizePlatforms(b.platforms));
  const prevPrefs = jsonParse(u.prefs, {});
  const mergedPrefs = b.prefs === undefined ? prevPrefs : { ...prevPrefs, ...b.prefs };
  const prefs = b.prefs === undefined ? u.prefs : JSON.stringify(sanitizePrefs(mergedPrefs));
  if (u.guest && b.social) throw new HttpError(403, 'Crée un compte pour jouer avec les autres membres.');
  const social = b.social === undefined ? u.social : b.social ? 1 : 0;
  const limits = b.limits === undefined ? u.limits : JSON.stringify(sanitizeLimits(b.limits));
  q.run(
    'UPDATE users SET name = ?, language = ?, taste_note = ?, calibrated = ?, platforms = ?, prefs = ?, social = ?, limits = ? WHERE id = ?',
    name, language, note, calibrated, platforms, prefs, social, limits, u.id
  );
  res.json(mePayload(u.id));
});

/**
 * Confirme une action sensible par le mot de passe actuel. Un compte du portail sans mot de passe
 * est déjà authentifié par le portail : rien à demander de plus.
 */
function confirmPassword(req, field = 'current') {
  rateLimit(`confirm:${req.user.id}`, 10, 15 * 60_000, 'Trop de mots de passe incorrects. Réessaie dans quelques minutes.');
  if (req.user.password_hash && !verifyPassword(String(req.body[field] || ''), req.user.password_hash)) throw new HttpError(400, 'Le mot de passe actuel est incorrect.');
}

router.post('/password', (req, res) => {
  // Un compte venu du portail n'a pas encore de mot de passe : il peut en définir un sans l'ancien.
  confirmPassword(req);
  const next = checkNewPassword(req.body.password, req.user);
  if (req.user.password_hash && verifyPassword(next, req.user.password_hash)) throw new HttpError(400, "C'est déjà ton mot de passe actuel.");
  q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), req.user.id);
  q.run('DELETE FROM reset_tokens WHERE user_id = ?', req.user.id);
  const revoked = revokeOtherSessions(req, req.user.id);
  res.json({ ok: true, revoked });
});

router.post('/email', (req, res) => {
  confirmPassword(req);
  const email = cleanText(req.body.email, 254).toLowerCase();
  if (!EMAIL_RE.test(email) || email.endsWith('@portail.invalid')) throw new HttpError(400, "L'adresse e-mail n'est pas valide.");
  if (email === req.user.email.toLowerCase()) throw new HttpError(400, "C'est déjà ton adresse.");
  if (q.one('SELECT 1 FROM users WHERE email = ? AND id <> ?', email, req.user.id)) throw new HttpError(409, 'Un autre compte utilise déjà cette adresse.');
  q.run('UPDATE users SET email = ? WHERE id = ?', email, req.user.id);
  // L'adresse sert à se connecter : les autres appareils et les liens de réinitialisation en cours sont annulés.
  q.run('DELETE FROM reset_tokens WHERE user_id = ?', req.user.id);
  const revoked = revokeOtherSessions(req, req.user.id);
  console.log(`[comptes] compte #${req.user.id} : adresse modifiée.`);
  res.json({ ...mePayload(req.user.id), revoked });
});

// ---------------------------------------------------------------- appareils connectés

router.get('/sessions', (req, res) => {
  const mine = currentSessionHash(req);
  const rows = q.all('SELECT rowid AS id, token_hash, device, via, created_at, last_used_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(last_used_at, created_at) DESC', req.user.id, now());
  res.json({
    sessions: rows.map((s) => ({ id: s.id, device: s.device || 'Appareil inconnu', portal: s.via === 'sso', createdAt: s.created_at, lastUsedAt: s.last_used_at || s.created_at, current: s.token_hash === mine })),
  });
});

router.delete('/sessions/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = Number.isInteger(id) ? q.one('SELECT token_hash FROM sessions WHERE rowid = ? AND user_id = ?', id, req.user.id) : null;
  if (!row) throw new HttpError(404, 'Cet appareil est déjà déconnecté.');
  if (row.token_hash === currentSessionHash(req)) throw new HttpError(400, 'Pour cet appareil-ci, utilise « Se déconnecter ».');
  q.run('DELETE FROM sessions WHERE token_hash = ?', row.token_hash);
  res.json({ ok: true });
});

router.delete('/sessions', (req, res) => res.json({ ok: true, revoked: revokeOtherSessions(req, req.user.id) }));

// ---------------------------------------------------------------- portail : rattacher un compte classique

/**
 * Une personne arrivée par le portail reprend son ancien compte classique en prouvant qu'il est à elle
 * (adresse et mot de passe). Ce qu'elle a fait depuis son arrivée par le portail est versé dans l'ancien compte,
 * qui devient son compte du portail.
 */
router.post('/link', (req, res) => {
  const me = req.user;
  if (!me.sso_user) throw new HttpError(400, 'Réservé aux comptes ouverts par le portail.');
  const email = cleanText(req.body.email, 254).toLowerCase();
  rateLimit(`login-id:${email}`, 20);
  rateLimit(`link:${me.id}`, 10);
  const target = q.one('SELECT * FROM users WHERE email = ? AND id <> ?', email, me.id);
  if (!target || !target.password_hash || !verifyPassword(String(req.body.password || ''), target.password_hash)) throw new HttpError(400, 'Adresse e-mail ou mot de passe incorrect.');
  if (target.sso_user) throw new HttpError(409, 'Ce compte est déjà rattaché à un autre compte du portail.');
  if (target.disabled) throw new HttpError(403, 'Ce compte a été suspendu par un administrateur.');
  db.exec('BEGIN IMMEDIATE');
  try {
    // Avis : ceux de l'ancien compte priment ; les nouveaux jeux s'ajoutent.
    q.run(
      `INSERT OR IGNORE INTO marks (user_id, game_id, played, rating, wishlist, hidden, updated_at)
       SELECT ?, game_id, played, rating, wishlist, hidden, updated_at FROM marks WHERE user_id = ?`,
      target.id,
      me.id
    );
    if (q.one('SELECT 1 FROM ai_engines WHERE user_id = ?', target.id)) q.run('UPDATE ai_engines SET is_default = 0 WHERE user_id = ?', me.id);
    for (const table of ['progress', 'alerts', 'watch_state']) q.run(`UPDATE OR IGNORE ${table} SET user_id = ? WHERE user_id = ?`, target.id, me.id);
    // Prix cibles : gardés seulement pour les jeux qui restent en liste d'envies après fusion des avis.
    q.run(
      `INSERT OR IGNORE INTO price_targets (user_id, game_id, target, currency, only_low, armed, created_at)
       SELECT ?, pt.game_id, pt.target, pt.currency, pt.only_low, pt.armed, pt.created_at
       FROM price_targets pt
       JOIN marks m ON m.user_id = ? AND m.game_id = pt.game_id AND m.wishlist = 1
       WHERE pt.user_id = ?`,
      target.id,
      target.id,
      me.id
    );
    q.run('UPDATE OR IGNORE recos SET from_id = ? WHERE from_id = ?', target.id, me.id);
    q.run('UPDATE OR IGNORE recos SET to_id = ? WHERE to_id = ?', target.id, me.id);
    for (const table of ['lists', 'searches', 'ai_engines', 'usage']) q.run(`UPDATE ${table} SET user_id = ? WHERE user_id = ?`, target.id, me.id);
    q.run('UPDATE OR IGNORE shares SET user_id = ? WHERE user_id = ?', target.id, me.id);
    q.run('DELETE FROM users WHERE id = ?', me.id);
    q.run(
      `UPDATE users SET sso_user = ?, role = CASE WHEN ? = 'admin' THEN 'admin' ELSE role END,
       taste_note = CASE WHEN taste_note = '' THEN ? ELSE taste_note END,
       prefs = CASE WHEN prefs = '{}' THEN ? ELSE prefs END, platforms = CASE WHEN platforms = '[]' THEN ? ELSE platforms END WHERE id = ?`,
      me.sso_user,
      me.role,
      me.taste_note || '',
      me.prefs,
      me.platforms,
      target.id
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  console.log(`[comptes] compte #${me.id} rattaché au compte #${target.id}.`);
  createSession(res, target.id, 'sso');
  res.json(mePayload(target.id));
});

router.delete('/', (req, res) => {
  rateLimit(`delete:${req.user.id}`, 5);
  if (req.user.password_hash ? !verifyPassword(String(req.body.password || ''), req.user.password_hash) : req.body.confirm !== true) throw new HttpError(400, 'Mot de passe incorrect.');
  console.log(`[comptes] compte #${req.user.id} supprimé.`);
  if (req.user.role === 'admin' && q.one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0").n <= 1) {
    throw new HttpError(400, "Tu es le seul administrateur : nomme quelqu'un d'autre avant de supprimer ton compte.");
  }
  destroySession(req, res);
  q.run('DELETE FROM users WHERE id = ?', req.user.id);
  res.json({ ok: true });
});

/** Toutes les données de la personne, lisibles (droit à la portabilité). */
router.get('/export', (req, res) => {
  const titled = (rows) => rows.map(({ data, ...r }) => {
    const g = jsonParse(data, {});
    return { title: g.title || null, year: g.year || null, ...r };
  });
  const marks = titled(
    q.all('SELECT m.game_id AS gameId, m.played, m.rating, m.wishlist, m.hidden, m.updated_at AS updatedAt, g.data FROM marks m LEFT JOIN games g ON g.id = m.game_id WHERE m.user_id = ?', req.user.id)
  ).map((m) => ({ ...m, played: !!m.played, wishlist: !!m.wishlist, hidden: !!m.hidden }));
  const searches = q.all('SELECT prompt, created_at FROM searches WHERE user_id = ? ORDER BY id', req.user.id);
  const lists = q.all('SELECT id, name FROM lists WHERE user_id = ? ORDER BY updated_at DESC', req.user.id).map((l) => ({
    name: l.name,
    items: titled(q.all('SELECT i.game_id AS gameId, i.position, i.note, i.added_at AS addedAt, g.data FROM list_items i JOIN games g ON g.id = i.game_id WHERE i.list_id = ? ORDER BY COALESCE(i.position, 999999), i.added_at DESC', l.id)),
  }));
  const progress = titled(q.all('SELECT p.game_id AS gameId, p.state, p.hours, p.updated_at AS updatedAt, g.data FROM progress p LEFT JOIN games g ON g.id = p.game_id WHERE p.user_id = ?', req.user.id));
  const recommendations = titled(q.all('SELECT r.game_id AS gameId, r.note, r.created_at AS createdAt, g.data FROM recos r LEFT JOIN games g ON g.id = r.game_id WHERE r.from_id = ?', req.user.id));
  const priceTargets = titled(q.all('SELECT t.game_id AS gameId, t.target, t.currency, t.only_low AS onlyLow, t.armed, t.created_at AS createdAt, g.data FROM price_targets t LEFT JOIN games g ON g.id = t.game_id WHERE t.user_id = ?', req.user.id)).map((t) => ({ ...t, onlyLow: !!t.onlyLow, armed: !!t.armed }));
  res.set('Content-Disposition', 'attachment; filename="gamefinder-export.json"');
  res.json({ exportedAt: new Date().toISOString(), ratingScale: 10, account: mePayload(req.user.id).user, marks, lists, searches, progress, recommendations, priceTargets });
});

// ---------------------------------------------------------------- prix cibles

router.get('/targets', (req, res) => {
  const rows = q.all('SELECT game_id AS gameId, target, currency, only_low AS onlyLow, armed, created_at AS createdAt FROM price_targets WHERE user_id = ?', req.user.id);
  res.json({ targets: rows.map((t) => ({ ...t, onlyLow: !!t.onlyLow, armed: !!t.armed })) });
});

router.put('/targets/:gameId', async (req, res) => {
  const gameId = Number(req.params.gameId);
  if (!Number.isInteger(gameId) || gameId <= 0 || gameId > 1e9) throw new HttpError(400, 'Identifiant de jeu invalide.');
  const mark = q.one('SELECT wishlist FROM marks WHERE user_id = ? AND game_id = ?', req.user.id, gameId);
  if (!mark?.wishlist) throw new HttpError(400, "Ajoute d'abord ce jeu à ta liste d'envies pour suivre un prix cible.");
  await ensureGame(gameId);
  const g = storedGame(gameId);
  if (g && Array.isArray(g.platforms) && g.platforms.length && !g.platforms.includes(4)) {
    throw new HttpError(400, "Ce jeu n'a pas de suivi de prix PC.");
  }
  const target = Number(req.body.target);
  if (!Number.isFinite(target) || target < 0.01 || target > 1000) throw new HttpError(400, 'Indique un prix cible compris entre 0,01 et 1000.');
  const currency = isCurrency(req.body.currency) ? req.body.currency.toUpperCase() : userCurrency(req.user);
  const onlyLow = req.body.onlyLow ? 1 : 0;
  q.run(
    `INSERT INTO price_targets (user_id, game_id, target, currency, only_low, armed, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT (user_id, game_id) DO UPDATE SET target = excluded.target, currency = excluded.currency, only_low = excluded.only_low, armed = 1`,
    req.user.id,
    gameId,
    Math.round(target * 100) / 100,
    currency,
    onlyLow,
    now()
  );
  res.json({ target: { gameId, target: Math.round(target * 100) / 100, currency, onlyLow: !!onlyLow, armed: true } });
});

router.delete('/targets/:gameId', (req, res) => {
  const gameId = Number(req.params.gameId);
  if (!Number.isInteger(gameId) || gameId <= 0 || gameId > 1e9) throw new HttpError(400, 'Identifiant de jeu invalide.');
  q.run('DELETE FROM price_targets WHERE user_id = ? AND game_id = ?', req.user.id, gameId);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- import Steam

/** Ouvre un flux NDJSON avec keep-alive et arrêt propre si le client se déconnecte. */
function openNdjson(res) {
  res.status(200);
  res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store' });
  res.flushHeaders();
  const ac = new AbortController();
  const send = (obj) => {
    if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(obj) + '\n');
  };
  const keepAlive = setInterval(() => send({ type: 'ping' }), 10_000);
  res.on('close', () => {
    if (!res.writableFinished) {
      clearInterval(keepAlive);
      ac.abort();
    }
  });
  const close = () => {
    clearInterval(keepAlive);
    if (!res.writableEnded) res.end();
  };
  return { send, signal: ac.signal, close };
}

router.post('/steam/import', async (req, res) => {
  rateLimit(`steam-import:${req.user.id}`, 4, 3600_000, 'Doucement : réessaie une synchronisation Steam un peu plus tard.');
  const input = String(req.body.steamId || req.body.profile || '').trim();
  if (!input) throw new HttpError(400, 'Indique ton pseudo, ton SteamID64 ou le lien de ton profil Steam.');
  const { send, signal, close } = openNdjson(res);
  try {
    const result = await importSteamLibrary(req.user, input, (p) => send({ type: 'progress', ...p }), signal);
    send({ type: 'done', ...result, me: mePayload(req.user.id) });
  } catch (err) {
    if (err !== signal.reason) {
      if (!err.status) console.error('[steam] import interrompu :', err);
      if (!signal.aborted) {
        send({ type: 'error', message: err.status ? err.message : "La synchronisation Steam s'est arrêtée en cours de route." });
      }
    }
  } finally {
    close();
  }
});

router.delete('/steam', (req, res) => {
  const prev = jsonParse(req.user.prefs, {});
  delete prev.steamId;
  delete prev.steamName;
  q.run('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify(prev), req.user.id);
  res.json(mePayload(req.user.id));
});

// Compteurs anonymes agrégés (sans identifiant de compte) pour suivre l'usage des premiers pas.
router.post('/onboarding-event', (req, res) => {
  const event = ['start', 'skip', 'done'].includes(req.body.event) ? req.body.event : null;
  if (!event) throw new HttpError(400, 'Événement invalide.');
  const day = new Date().toISOString().slice(0, 10);
  q.run(
    'INSERT INTO onboarding_stats (day, event, count) VALUES (?, ?, 1) ON CONFLICT (day, event) DO UPDATE SET count = count + 1',
    day,
    event
  );
  res.json({ ok: true });
});

/**
 * Importe une liste de jeux (export GameFinder ou CSV). Réponse en flux NDJSON : l'avancement, puis le bilan.
 */
router.post('/import', async (req, res) => {
  rateLimit(`import:${req.user.id}`, 6, 3600_000, "Beaucoup d'imports en peu de temps : réessaie dans une heure.");
  if (typeof req.body.text !== 'string') throw new HttpError(400, 'Choisis un fichier à importer.');
  const entries = readFile({ text: req.body.text });
  const { send, signal, close } = openNdjson(res);
  try {
    const result = await runImport(req.user, entries, (p) => send({ type: 'progress', ...p }), signal);
    send({ type: 'done', ...result, me: mePayload(req.user.id) });
  } catch (err) {
    if (err !== signal.reason) {
      console.error('[import]', err);
      if (!signal.aborted) {
        send({ type: 'error', message: "L'import s'est arrêté en cours de route. Ce qui a été importé est gardé ; tu peux relancer, les doublons sont ignorés." });
      }
    }
  } finally {
    close();
  }
});

// ---------------------------------------------------------------- moteurs IA personnels

function requireUserKeys(req, _res, next) {
  if (!canUseOwnKeys(req.user)) throw new HttpError(403, "Cette instance n'autorise pas les clés IA personnelles.");
  next();
}

router.get('/providers', (_req, res) => res.json({ providers: PROVIDERS }));
router.get('/engines', requireUserKeys, (req, res) => res.json({ engines: listEngines(req.user.id).map(publicEngine) }));
router.post('/engines', requireUserKeys, async (req, res) => res.status(201).json(await addEngine(req.user.id, req.body)));
router.patch('/engines/:id', requireUserKeys, async (req, res) => res.json(await updateEngine(req.user.id, req.params.id, req.body)));
router.post('/engines/models', requireUserKeys, async (req, res) => {
  rateLimit(`engine-models:${req.user.id}`, 60);
  res.json({ models: await availableModels(req.user.id, req.body) });
});
router.post('/engines/:id/default', requireUserKeys, (req, res) => {
  setDefault(req.user.id, req.params.id);
  res.json({ ok: true });
});
router.post('/engines/:id/test', requireUserKeys, async (req, res) => {
  rateLimit(`engine-test:${req.user.id}`, 20);
  res.json(await testEngine(req.user.id, req.params.id));
});
router.delete('/engines/:id', requireUserKeys, (req, res) => {
  removeEngine(req.user.id, req.params.id);
  res.json({ ok: true });
});
