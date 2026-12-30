// Recherche complète : comprendre → rassembler → vérifier → choisir. Chaque étape est annoncée (onEvent)
// pour que l'interface montre l'avancement en direct.
import { q, uuid } from '../db/index.js';
import { jsonParse, pool, clamp, HttpError } from '../lib/util.js';
import { intentSystem, intentPrompt, sanitizeIntent, heuristicIntent, refineHeuristicIntent, intentChips } from './intent.js';
import { gather } from './retrieve.js';
import { preScore, rejectReason, expandPlatforms, candidateLine, rankSystem, rankPrompt, sanitizePicks, basicPitch, basicMatch, PROTECTED_REASONS, REJECT_LABELS } from './rank.js';
import { profileText, playedText, suggestionFeedback, editionKey } from './taste.js';
import { resolveCompanions, groupContext } from '../services/social.js';
import { limitsPrompt } from '../services/limits.js';
import { pricesFor } from '../services/prices.js';
import { userCurrency } from '../services/currency.js';
import { steamInfoForGame } from '../services/steaminfo.js';
import { getSetting } from '../services/settings.js';
import { enginesFor, callChain } from '../services/engines.js';
import { marksMap, markOf, userPlatforms } from '../services/marks.js';
import { getGame } from '../rawg/api.js';
import { ref } from '../rawg/normalize.js';
import { providerName } from '../llm/index.js';
import { PLATFORMS } from '../../public/js/vocab.js';

function chainOf(parentId, userId) {
  const chain = [];
  const visited = new Set();
  let id = parentId;
  while (id && !visited.has(id)) {
    visited.add(id);
    const row = q.one('SELECT * FROM searches WHERE id = ? AND user_id = ?', id, userId);
    if (!row) break;
    chain.unshift(row);
    id = row.parent_id;
  }
  return chain;
}

const engineLabel = (ai) => (ai.row?.label ? ai.row.label : `${providerName(ai.provider)} · ${ai.model}`);

const checkAborted = (signal) => {
  if (signal?.aborted) throw Object.assign(new Error('Recherche annulée.'), { aborted: true });
};

/**
 * mode : 'new' (nouvelle demande), 'refine' (affiner la précédente avec un message), 'more' (autres idées, même plan).
 */
export async function runSearch({ user, prompt, parentUuid = null, mode = 'new', companions = undefined, onEvent = () => {}, signal = null }) {
  const language = user.language || 'fr-FR';
  const currency = userCurrency(user);
  const parent = parentUuid ? q.one('SELECT * FROM searches WHERE uuid = ? AND user_id = ?', String(parentUuid), user.id) : null;
  if (parentUuid && !parent) throw new HttpError(404, 'Recherche introuvable.');
  // Affiner garde les personnes avec qui la recherche était faite, sauf choix contraire.
  const group = companions === undefined ? resolveCompanions(user, (jsonParse(parent?.results, {}).group || []).map((g) => g.id), { strict: false }) : resolveCompanions(user, companions);
  const { profile, maxAge, limits } = groupContext(user, group);
  profile.feedback = suggestionFeedback(user.id, profile);
  const mine = userPlatforms(user);
  const platformsText = mine.map((id) => PLATFORMS.find((p) => p.id === id)?.name).filter(Boolean).join(', ');
  const ancestors = parent ? chainOf(parent.id, user.id) : [];
  const rawFull = [...ancestors.slice(-6).map((r) => r.prompt), mode === 'more' ? null : prompt].filter(Boolean).join('\nThen: ');
  const fullPrompt = rawFull.length > 1200 ? '…' + rawFull.slice(-1199) : rawFull;
  // Ce qui a déjà été montré dans ce fil n'est pas reproposé.
  const exclude = new Set(ancestors.flatMap((r) => (jsonParse(r.results, {}).items || []).map((i) => i.ref)));

  const engines = enginesFor(user);
  const usage = { userId: user.id, instance: engines.instance };
  let engineUsed = null;
  const notes = ['quota', 'budget'].filter((r) => engines.reason === r);

  // À plusieurs, l'IA reçoit aussi les goûts des autres, sans leurs noms.
  const tastes = [profileText(profile), ...(profile.companions || []).map((p, i) => `Playing together with player ${i + 2}, find games everyone would enjoy:\n${profileText(p)}`)].filter(Boolean).join('\n\n');

  // 1. Comprendre
  onEvent({ type: 'step', step: 'understand' });
  let intent;
  if (mode === 'more' && parent) {
    intent = sanitizeIntent(jsonParse(parent.intent, {}));
    intent.candidates = [];
  } else if (engines.chain.length) {
    try {
      const { data, engine } = await callChain(engines.chain, { ...usage, kind: 'intent' }, {
        system: intentSystem(language),
        prompt: intentPrompt({ prompt, previous: parent ? jsonParse(parent.intent, null) : null, profileText: tastes, playedText: playedText(profile), platformsText, maxAge, limits: limitsPrompt(limits) }),
        maxTokens: 2200,
        temperature: 0.4,
      });
      intent = sanitizeIntent(data);
      if (!intent.summary) intent.summary = heuristicIntent(prompt).summary;
      engineUsed = engine;
    } catch (err) {
      notes.push('ai_error');
      onEvent({ type: 'warning', message: `L'IA n'a pas pu lire ta demande (${err.message}). Je continue avec l'analyse simple.` });
    }
  }
  intent ??= parent && mode === 'refine' ? refineHeuristicIntent(jsonParse(parent.intent, {}), prompt) : heuristicIntent(prompt);
  onEvent({ type: 'intent', intent: publicIntent(intent), chips: intentChips(intent, currency) });
  checkAborted(signal);

  // 2. Rassembler. Les machines citées dans la demande priment sur celles de la personne.
  onEvent({ type: 'step', step: 'gather' });
  const platforms = expandPlatforms(intent.platforms.length ? intent.platforms : mine);
  let pings = 0;
  const { reserve, ai, anchors } = await gather(intent, { profile, platforms, onProgress: () => onEvent({ type: 'progress', step: 'gather', done: ++pings }) });
  for (const a of anchors) exclude.add(ref(a));
  onEvent({ type: 'gathered', count: reserve.size, aiProposed: ai.proposed, aiVerified: ai.verified });
  checkAborted(signal);

  // 3. Vérifier. Les cartes portent déjà machines, thèmes et durée : les contraintes s'appliquent avant
  // de lire les fiches, demandées seulement pour les finalistes (le quota de RAWG est compté).
  onEvent({ type: 'step', step: 'verify' });
  const rejected = {};
  let protectedCount = 0;
  const rejectedCandidates = [];
  const rejectedMax = clamp(Number(getSetting('behavior.rejectedMax')) || 30, 5, 60);
  const recordRejected = (c, why) => {
    if (PROTECTED_REASONS.has(why)) {
      protectedCount++;
      rejected[why] = (rejected[why] || 0) + 1;
      return;
    }
    rejected[why] = (rejected[why] || 0) + 1;
    if (why !== 'empty' && c?.title) {
      rejectedCandidates.push({ title: c.title, reason: why, label: REJECT_LABELS[why] || why, ai: c.sources?.ai !== undefined });
    }
  };
  const editions = new Set(anchors.map((a) => editionKey(a.title)));
  const ranked = [...reserve.values()]
    .map((c) => ({ c, s: preScore(c, intent, profile) }))
    .sort((a, b) => b.s - a.s)
    .filter(({ c }) => {
      const key = editionKey(c.title);
      const why = rejectReason(c, intent, profile, { exclude, maxAge, limits, platforms }) || (editions.has(key) ? 'edition' : null);
      if (why) recordRejected(c, why);
      else editions.add(key);
      return !why;
    });
  const size = clamp(Number(getSetting('performance.shortlistSize')) || 20, 12, 30);
  let finalists = ranked.slice(0, size);
  if (intent.priceMax !== null) {
    const wide = ranked.slice(0, size * 2);
    const prices = await pricesFor(wide.map((x) => x.c), { currency }).catch(() => new Map());
    finalists = wide
      .filter(({ c }) => {
        c.price = prices.get(c.id) || null;
        const ok = c.price ? c.price.price <= intent.priceMax : c.tags.includes('free-to-play');
        if (!ok) recordRejected(c, 'price');
        return ok;
      })
      .slice(0, size);
    if (!prices.size) onEvent({ type: 'warning', message: "Je n'ai pas pu lire les prix : seuls les jeux annoncés gratuits sont gardés." });
  }
  checkAborted(signal);
  const needsPractical = !!(intent.languages?.length || intent.controller || intent.deck);
  const practicalLimit = clamp(Number(getSetting('performance.practicalCheckSize')) || 12, 4, 24);
  const strictPractical = getSetting('behavior.strictPracticalFilters') !== false;
  let done = 0;
  let shortlist = (
    await pool(finalists, 6, async ({ c }, i) => {
      const d = await getGame(c.id).catch(() => null);
      const base = d ? { ...c, ...d, ref: c.ref } : { ...c, overview: '', developers: [] };
      if (needsPractical && i < practicalLimit && (base.platforms || []).includes(4)) {
        base.steam = await steamInfoForGame(base.id).catch(() => null);
      }
      onEvent({ type: 'progress', step: 'verify', done: ++done, total: finalists.length });
      return base;
    })
  )
    .filter((d) => !(d instanceof Error))
    .filter((d) => {
      if (!needsPractical) return true;
      const why = rejectReason(d, intent, profile, { exclude, maxAge, limits, platforms, strictPractical });
      if (why) {
        recordRejected(d, why);
        return false;
      }
      return true;
    })
    .map((d) => ({ d, s: preScore(d, intent, profile) }))
    .sort((a, b) => b.s - a.s);
  const rejectedList = {
    protectedCount,
    counts: Object.fromEntries(Object.entries(rejected).filter(([k]) => !PROTECTED_REASONS.has(k))),
    items: rejectedCandidates
      .sort((a, b) => Number(b.ai) - Number(a.ai))
      .slice(0, rejectedMax)
      .map(({ title, reason, label }) => ({ title, reason, label })),
  };
  if (getSetting('behavior.showRejected') !== false) onEvent({ type: 'rejected', rejected: rejectedList });
  checkAborted(signal);

  // Les images des meilleurs candidats se chargent pendant que l'IA choisit : elles seront prêtes à l'arrivée du résultat.
  onEvent({ type: 'preview', images: shortlist.slice(0, 8).map((x) => x.d.image).filter(Boolean) });

  // 4. Choisir
  onEvent({ type: 'step', step: 'curate' });
  let picks;
  let intro = '';
  let followups = [];
  const byRef = new Map(shortlist.map((x) => [x.d.ref, x]));
  if (shortlist.length && engines.chain.length && !notes.includes('ai_error')) {
    try {
      const { data, engine } = await callChain(engines.chain, { ...usage, kind: 'rank' }, {
        system: rankSystem(language),
        prompt: rankPrompt({ prompt: fullPrompt || prompt, intent, profileText: tastes, lines: shortlist.map((x) => candidateLine(x.d)), platformsText, maxAge, limits }),
        maxTokens: 3000,
        temperature: 0.5,
      });
      const clean = sanitizePicks(data, byRef);
      if (clean.picks.length) {
        picks = clean.picks.map((p) => ({ ...p, d: byRef.get(p.ref).d }));
        ({ intro, followups } = clean);
        engineUsed = engine;
      }
    } catch (err) {
      notes.push('rank_error');
      onEvent({ type: 'warning', message: `L'IA n'a pas pu trier les résultats (${err.message}). Classement calculé à la place.` });
    }
  }
  if (!picks) {
    const best = shortlist[0]?.s || 1;
    picks = shortlist.slice(0, 12).map((x) => ({ ref: x.d.ref, score: basicMatch(x.s, best), hook: '', pitch: basicPitch(x.d, intent, profile), d: x.d }));
    followups = defaultFollowups(intent);
  }
  checkAborted(signal);

  const items = picks.map(({ d, score, hook, pitch }) => resultItem(d, { score, hook, pitch }));
  const id = uuid();
  q.run(
    'INSERT INTO searches (uuid, user_id, parent_id, prompt, intent, results, engine, instance_ai) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    user.id,
    parent?.id ?? null,
    mode === 'more' ? parent.prompt : prompt,
    JSON.stringify(intent),
    JSON.stringify({ items, intro, followups, notes, rejected: rejectedList, group: group.map((u) => ({ id: u.uuid, name: u.name })), stats: { pool: reserve.size, rejected, ai } }),
    engineUsed ? engineLabel(engineUsed) : null,
    engineUsed && engines.instance ? 1 : 0
  );
  return id;
}

function defaultFollowups(intent) {
  const f = [];
  if (!intent.hoursMax) f.push('Plus court');
  if (!intent.modes.includes('coop')) f.push('En coopération');
  if (intent.popularity !== 'hidden') f.push('Moins connu');
  if (!intent.yearFrom) f.push('Plus récent');
  return f.slice(0, 4);
}

/** Ce qu'une carte garde : de quoi s'afficher sans rappeler RAWG. */
export function resultItem(d, extra = {}) {
  return {
    ref: d.ref || ref(d),
    id: d.id,
    title: d.title,
    year: d.year,
    date: d.date,
    image: d.image,
    genres: d.genres,
    tags: d.tags,
    platforms: d.platforms,
    vote: d.vote,
    votes: d.votes,
    metacritic: d.metacritic,
    playtime: d.playtime,
    esrb: d.esrb,
    adult: d.adult,
    developers: (d.developers || []).slice(0, 2),
    overview: (d.overview || '').slice(0, 600),
    ...extra,
  };
}

const publicIntent = ({ candidates, ...rest }) => rest;

/** Recherche enregistrée, telle que l'interface la reçoit (avec les marques de la personne sur chaque jeu). */
export function publicSearch(row, userId) {
  const results = jsonParse(row.results, {});
  const intent = sanitizeIntent(jsonParse(row.intent, {}));
  const marks = marksMap(userId);
  const user = q.one('SELECT language, prefs FROM users WHERE id = ?', userId);
  const currency = userCurrency(user);
  return {
    id: row.uuid,
    prompt: row.prompt,
    thread: chainOf(row.id, userId).map((r) => ({ id: r.uuid, prompt: r.prompt })),
    createdAt: row.created_at,
    intent: publicIntent(intent),
    chips: intentChips(intent, currency),
    intro: results.intro || '',
    followups: results.followups || [],
    notes: results.notes || [],
    stats: results.stats || null,
    rejected: getSetting('behavior.showRejected') !== false ? results.rejected || null : null,
    group: results.group || [],
    engine: row.engine,
    items: (results.items || []).map((it) => ({ ...it, mark: markOf(marks.get(it.ref)) })),
  };
}
