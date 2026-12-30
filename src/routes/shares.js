// Partage en lecture seule : une recherche, une liste ou une fiche, lisible par n'importe qui ayant le lien.
// La page publique est construite à partir de la base seulement (aucun appel à RAWG ni à l'IA pour un visiteur).
import { Router } from 'express';
import { q } from '../db/index.js';
import { HttpError, cleanText, jsonParse, truncate } from '../lib/util.js';
import { randomToken } from '../lib/crypto.js';
import { rateLimit } from '../lib/auth.js';
import { parseRef } from '../rawg/normalize.js';
import { storedGame } from '../services/marks.js';
import { intentChips, sanitizeIntent } from '../reco/intent.js';
import { ageAllowed } from '../services/ages.js';
import { getSetting } from '../services/settings.js';
import { userCurrency } from '../services/currency.js';
import { config } from '../config.js';
import { denyGuests } from '../services/demo.js';

export const router = Router();
router.use(denyGuests);
export const publicRouter = Router();

const KINDS = ['search', 'list', 'game'];

function checkTarget(user, kind, target) {
  if (kind === 'search' && !q.one('SELECT 1 FROM searches WHERE uuid = ? AND user_id = ?', target, user.id)) throw new HttpError(404, 'Recherche introuvable.');
  if (kind === 'list' && !q.one('SELECT 1 FROM lists WHERE uuid = ? AND user_id = ?', target, user.id)) throw new HttpError(404, 'Liste introuvable.');
  if (kind === 'game' && !storedGame(parseRef(target))) throw new HttpError(404, 'Jeu introuvable.');
}

/** Crée le lien (ou renvoie celui qui existe déjà pour la même cible). */
router.post('/', (req, res) => {
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : null;
  const target = cleanText(req.body.target, 40);
  if (!kind || !target) throw new HttpError(400, 'Partage invalide.');
  checkTarget(req.user, kind, target);
  let row = q.one('SELECT token FROM shares WHERE user_id = ? AND kind = ? AND target = ?', req.user.id, kind, target);
  if (!row) {
    if (q.one('SELECT COUNT(*) AS n FROM shares WHERE user_id = ?', req.user.id).n >= 500) throw new HttpError(400, 'Trop de liens de partage : retires-en quelques-uns.');
    row = { token: randomToken(18) };
    q.run('INSERT INTO shares (token, user_id, kind, target) VALUES (?, ?, ?, ?)', row.token, req.user.id, kind, target);
  }
  res.status(201).json({ token: row.token });
});

router.get('/', (req, res) => {
  res.json({ shares: q.all('SELECT token, kind, target, created_at FROM shares WHERE user_id = ? ORDER BY created_at DESC', req.user.id) });
});

router.delete('/:token', (req, res) => {
  q.run('DELETE FROM shares WHERE token = ? AND user_id = ?', String(req.params.token), req.user.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- page publique

/** Ce qu'un visiteur voit d'un jeu : de quoi le reconnaître, rien de plus. */
function publicItem(t, extra = {}) {
  return {
    id: t.id,
    ref: `g${t.id}`,
    title: t.title,
    year: t.year || null,
    image: t.image || null,
    genres: t.genres || [],
    tags: t.tags || [],
    platforms: t.platforms || [],
    playtime: t.playtime || null,
    metacritic: t.metacritic || null,
    vote: t.vote || 0,
    votes: t.votes || 0,
    overview: truncate(t.overview || '', 600),
    developers: (t.developers || []).slice(0, 2),
    ...extra,
  };
}

/** Dernier argument écrit pour ce jeu dans les recherches de la personne, s'il y en a un. */
function lastPitch(userId, ref) {
  for (const s of q.all('SELECT results FROM searches WHERE user_id = ? ORDER BY id DESC LIMIT 80', userId)) {
    const it = (jsonParse(s.results, {}).items || []).find((i) => i.ref === ref);
    if (it?.pitch) return { pitch: it.pitch, hook: it.hook || '' };
  }
  return {};
}

export function sharedPayload(token, { visitorMaxAge = null } = {}) {
  const sh = q.one('SELECT s.*, u.name AS owner, u.language AS owner_language, u.prefs AS owner_prefs, u.disabled FROM shares s JOIN users u ON u.id = s.user_id WHERE s.token = ?', String(token));
  if (!sh || sh.disabled) return null;
  const ownerPrefs = jsonParse(sh.owner_prefs, {});
  const ownerCurrency = userCurrency({ language: sh.owner_language, prefs: ownerPrefs });
  const showName = typeof ownerPrefs.shareShowName === 'boolean' ? ownerPrefs.shareShowName : getSetting('features.shareShowNameByDefault') === true;
  const base = { kind: sh.kind, owner: showName ? sh.owner : 'un joueur', createdAt: sh.created_at };
  const allow = (it) => !it.adult && ageAllowed(it, visitorMaxAge);
  if (sh.kind === 'search') {
    const row = q.one('SELECT * FROM searches WHERE uuid = ? AND user_id = ?', sh.target, sh.user_id);
    if (!row) return null;
    const results = jsonParse(row.results, {});
    const intent = sanitizeIntent(jsonParse(row.intent, {}));
    return {
      ...base,
      title: row.prompt,
      summary: intent.summary,
      chips: intentChips(intent, ownerCurrency),
      intro: results.intro || '',
      items: (results.items || []).filter(allow).map((i) => publicItem(i, { pitch: i.pitch || '', hook: i.hook || '', score: i.score || null })),
    };
  }
  if (sh.kind === 'list') {
    const l = q.one('SELECT * FROM lists WHERE uuid = ? AND user_id = ?', sh.target, sh.user_id);
    if (!l) return null;
    const rows = q.all(
      'SELECT i.game_id, i.note, g.data FROM list_items i JOIN games g ON g.id = i.game_id WHERE i.list_id = ? ORDER BY COALESCE(i.position, 100000), i.added_at DESC LIMIT 1000',
      l.id
    );
    return { ...base, title: l.name, items: rows.map((r) => ({ ...jsonParse(r.data, {}), id: r.game_id, note: r.note })).filter(allow).map((r) => publicItem(r, r.note ? { pitch: r.note } : {})) };
  }
  const t = storedGame(parseRef(sh.target));
  if (!t || !allow(t)) return null;
  return { ...base, title: t.title, items: [publicItem(t, lastPitch(sh.user_id, sh.target))] };
}

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const previewImg = (path) => (path && /^(?:games|screenshots)\/[\w./-]+$/.test(path) ? `${config.images}/resize/640/-/${path}` : '');

/** Aperçu Open Graph / Twitter côté serveur (les robots ne lisent pas les ancres #/...). */
export function sharePreviewHandler(req, res) {
  // Un partage reste personnel : aperçu pour les messageries, mais jamais dans un moteur de recherche.
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  try {
    rateLimit(`shared:${req.ip}`, 120, 60_000, 'Trop de pages ouvertes en une minute.');
  } catch (err) {
    res.status(err.status || 429).type('html').send(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Trop de requêtes</title><body><p>${escHtml(err.message)}</p></body></html>`);
    return;
  }
  const token = String(req.params.token || '');
  const data = sharedPayload(token, { visitorMaxAge: req.user?.max_age ?? null });
  if (!data) {
    res.status(404).type('html').send('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Lien introuvable</title><body><p>Ce lien de partage n’existe pas ou n’est plus actif.</p></body></html>');
    return;
  }
  const appName = getSetting('instanceName') || 'GameFinder';
  const basePath = config.basePath === '/' ? '' : config.basePath;
  const targetUrl = `${basePath}/#/partage/${encodeURIComponent(token)}`;
  const title = `${data.title} — ${appName}`;
  const count = data.items.length;
  const desc = data.intro || data.summary || (count === 1 ? `${data.items[0].title}, partagé par ${data.owner}.` : `${count} jeux partagés par ${data.owner}.`);
  const image = previewImg(data.items[0]?.image);
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escHtml(title)}</title>
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escHtml(appName)}">
<meta property="og:title" content="${escHtml(title)}">
<meta property="og:description" content="${escHtml(truncate(desc, 200))}">
${image ? `<meta property="og:image" content="${escHtml(image)}">` : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${escHtml(title)}">
<meta name="twitter:description" content="${escHtml(truncate(desc, 200))}">
${image ? `<meta name="twitter:image" content="${escHtml(image)}">` : ''}
<meta http-equiv="refresh" content="0;url=${escHtml(targetUrl)}">
</head><body><p><a href="${escHtml(targetUrl)}">${escHtml(title)}</a></p></body></html>`;
  res.type('html').send(html);
}

publicRouter.get('/:token', (req, res) => {
  rateLimit(`shared:${req.ip}`, 120, 60_000, 'Trop de pages ouvertes en une minute.');
  const data = sharedPayload(req.params.token, { visitorMaxAge: req.user?.max_age ?? null });
  if (!data) throw new HttpError(404, "Ce lien de partage n'existe pas ou n'est plus actif.");
  res.json(data);
});
