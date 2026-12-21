// Profil de goût : les univers choisis, les coups de cœur, ce que la personne a aimé, détesté ou mis de côté, résumés en affinités.
import { q } from '../db/index.js';
import { cleanText, jsonParse, promptText, truncate } from '../lib/util.js';
import { GENRES, THEMES, genreLabel, tagLabel, themesOf, canonTag } from '../../public/js/vocab.js';
import { band, ratingWeight, LIKED, DISLIKED } from '../../public/js/score.js';

/** Univers choisis par la personne : genres et thèmes voulus, et ceux dont elle ne veut pas. */
export function sanitizePrefs(raw) {
  const list = (v, dict, max) => [...new Set((Array.isArray(v) ? v : []).map(String).map(canonTag))].filter((k) => Object.hasOwn(dict, k)).slice(0, max);
  const avoid = [...new Set((Array.isArray(raw?.avoid) ? raw.avoid : []).map(String))].filter((k) => Object.hasOwn(GENRES, k) || Object.hasOwn(THEMES, k)).slice(0, 12);
  const out = { genres: list(raw?.genres, GENRES, 12).filter((k) => !avoid.includes(k)), themes: list(raw?.themes, THEMES, 20).filter((k) => !avoid.includes(k)), avoid };
  if (typeof raw?.currency === 'string' && ['EUR', 'CHF', 'USD'].includes(raw.currency.toUpperCase())) out.currency = raw.currency.toUpperCase();
  if (raw?.practical && typeof raw.practical === 'object') {
    const p = {};
    if (Array.isArray(raw.practical.languages)) p.languages = [...new Set(raw.practical.languages.map((s) => String(s).toLowerCase().slice(0, 5)))].slice(0, 5);
    if (raw.practical.controller !== undefined) p.controller = !!raw.practical.controller;
    if (raw.practical.deck !== undefined) p.deck = !!raw.practical.deck;
    if (Object.keys(p).length) out.practical = p;
  }
  if (typeof raw?.steamId === 'string' && /^\d{17}$/.test(raw.steamId)) out.steamId = raw.steamId;
  if (typeof raw?.steamName === 'string' && raw.steamName.trim()) out.steamName = cleanText(raw.steamName, 60);
  if (typeof raw?.shareShowName === 'boolean') out.shareShowName = raw.shareShowName;
  return out;
}

export function loadMarks(userId) {
  return q
    .all('SELECT m.*, g.data FROM marks m LEFT JOIN games g ON g.id = m.game_id WHERE m.user_id = ? ORDER BY m.updated_at DESC', userId)
    .map(({ data, ...r }) => ({ ...r, ref: `g${r.game_id}`, game: jsonParse(data, null) }));
}

function bump(map, key, w) {
  if (key == null || key === '') return;
  map.set(key, (map.get(key) || 0) + w);
}

/** Affinités normalisées dans [-1, 1] pour une dimension. */
function normalize(map) {
  const max = Math.max(1, ...[...map.values()].map((v) => Math.abs(v)));
  return new Map([...map].map(([k, v]) => [k, v / max]));
}

const EDITION = /[\s:–-]*\(?\b(?:game of the year|goty|definitive|complete|ultimate|deluxe|special|enhanced|legendary|anniversary|gold|royal|director['’]?s cut|remastered|hd|full|standard|digital|premium)(?: edition| collection| cut)?\)?$/u;

/** Titre sans mention d'édition : « Hades: Complete Edition » et « Hades » sont le même jeu. */
export const editionKey = (title) =>
  cleanText(title, 160)
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(EDITION, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * wishlist : false pour le profil d'un compagnon. Sa liste « à jouer » reste privée : elle ne sert
 * ni de candidats ni d'affinités dans une sélection lancée par quelqu'un d'autre.
 */
export function buildProfile(user, { wishlist = true } = {}) {
  const marks = loadMarks(user.id).map((m) => (wishlist || !m.wishlist ? m : { ...m, wishlist: 0 }));
  const prefs = sanitizePrefs(jsonParse(user.prefs, {}));
  const dims = { genres: new Map(), themes: new Map(), studios: new Map(), decades: new Map() };
  const played = new Set();
  const playedTitles = new Set();
  const disliked = new Set();
  const lists = { loved: [], liked: [], disliked: [], wishlist: [] };
  for (const m of marks) {
    if (m.played) played.add(m.ref);
    if (m.played && m.game?.title) playedTitles.add(editionKey(m.game.title));
    const b = band(m.rating);
    if (b === 'disliked' || m.hidden) disliked.add(m.ref);
    if (b && b !== 'mixed') lists[b].push(m);
    if (m.wishlist) lists.wishlist.push(m);
    const w = m.rating != null ? ratingWeight(m.rating) : m.wishlist ? 0.6 : m.played ? 0.25 : m.hidden ? -0.6 : 0;
    const g = m.game;
    if (!w || !g) continue;
    for (const k of g.genres || []) bump(dims.genres, k, w);
    for (const k of themesOf(g.tags).slice(0, 14)) bump(dims.themes, k, w * (THEMES[k] ? 0.8 : 0.3));
    for (const s of (g.developers || []).slice(0, 2)) bump(dims.studios, s.id, w * 0.8);
    if (g.year) bump(dims.decades, Math.floor(g.year / 10) * 10, w * 0.5);
  }
  // Les univers choisis pèsent comme un bon coup de cœur, puis les avis prennent le relais.
  for (const k of prefs.genres) bump(dims.genres, k, 2.5);
  for (const k of prefs.themes) bump(dims.themes, k, 2.5);
  for (const k of prefs.avoid) bump(GENRES[k] ? dims.genres : dims.themes, k, -4);
  const affinity = Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, normalize(v)]));
  // Un jeu commencé (ou abandonné) n'est plus à proposer.
  for (const p of q.all('SELECT game_id FROM progress WHERE user_id = ?', user.id)) played.add(`g${p.game_id}`);
  const rated = marks.filter((m) => m.rating != null).length;
  return { marks, prefs, affinity, raw: dims, played, playedTitles, disliked, lists, rated, note: cleanText(user.taste_note, 800) };
}

/** Assez de matière pour juger d'un accord ? */
export const knows = (profile) => !!profile && profile.rated + profile.lists.wishlist.length + profile.prefs.genres.length + profile.prefs.themes.length >= 2;

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Accord d'un jeu avec le profil, dans [-1, 1] environ. Les dimensions sans information ne comptent pas. */
export function tasteScore(item, profile) {
  if (!knows(profile)) return 0;
  const a = profile.affinity;
  const parts = [];
  const g = (item.genres || []).map((x) => a.genres.get(x) || 0);
  if (g.length) parts.push([0.35, avg(g) + Math.min(...g) * 0.3]);
  const t = themesOf(item.tags).map((x) => a.themes.get(x) || 0).filter(Boolean);
  if (t.length) parts.push([0.45, Math.max(-1, Math.min(1, t.reduce((s, v) => s + v, 0) / 3))]);
  const s = (item.developers || []).map((x) => a.studios.get(x.id) || 0).filter(Boolean);
  if (s.length) parts.push([0.15, Math.max(...s)]);
  if (item.year) parts.push([0.05, a.decades.get(Math.floor(item.year / 10) * 10) || 0]);
  const wsum = parts.reduce((x, [w]) => x + w, 0);
  return wsum ? parts.reduce((x, [w, v]) => x + w * v, 0) / wsum : 0;
}

/**
 * Accord à plusieurs : la moyenne compte, mais celui qui aimerait le moins pèse aussi.
 * Sans compagnons, c'est l'accord de la personne.
 */
export function groupScore(item, profile) {
  const own = tasteScore(item, profile);
  if (!profile?.companions?.length) return own;
  const all = [own, ...profile.companions.map((p) => tasteScore(item, p))];
  return avg(all) * 0.6 + Math.min(...all) * 0.4;
}

/** Note de qualité, centrée sur 0 : avis des joueurs (pondérés par leur nombre) et de la presse. */
export function quality(c) {
  const players = ((c.vote * c.votes + 3.4 * 60) / (c.votes + 60) - 3.4) * 1.6;
  return players + (c.metacritic ? ((c.metacritic - 74) / 25) * 0.7 : 0);
}

const ranked = (map, n, sign) =>
  [...map]
    .filter(([, v]) => v * sign > 0)
    .sort((x, y) => (y[1] - x[1]) * sign)
    .slice(0, n)
    .map(([k]) => k);

/** Genres et thèmes préférés, pour partir des goûts quand la demande est ouverte. */
export const favourites = (profile) => ({
  genres: profile ? ranked(profile.raw.genres, 4, 1).filter((g) => g !== 'indie').slice(0, 2) : [],
  themes: profile ? ranked(profile.raw.themes, 12, 1).filter((t) => THEMES[t]).slice(0, 3) : [],
});

const titleLine = (m) => {
  if (!m.game) return null;
  const title = promptText(m.game.title, 120);
  return title ? `${title}${m.game.year ? ` (${m.game.year})` : ''}` : null;
};

/** Profil résumé pour l'IA : quelques lignes, pas plus de ~250 mots. */
export function profileText(profile) {
  if (!profile) return '';
  const lines = [];
  const names = (arr, n) => arr.map((m) => { const t = titleLine(m); return t && m.rating ? `${t} ${m.rating}/10` : t; }).filter(Boolean).slice(0, n).join('; ');
  const picked = [...profile.prefs.genres, ...profile.prefs.themes];
  if (picked.length) lines.push(`Genres and themes they chose: ${picked.join(', ')}`);
  if (profile.prefs.avoid.length) lines.push(`Genres and themes they do not want: ${profile.prefs.avoid.join(', ')}`);
  // Notes sur 10 : 9-10 coup de cœur, 6-8 aimé, 5 mitigé, 4 et moins pas aimé.
  if (profile.lists.loved.length) lines.push(`Loved (rated out of 10): ${names(profile.lists.loved, 15)}`);
  if (profile.lists.liked.length) lines.push(`Liked: ${names(profile.lists.liked, 12)}`);
  const mixed = profile.marks.filter((m) => band(m.rating) === 'mixed');
  if (mixed.length) lines.push(`Mixed feelings: ${names(mixed, 6)}`);
  if (profile.lists.disliked.length) lines.push(`Disliked: ${names(profile.lists.disliked, 10)}`);
  const genres = ranked(profile.raw.genres, 5, 1);
  const themes = ranked(profile.raw.themes, 8, 1).map((k) => promptText(k, 50));
  const bad = [...ranked(profile.raw.genres, 3, -1), ...ranked(profile.raw.themes, 3, -1)].filter((k) => !profile.prefs.avoid.includes(k)).map((k) => promptText(k, 50));
  if (genres.length) lines.push(`Favourite genres: ${genres.join(', ')}`);
  if (themes.length) lines.push(`Recurring themes they like: ${themes.join(', ')}`);
  if (bad.length) lines.push(`They tend to dislike: ${bad.join(', ')}`);
  if (profile.note) {
    const note = truncate(cleanText(String(profile.note).replace(/[\r\n]+/g, ' '), 800).replace(/"/g, "'"), 400);
    if (note) lines.push(`In their own words: "${note}"`);
  }
  // Ce que les recherches précédentes ont donné, une fois les jeux essayés : de quoi corriger le tir.
  for (const [key, label] of [['hits', 'Earlier suggestions they then played and enjoyed'], ['misses', 'Earlier suggestions they then played and disliked (avoid what made these miss)']]) {
    const list = (profile.feedback?.[key] || []).slice(0, 8).map((h) => promptText(h, 130)).filter(Boolean);
    if (list.length) lines.push(`${label}: ${list.join('; ')}`);
  }
  return lines.join('\n');
}

/** Ce que la personne a déjà joué, pour que l'IA ne le propose pas. */
export function playedText(profile, n = 40) {
  const out = profile.marks.filter((m) => m.played || m.rating != null || m.hidden).map(titleLine).filter(Boolean).slice(0, n).join('; ');
  return truncate(out, 2400);
}

/** Résumé lisible pour la page « Mes goûts ». */
export function profileSummary(profile) {
  const dim = (map, n, label, keep = () => true) =>
    [...map]
      .filter(([k]) => keep(k))
      .sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
      .slice(0, n)
      .map(([k, v]) => ({ key: String(k), label: label(k), value: Math.round(v * 100) / 100 }));
  const studios = new Map();
  for (const m of profile.marks) for (const s of m.game?.developers || []) studios.set(s.id, s.name);
  return {
    rated: profile.rated,
    played: profile.played.size,
    wishlist: profile.lists.wishlist.length,
    prefs: profile.prefs,
    genres: dim(profile.raw.genres, 10, genreLabel),
    themes: dim(profile.raw.themes, 12, tagLabel, (k) => !!THEMES[k]),
    studios: ranked(profile.raw.studios, 6, 1).map((id) => ({ id, name: studios.get(id) })).filter((s) => s.name),
    decades: [...profile.raw.decades].sort((x, y) => x[0] - y[0]).map(([k, v]) => ({ key: String(k), label: `${k}`, value: Math.round(v * 100) / 100 })),
  };
}

/** Jeux proposés par les recherches passées, puis joués et notés : réussites et ratés. */
export function suggestionFeedback(userId, profile) {
  const byRef = new Map(profile.marks.map((m) => [m.ref, m]));
  const out = { hits: [], misses: [] };
  const done = new Set();
  for (const s of q.all('SELECT results FROM searches WHERE user_id = ? ORDER BY id DESC LIMIT 40', userId)) {
    for (const it of jsonParse(s.results, {}).items || []) {
      const m = byRef.get(it.ref);
      if (!m || m.rating == null || done.has(it.ref)) continue;
      done.add(it.ref);
      const line = `${it.title}${it.year ? ` (${it.year})` : ''}, ${m.rating}/10`;
      if (m.rating >= LIKED) out.hits.push(line);
      else if (m.rating <= DISLIKED) out.misses.push(line);
    }
  }
  return out;
}
