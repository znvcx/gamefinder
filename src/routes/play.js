// Autour des parties : suivi, alertes, conseils entre personnes, « Choisis pour moi », match à plusieurs,
// « ça va me plaire ? » et les programmes.
import { Router } from 'express';
import { q, uuid, now, tx } from '../db/index.js';
import { HttpError, cleanText, jsonParse, clamp } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { getGame } from '../rawg/api.js';
import { parseRef } from '../rawg/normalize.js';
import { ageAllowed, isLimited, forAge } from '../services/ages.js';
import { markOf, storedGame } from '../services/marks.js';
import { setProgress, clearProgress, progressList } from '../services/progress.js';
import { suggest } from '../services/suggest.js';
import { members, resolveCompanions, groupContext } from '../services/social.js';
import { refreshAlerts, listAlerts, notify } from '../services/alerts.js';
import { basicPitch } from '../reco/rank.js';
import { sanitizeIntent } from '../reco/intent.js';
import { resultItem } from '../reco/pipeline.js';
import { parseId, allowedGame } from '../services/catalog.js';
import { computedVerdict, evaluateVerdict, createProgram } from '../services/play.js';
import { MODES } from '../../public/js/vocab.js';
import { denyGuests } from '../services/demo.js';

export { computedVerdict };
export const router = Router();
router.use(['/recos', '/match'], denyGuests);

const modeOf = (v) => (Object.hasOwn(MODES, String(v)) ? v : null);
const hoursOf = (v) => (Number(v) > 0 ? clamp(Number(v), 1, 500) : null);
const refsOf = (v, max) => new Set((Array.isArray(v) ? v : []).map(String).filter(parseRef).slice(-max));

// ---------------------------------------------------------------- parties suivies

router.get('/progress', (req, res) => res.json({ items: forAge(progressList(req.user.id), req.user) }));
router.put('/progress/:id', async (req, res) => res.json({ progress: await setProgress(req.user, parseId(req.params.id), req.body) }));
router.delete('/progress/:id', (req, res) => {
  clearProgress(req.user, parseId(req.params.id));
  res.json({ progress: null });
});

// ---------------------------------------------------------------- alertes

router.get('/alerts', async (req, res) => {
  await refreshAlerts(req.user).catch((err) => console.error('[alertes]', err.message));
  let alerts = listAlerts(req.user.id);
  if (isLimited(req.user)) {
    alerts = alerts.filter((a) => {
      const id = Number(/^#\/j\/(\d+)$/.exec(a.link)?.[1]);
      const g = id ? storedGame(id) : null;
      return !id || (g && ageAllowed(g, req.user.max_age));
    });
  }
  res.json({ alerts, unread: alerts.filter((a) => !a.read).length });
});
router.post('/alerts/read', (req, res) => {
  q.run("UPDATE alerts SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL", req.user.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- conseils entre personnes

router.get('/members', (req, res) => res.json({ social: !!req.user.social, members: members(req.user) }));

router.post('/recos', async (req, res) => {
  rateLimit(`reco:${req.user.id}`, 30, 3600_000, 'Beaucoup de conseils en peu de temps : réessaie plus tard.');
  const id = parseId(req.body.id);
  const [to] = resolveCompanions(req.user, [req.body.to]);
  if (!to) throw new HttpError(400, 'Choisis à qui conseiller ce jeu.');
  const d = await allowedGame(req.user, id);
  if (!ageAllowed(d, to.max_age)) throw new HttpError(400, `Ce jeu ne convient pas au compte de ${to.name}.`);
  const note = cleanText(req.body.note, 300);
  tx(() => {
    q.run('INSERT INTO recos (from_id, to_id, game_id, note) VALUES (?, ?, ?, ?) ON CONFLICT (from_id, to_id, game_id) DO UPDATE SET note = excluded.note', req.user.id, to.id, id, note);
    notify(to.id, { key: `reco:${req.user.id}:g${id}`, message: `${req.user.name} te conseille « ${d.title} »${note ? ` : ${note}` : '.'}`, link: `#/j/${id}` });
  });
  res.status(201).json({ ok: true });
});

/** Conseils envoyés, avec l'accueil qu'ils ont reçu (tant que les deux restent visibles). */
router.get('/recos', (req, res) => {
  if (!req.user.social) return res.json({ sent: [] });
  const rows = q.all(
    `SELECT r.game_id, r.created_at, u.name, g.data, m.played, m.rating, m.wishlist, m.hidden FROM recos r
     JOIN users u ON u.id = r.to_id AND u.social = 1 AND u.disabled = 0
     LEFT JOIN games g ON g.id = r.game_id
     LEFT JOIN marks m ON m.user_id = r.to_id AND m.game_id = r.game_id
     WHERE r.from_id = ? ORDER BY r.id DESC LIMIT 100`,
    req.user.id
  );
  res.json({ sent: rows.map((r) => ({ id: r.game_id, title: jsonParse(r.data, {}).title || 'Jeu', to: r.name, createdAt: r.created_at, mark: markOf(r.played === null ? null : r) })) });
});

// ---------------------------------------------------------------- choisis pour moi

router.post('/choose', async (req, res) => {
  rateLimit(`choose:${req.user.id}`, 60, 10 * 60_000, 'Beaucoup de tirages en peu de temps : patiente un instant.');
  const context = groupContext(req.user, resolveCompanions(req.user, req.body.companions));
  const [c] = await suggest({ user: req.user, context, mode: modeOf(req.body.mode), hoursMax: hoursOf(req.body.hoursMax), skip: refsOf(req.body.skip, 200) });
  if (!c) return res.json({ item: null });
  const d = { ...c, ...(await getGame(c.id).catch(() => ({}))) };
  const mark = markOf(q.one('SELECT * FROM marks WHERE user_id = ? AND game_id = ?', req.user.id, c.id));
  res.json({ item: resultItem(d, { pitch: basicPitch(d, sanitizeIntent({}), context.profile), mark }) });
});

// ---------------------------------------------------------------- match à plusieurs

const MATCH_MS = 24 * 3600_000;

function ownMatch(user, id) {
  const m = q.one('SELECT m.* FROM matches m JOIN match_members x ON x.match_id = m.id AND x.user_id = ? WHERE m.uuid = ? AND m.created_at > ?', user.id, String(id), now(-MATCH_MS));
  if (!m) throw new HttpError(404, "Ce match n'existe plus.");
  return m;
}

function matchPayload(m, user) {
  const items = forAge(jsonParse(m.items, []), user);
  const allowed = new Set(items.map((i) => i.ref));
  const people = q.all('SELECT u.id, u.name FROM match_members x JOIN users u ON u.id = x.user_id WHERE x.match_id = ?', m.id);
  const votes = q.all('SELECT user_id, ref, yes FROM match_votes WHERE match_id = ?', m.id);
  const yes = new Map();
  for (const v of votes) if (v.yes && allowed.has(v.ref)) yes.set(v.ref, (yes.get(v.ref) || 0) + 1);
  return {
    id: m.uuid,
    createdAt: m.created_at,
    items,
    mine: Object.fromEntries(votes.filter((v) => v.user_id === user.id && allowed.has(v.ref)).map((v) => [v.ref, !!v.yes])),
    members: people.map((p) => ({ name: p.name, you: p.id === user.id, done: votes.filter((v) => v.user_id === p.id).length })),
    matches: people.length > 1 ? items.filter((i) => yes.get(i.ref) === people.length) : [],
  };
}

router.post('/match', async (req, res) => {
  rateLimit(`match:${req.user.id}`, 10, 10 * 60_000, 'Beaucoup de matchs en peu de temps : patiente un instant.');
  const companions = resolveCompanions(req.user, req.body.companions);
  if (!companions.length) throw new HttpError(400, 'Choisis au moins une personne.');
  const picks = await suggest({ user: req.user, context: groupContext(req.user, companions), mode: modeOf(req.body.mode), hoursMax: hoursOf(req.body.hoursMax), n: 20 });
  if (!picks.length) throw new HttpError(404, 'Aucun jeu ne convient à tout le monde avec ces critères.');
  const id = uuid();
  tx(() => {
    q.run('DELETE FROM matches WHERE host_id = ? AND created_at <= ?', req.user.id, now(-MATCH_MS));
    const match = q.run('INSERT INTO matches (uuid, host_id, items) VALUES (?, ?, ?)', id, req.user.id, JSON.stringify(picks.map((c) => resultItem(c)))).lastInsertRowid;
    for (const u of [req.user, ...companions]) q.run('INSERT INTO match_members (match_id, user_id) VALUES (?, ?)', match, u.id);
    for (const u of companions) notify(u.id, { key: `match:${id}`, message: `${req.user.name} te propose de choisir ensemble à quoi jouer.`, link: `#/match/${id}` });
  });
  res.status(201).json({ id });
});

router.get('/match', (req, res) => {
  const rows = q.all(
    `SELECT m.uuid, m.created_at, u.name AS host FROM matches m JOIN match_members x ON x.match_id = m.id AND x.user_id = ?
     JOIN users u ON u.id = m.host_id WHERE m.created_at > ? ORDER BY m.id DESC LIMIT 5`,
    req.user.id,
    now(-MATCH_MS)
  );
  res.json({ matches: rows.map((r) => ({ id: r.uuid, host: r.host, createdAt: r.created_at })) });
});

router.get('/match/:id', (req, res) => res.json(matchPayload(ownMatch(req.user, req.params.id), req.user)));

router.post('/match/:id/vote', (req, res) => {
  const m = ownMatch(req.user, req.params.id);
  const ref = String(req.body.ref || '');
  if (!forAge(jsonParse(m.items, []), req.user).some((i) => i.ref === ref)) throw new HttpError(400, 'Jeu inconnu pour ce match.');
  q.run('INSERT INTO match_votes (match_id, user_id, ref, yes) VALUES (?, ?, ?, ?) ON CONFLICT (match_id, user_id, ref) DO UPDATE SET yes = excluded.yes', m.id, req.user.id, ref, req.body.yes === true ? 1 : 0);
  res.json(matchPayload(m, req.user));
});

// ---------------------------------------------------------------- est-ce que ça va me plaire ?

router.post('/verdict/:id', async (req, res) => {
  rateLimit(`verdict:${req.user.id}`, 20, 10 * 60_000, 'Beaucoup de demandes en peu de temps : patiente un instant.');
  const d = await allowedGame(req.user, parseId(req.params.id));
  res.json(await evaluateVerdict(req.user, d));
});

// ---------------------------------------------------------------- programmes

router.post('/program', async (req, res) => {
  rateLimit(`program:${req.user.id}`, 8, 10 * 60_000, 'Beaucoup de programmes en peu de temps : patiente un instant.');
  res.status(201).json(await createProgram(req.user, req.body));
});
