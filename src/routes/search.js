import { Router } from 'express';
import { q } from '../db/index.js';
import { HttpError, cleanText } from '../lib/util.js';
import { rateLimit } from '../lib/auth.js';
import { runSearch, publicSearch } from '../reco/pipeline.js';
import { forAge } from '../services/ages.js';
import { marksMap } from '../services/marks.js';
import { getSetting } from '../services/settings.js';
import { mePayload } from '../services/users.js';

export const router = Router();

/**
 * Lance une recherche. La réponse est un flux NDJSON : une ligne par étape, puis la recherche complète.
 * Le flux permet à l'interface d'afficher l'avancement réel (comprendre, rassembler, vérifier, choisir).
 */
router.post('/', async (req, res) => {
  const searchLimit = Number(getSetting('performance.searchRateLimit')) || 30;
  const maxLen = Number(getSetting('behavior.maxPromptLength')) || 600;
  const minLen = Number(getSetting('behavior.minPromptLength')) || 2;
  rateLimit(`search:${req.user.id}`, searchLimit, 10 * 60_000, 'Beaucoup de recherches en peu de temps : patiente quelques minutes.');
  // Invités : un plafond par adresse IP, car ouvrir un nouveau compte d'essai ne doit pas remettre le compteur à zéro.
  if (req.user.guest) rateLimit(`guest-search:${req.ip}`, Number(getSetting('demo.searchesPerHour')) || 20, 3600_000, 'La démonstration a ses limites : patiente un peu, ou crée un compte.');
  const mode = ['new', 'refine', 'more'].includes(req.body.mode) ? req.body.mode : 'new';
  const prompt = cleanText(req.body.prompt, maxLen);
  const parentUuid = req.body.parent ? cleanText(req.body.parent, 40) : null;
  if (mode !== 'more' && prompt.length < minLen) throw new HttpError(400, `Décris ce à quoi tu as envie de jouer (au moins ${minLen} caractères).`);
  if (mode !== 'new' && !parentUuid) throw new HttpError(400, 'Recherche à affiner manquante.');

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
  try {
    const companions = Array.isArray(req.body.companions) ? req.body.companions : undefined;
    const id = await runSearch({ user: req.user, prompt, parentUuid, mode, companions, onEvent: send, signal: ac.signal });
    const row = q.one('SELECT * FROM searches WHERE uuid = ?', id);
    send({ type: 'done', search: publicSearch(row, req.user.id), me: mePayload(req.user.id) });
  } catch (err) {
    if (!err.aborted && !ac.signal.aborted) {
      const status = err.status || 500;
      if (status >= 500 && !err.status) console.error('[recherche]', err);
      send({ type: 'error', status, message: status >= 500 && !err.status ? 'La recherche a échoué. Réessaie dans un instant.' : err.message });
    }
  } finally {
    clearInterval(keepAlive);
    if (!res.writableEnded) res.end();
  }
});

router.get('/', (req, res) => {
  const rows = q.all(
    `SELECT s.uuid, s.prompt, s.created_at, s.results, (SELECT COUNT(*) FROM searches c WHERE c.parent_id = s.id) AS children
     FROM searches s WHERE s.user_id = ? ORDER BY s.created_at DESC, s.id DESC LIMIT 60`,
    req.user.id
  );
  const marks = marksMap(req.user.id);
  res.json({
    searches: rows.map((r) => {
      const items = JSON.parse(r.results || '{}').items || [];
      return { id: r.uuid, prompt: r.prompt, createdAt: r.created_at, count: items.length, images: items.slice(0, 4).map((i) => i.image).filter(Boolean), feedback: feedbackOf(items, marks) };
    }),
  });
});

/** Ce que la personne a pensé des jeux proposés, une fois essayés : la recherche avait-elle vu juste ? */
export function feedbackOf(items, marks) {
  const f = { played: 0, loved: 0, liked: 0, disliked: 0 };
  for (const it of items) {
    const m = marks.get(it.ref);
    if (!m || !(m.played || m.rating !== null)) continue;
    f.played++;
    if (m.rating >= 9) f.loved++;
    else if (m.rating >= 6) f.liked++;
    else if (m.rating && m.rating <= 4) f.disliked++;
  }
  return f;
}

router.get('/:id', (req, res) => {
  const row = q.one('SELECT * FROM searches WHERE uuid = ? AND user_id = ?', String(req.params.id), req.user.id);
  if (!row) throw new HttpError(404, 'Cette recherche est introuvable.');
  const data = publicSearch(row, req.user.id);
  data.items = forAge(data.items, req.user);
  res.json(data);
});

router.delete('/:id', (req, res) => {
  q.run('DELETE FROM searches WHERE uuid = ? AND user_id = ?', String(req.params.id), req.user.id);
  q.run("DELETE FROM shares WHERE user_id = ? AND kind = 'search' AND target = ?", req.user.id, String(req.params.id));
  res.json({ ok: true });
});

router.delete('/', (req, res) => {
  q.run('DELETE FROM searches WHERE user_id = ?', req.user.id);
  q.run("DELETE FROM shares WHERE user_id = ? AND kind = 'search'", req.user.id);
  res.json({ ok: true });
});
