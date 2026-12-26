// Le catalogue vu par une personne : accueil, fiches, studios, bons plans, bibliothèque, premiers avis.
import { Router } from 'express';
import { q, tx } from '../db/index.js';
import { HttpError, jsonParse, cleanText, pool } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { gameExtras, storeLinks, similarTo, trending, popular, acclaimed, discover, quickSearch, studio } from '../rawg/api.js';
import { ref, parseRef } from '../rawg/normalize.js';
import { mePayload } from '../services/users.js';
import { parseId, oneEdition, allowedGame, buildHome, translateGameOverview } from '../services/catalog.js';
import { buildProfile, tasteScore, quality, favourites, profileSummary, sanitizePrefs, knows } from '../reco/taste.js';
import { expandPlatforms } from '../reco/rank.js';
import { marksMap, withMarks, markOf, writeMark, writeMarkSync, ensureGame, sanitizePlatforms, userPlatforms } from '../services/marks.js';
import { forAge } from '../services/ages.js';
import { userLimits, limitHits, forSuggestions } from '../services/limits.js';
import { progressOf } from '../services/progress.js';
import { pricesFor, topDeals, pricesEnabled } from '../services/prices.js';
import { userCurrency } from '../services/currency.js';
import { steamInfoForGame } from '../services/steaminfo.js';
import { getSetting } from '../services/settings.js';
import { enginesFor } from '../services/engines.js';
import { isRating, LOVED, LIKED, DISLIKED } from '../../public/js/score.js';
import { THEMES } from '../../public/js/vocab.js';

export const router = Router();

// Garde-fou : chaque page sollicite RAWG, on borne le rythme par personne.
router.use((req, _res, next) => {
  rateLimit(`catalog:${req.user.id}`, 300, 60_000, 'Doucement : trop de pages ouvertes en une minute.');
  next();
});

// ---------------------------------------------------------------- accueil

router.get('/home', async (req, res) => {
  const rows = [];
  let hero = null;
  let meta = {};
  await buildHome(req.user, (e) => {
    if (e.type === 'row') rows.push(e);
    else if (e.type === 'hero') hero = e.hero;
    else if (e.type === 'meta') meta = e;
  });
  res.json({ hero, rows: rows.sort((a, b) => a.order - b.order).map((e) => e.row), profile: meta.profile, stalled: meta.stalled });
});

/** Même accueil, en flux : une ligne JSON par morceau, envoyée dès qu'il est prêt. */
router.get('/home/stream', async (req, res) => {
  res.status(200);
  res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store' });
  res.flushHeaders();
  const send = (obj) => {
    if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(obj) + '\n');
  };
  try {
    await buildHome(req.user, send);
    send({ type: 'done' });
  } catch (err) {
    const status = err.status || 500;
    if (!err.status) console.error('[accueil]', err);
    send({ type: 'error', status, message: err.status ? err.message : "L'accueil n'a pas pu se charger. Réessaie dans un instant." });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

/** Bonnes affaires, celles qui collent aux goûts d'abord. À part de l'accueil, qui ne les attend pas. */
router.get('/deals', async (req, res) => {
  if (!pricesEnabled()) return res.json({ items: [] });
  const profile = buildProfile(req.user);
  const list = forSuggestions(await topDeals(40, { currency: userCurrency(req.user) }), req.user).filter((c) => !profile.disliked.has(ref(c)) && !profile.played.has(ref(c)));
  const items = list.map((c) => ({ c, s: tasteScore(c, profile) * 3 + quality(c) + c.price.savings / 60 })).sort((a, b) => b.s - a.s).map((x) => x.c);
  res.json({ items: withMarks(oneEdition(items), marksMap(req.user.id)) });
});

/** Calendrier des prochaines sorties, filtré selon les machines et limites d'âge, classé selon les goûts. */
router.get('/upcoming', async (req, res) => {
  if (getSetting('features.enableUpcoming') === false) return res.json({ items: [], tba: [], anticipated: [], more: false });
  const todayStr = new Date().toISOString().slice(0, 10);
  const windowDays = Math.min(365, Math.max(30, Number(getSetting('behavior.upcomingWindowDays')) || 180));
  const defaultTo = new Date(Date.now() + windowDays * 86_400_000).toISOString().slice(0, 10);
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const from = dateRe.test(String(req.query.from || '')) ? String(req.query.from) : todayStr;
  const to = dateRe.test(String(req.query.to || '')) ? String(req.query.to) : defaultTo;
  const page = Math.min(6, Math.max(1, Number(req.query.page) || 1));
  const showAll = req.query.all === '1' || req.query.all === 'true';
  const genre = cleanText(req.query.genre || '', 40).toLowerCase();
  const platformId = Number(req.query.platform) || 0;

  const query = { dates: `${from},${to}`, ordering: '-added', page };
  if (genre) query.genres = genre;
  if (platformId > 0) query.platforms = platformId;
  const raw = await discover(query, 1, 86_400).catch(() => []);
  const profile = buildProfile(req.user);
  const marks = marksMap(req.user.id);
  const machines = platformId > 0 ? expandPlatforms([platformId]) : expandPlatforms(userPlatforms(req.user));
  const runs = (c) => showAll || !machines.length || !c.platforms.length || c.platforms.some((p) => machines.includes(p));
  const filtered = forSuggestions(raw, req.user).filter((c) => c.image && runs(c) && !profile.disliked.has(ref(c)));
  const unique = withMarks(oneEdition(filtered), marks);
  const scored = unique
    .map((c) => ({ c, s: showAll ? Math.log10(Math.max(1, c.added)) : tasteScore(c, profile) * 3 + quality(c) + Math.log10(Math.max(1, c.added)) * 0.5 }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c);
  const anticipated = [...unique].sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 10);
  const dated = scored.filter((c) => !c.tba && c.date && c.date >= from).sort((a, b) => a.date.localeCompare(b.date));
  const tba = scored.filter((c) => c.tba || !c.date);
  res.json({ from, to, page, items: dated, tba, anticipated, more: raw.length >= 30 });
});

// ---------------------------------------------------------------- fiches

/**
 * Fiche en trois temps, pour s'afficher sans attendre les volets lents de RAWG :
 * `?lite=1` renvoie le cœur (texte, avis, listes, prix à venir), `/extras` les captures, la vidéo et la série,
 * `/similar` les jeux proches. Sans `lite`, tout d'un bloc.
 */
const seriesOf = (extras, user, marks) => withMarks(forAge(extras.series, user).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')), marks);

const similarOf = async (d, extras, user, marks, profile) => {
  const near = await similarTo(d, 30).catch(() => []);
  const series = new Set(extras.series.map((c) => c.id));
  return withMarks(oneEdition(forSuggestions(near.filter((c) => !series.has(c.id) && !profile.disliked.has(ref(c))), user)).slice(0, 18), marks);
};

router.get('/game/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const d = await allowedGame(req.user, id);
  const profile = buildProfile(req.user);
  const marks = marksMap(req.user.id);
  const lists = q.all(
    `SELECT l.uuid, l.name, EXISTS (SELECT 1 FROM list_items i WHERE i.list_id = l.id AND i.game_id = ?) AS has
     FROM lists l WHERE l.user_id = ? ORDER BY l.updated_at DESC`,
    id,
    req.user.id
  );
  const core = {
    ...d,
    ref: ref(d),
    mark: markOf(marks.get(ref(d))),
    affinity: knows(profile) ? Math.round(tasteScore(d, profile) * 100) : null,
    warnings: limitHits(d, userLimits(req.user)),
    progress: progressOf(req.user.id, id),
    lists: lists.map((l) => ({ id: l.uuid, name: l.name, has: !!l.has })),
    canTranslate: !!d.overview && enginesFor(req.user).chain.length > 0,
  };
  if (req.query.lite) return res.json({ ...core, screenshots: [], trailer: null, series: [], similar: [] });
  const extras = await gameExtras(d);
  res.json({ ...core, ...extras, series: seriesOf(extras, req.user, marks), similar: await similarOf(d, extras, req.user, marks, profile) });
});

router.get('/game/:id/extras', async (req, res) => {
  const d = await allowedGame(req.user, parseId(req.params.id));
  const [extras, stores, steam] = await Promise.all([
    gameExtras(d),
    storeLinks(d.id).catch(() => []),
    d.platforms.includes(4) ? steamInfoForGame(d.id).catch(() => null) : Promise.resolve(null),
  ]);
  res.json({ screenshots: extras.screenshots, trailer: extras.trailer, series: seriesOf(extras, req.user, marksMap(req.user.id)), stores, steam });
});

router.get('/game/:id/similar', async (req, res) => {
  const d = await allowedGame(req.user, parseId(req.params.id));
  const [extras, profile] = [await gameExtras(d), buildProfile(req.user)];
  res.json({ similar: await similarOf(d, extras, req.user, marksMap(req.user.id), profile) });
});

/** Présentation traduite (RAWG n'a que l'anglais) : une fois par jeu et par langue, gardée trois mois. */
router.post('/game/:id/translate', async (req, res) => {
  rateLimit(`translate:${req.user.id}`, 20, 10 * 60_000, 'Beaucoup de traductions en peu de temps : patiente un instant.');
  const d = await allowedGame(req.user, parseId(req.params.id));
  res.json({ text: await translateGameOverview(req.user, d) });
});

router.get('/studio/:id', async (req, res) => {
  const s = await studio(parseId(req.params.id));
  res.json({ ...s, works: withMarks(forAge(s.works, req.user), marksMap(req.user.id)) });
});

router.get('/quick', async (req, res) => {
  rateLimit(`quick:${req.user.id}`, 120, 60_000, 'Doucement : trop de recherches en une minute.');
  const query = cleanText(req.query.q, 100);
  if (query.length < 2) return res.json({ results: [] });
  res.json({ results: withMarks(forAge(await quickSearch(query), req.user), marksMap(req.user.id)) });
});

// ---------------------------------------------------------------- prix

/** Prix PC de quelques jeux (réfs séparées par des virgules), demandés une fois la page affichée. */
router.get('/prices', async (req, res) => {
  const ids = [...new Set(String(req.query.refs || '').split(',').map(parseRef).filter(Boolean))].slice(0, 40);
  const rows = ids.length ? q.all(`SELECT id, data FROM games WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
  const games = rows.map((r) => ({ ...jsonParse(r.data, {}), id: r.id })).filter((g) => g.title && (g.platforms || []).includes(4));
  const prices = await pricesFor(games, { currency: userCurrency(req.user) });
  res.json({ prices: Object.fromEntries([...prices].map(([id, p]) => [`g${id}`, p])) });
});

// ---------------------------------------------------------------- marques (joué, aimé, à jouer…)

router.put('/marks/:id', async (req, res) => {
  const { rating, played, wishlist, hidden } = req.body;
  res.json({ mark: await writeMark(req.user, parseId(req.params.id), { rating, played, wishlist, hidden }) });
});

// ---------------------------------------------------------------- premiers pas : « à quoi as-tu aimé jouer ? »

const quiet = (p) => p.catch(() => []);

/** Pas plus de `max` jeux du même genre principal, pour que chacun s'y retrouve. */
function varied(list, n, max) {
  const perGenre = new Map();
  const out = [];
  for (const c of list) {
    const g = c.genres.find((x) => x !== 'indie') || 'other';
    if ((perGenre.get(g) || 0) >= max) continue;
    perGenre.set(g, (perGenre.get(g) || 0) + 1);
    out.push({ ...c, ref: ref(c) });
    if (out.length >= n) break;
  }
  return out;
}

const unseen = (lists, marks) => {
  const seen = new Set();
  return oneEdition(lists.flat().filter((c) => c.image && !marks.has(ref(c)) && !seen.has(ref(c)) && seen.add(ref(c))));
};

// Jeux que presque tout le monde reconnaît ; ceux des univers déjà choisis passent devant.
router.get('/welcome', async (req, res) => {
  const page = Math.min(6, Math.max(1, Number(req.query.page) || 1));
  const picked = sanitizePrefs({ themes: String(req.query.themes || '').split(','), genres: String(req.query.genres || '').split(',') });
  const first = await popular(page);
  const lists = await Promise.all([
    ...picked.themes.slice(0, 3).map((t) => quiet(discover({ tags: t, ordering: '-added', page }, 1, 3 * 86_400))),
    ...picked.genres.slice(0, 3).map((g) => quiet(discover({ genres: g, ordering: '-added', page }, 1, 3 * 86_400))),
    quiet(acclaimed(page)),
  ]);
  // Un jeu de chaque liste à tour de rôle.
  const all = [first, ...lists];
  const mixed = [];
  for (let i = 0; i < 40; i++) for (const l of all) if (l[i]) mixed.push(l[i]);
  res.json({ items: varied(forAge(unseen([mixed], marksMap(req.user.id)), req.user), 36, 10), more: page < 6 });
});

// Enregistre d'un coup les univers, les machines et les jeux choisis à l'accueil.
router.post('/welcome', async (req, res) => {
  rateLimit(`welcome:${req.user.id}`, 10, 60_000, 'Doucement : réessaie dans une minute.');
  // rated : [{ ref, rating }] avec une note sur 10 ; loved et liked (simples listes) restent acceptés.
  const pick = (list, rating) => (Array.isArray(list) ? list.map(parseRef).filter(Boolean).map((id) => ({ id, rating })) : []);
  const rated = (Array.isArray(req.body.rated) ? req.body.rated : []).map((r) => ({ id: parseRef(r?.ref), rating: r?.rating })).filter((r) => r.id && isRating(r.rating));
  const items = [...rated, ...pick(req.body.loved, 9), ...pick(req.body.liked, 7)];
  if (items.length > 120) throw new HttpError(400, 'Trop de jeux à la fois.');
  const ready = await pool(items, 6, async (it) => {
    await ensureGame(it.id);
    return it;
  });
  const ok = ready.filter((r) => !(r instanceof Error));
  tx(() => {
    for (const it of ok) writeMarkSync(req.user, it.id, { rating: it.rating });
    if (req.body.prefs) q.run('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify(sanitizePrefs(req.body.prefs)), req.user.id);
    if (req.body.platforms) q.run('UPDATE users SET platforms = ? WHERE id = ?', JSON.stringify(sanitizePlatforms(req.body.platforms)), req.user.id);
    q.run('UPDATE users SET calibrated = 1 WHERE id = ?', req.user.id);
  });
  res.json({ saved: ok.length, me: mePayload(req.user.id) });
});

router.get('/calibrate', async (req, res) => {
  const round = Math.min(5, Math.max(1, Number(req.query.round) || 1));
  const profile = buildProfile(req.user);
  const { themes } = favourites(profile);
  const first = await popular(round);
  const lists = await Promise.all([quiet(acclaimed(round)), quiet(trending()), ...themes.slice(0, 2).map((t) => quiet(discover({ tags: t, ordering: '-added', page: round }, 1, 3 * 86_400)))]);
  const all = unseen([first, ...lists], marksMap(req.user.id)).filter((c) => c.added > 300 && !profile.played.has(ref(c)));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  res.json({ items: varied(forSuggestions(all, req.user), 24, 5) });
});

// ---------------------------------------------------------------- bibliothèque

const LISTS = {
  wishlist: 'm.wishlist = 1',
  played: 'm.played = 1',
  loved: `m.rating >= ${LOVED}`,
  liked: `m.rating BETWEEN ${LIKED} AND ${LOVED - 1}`,
  disliked: `(m.rating <= ${DISLIKED} OR m.hidden = 1)`,
};

const COUNTS_SQL = `SELECT ${Object.entries(LISTS)
  .map(([k, w]) => `COALESCE(SUM(CASE WHEN ${w} THEN 1 ELSE 0 END), 0) AS ${k}`)
  .join(', ')} FROM marks m WHERE m.user_id = ?`;

router.get('/library', (req, res) => {
  const list = Object.hasOwn(LISTS, req.query.list) ? req.query.list : 'wishlist';
  const rows = q.all(
    `SELECT m.*, g.data FROM marks m JOIN games g ON g.id = m.game_id WHERE m.user_id = ? AND ${LISTS[list]} ORDER BY m.updated_at DESC LIMIT 1000`,
    req.user.id
  );
  const items = rows.map((r) => ({ ...jsonParse(r.data, {}), id: r.game_id, ref: `g${r.game_id}`, mark: markOf(r), markedAt: r.updated_at }));
  res.json({ list, counts: q.one(COUNTS_SQL, req.user.id), items: forAge(items, req.user) });
});

router.get('/taste', (req, res) => res.json({ ...profileSummary(buildProfile(req.user)), note: req.user.taste_note, themeGroups: [...new Set(Object.values(THEMES).map((t) => t.group))] }));
