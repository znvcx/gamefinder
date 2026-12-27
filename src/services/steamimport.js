// Import de la bibliothèque Steam publique (jeux possédés et temps de jeu) via l'API Web Steam.
// Lecture seule, profil public uniquement, aucun mot de passe Steam.
import { config } from '../config.js';
import { q, now, tx } from '../db/index.js';
import { getSetting } from './settings.js';
import { HttpError, cleanText, jsonParse, pool } from '../lib/util.js';
import { findGame, similarity } from '../rawg/api.js';
import { ensureGame, writeMarkSync } from './marks.js';
import { sanitizePrefs } from '../reco/taste.js';

export const steamImportEnabled = () => getSetting('features.enableSteamImport') !== false;
const steamApiKey = () => String(getSetting('integrations.steamApiKey') || '').trim();
const importMax = () => Math.max(20, Math.min(1000, Number(getSetting('integrations.steamImportMax')) || 200));

const PRIVATE_MSG =
  'Ce profil Steam semble privé. Pour l’importer : ouvre ton profil Steam → Modifier le profil → Paramètres de confidentialité → passe « Détails des jeux » sur « Public », puis réessaie.';

async function steamWeb(path, params) {
  const base = (config.steamApiBase || 'https://api.steampowered.com').replace(/\/+$/, '');
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let res;
  try {
    res = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': config.userAgent },
      signal: AbortSignal.timeout(12_000),
      redirect: 'error',
    });
  } catch {
    throw new HttpError(502, 'Steam ne répond pas. Réessaie dans un moment.');
  }
  if (res.status === 403 || res.status === 401) {
    res.body?.cancel?.().catch(() => {});
    throw new HttpError(400, 'La clé API Steam de cette instance a été refusée.');
  }
  if (!res.ok) {
    res.body?.cancel?.().catch(() => {});
    throw new HttpError(502, `Steam a répondu ${res.status}.`);
  }
  return res.json();
}

/** Extrait un SteamID64 ou un pseudo vanity depuis une URL ou une saisie brute. */
export function parseSteamInput(raw) {
  const s = cleanText(raw, 200);
  if (!s) return null;
  if (/^\d{17}$/.test(s)) return { steamId: s, vanity: null };
  const profileMatch = /steamcommunity\.com\/profiles\/(\d{17})/i.exec(s);
  if (profileMatch) return { steamId: profileMatch[1], vanity: null };
  const vanityMatch = /steamcommunity\.com\/id\/([\w-]{2,64})/i.exec(s);
  if (vanityMatch) return { steamId: null, vanity: vanityMatch[1] };
  if (/^[\w-]{2,64}$/.test(s)) return { steamId: null, vanity: s };
  return null;
}

export async function resolveSteamId(input, key = steamApiKey()) {
  const parsed = parseSteamInput(input);
  if (!parsed) throw new HttpError(400, 'Indique ton SteamID64 (17 chiffres), ton pseudo Steam ou l’URL de ton profil.');
  if (parsed.steamId) return { steamId: parsed.steamId, name: parsed.steamId };
  const data = await steamWeb('/ISteamUser/ResolveVanityURL/v1/', { key, vanityurl: parsed.vanity });
  if (data?.response?.success !== 1 || !/^\d{17}$/.test(String(data.response.steamid || ''))) {
    throw new HttpError(404, `Profil Steam « ${parsed.vanity} » introuvable.`);
  }
  return { steamId: String(data.response.steamid), name: parsed.vanity };
}

export async function fetchOwnedGames(steamId, key = steamApiKey()) {
  const data = await steamWeb('/IPlayerService/GetOwnedGames/v1/', {
    key,
    steamid: steamId,
    include_appinfo: 1,
    include_played_free_games: 1,
    format: 'json',
  });
  const resp = data?.response;
  if (!resp || !Array.isArray(resp.games)) throw new HttpError(400, PRIVATE_MSG);
  return resp.games
    .map((g) => ({
      appid: Number(g.appid),
      name: cleanText(g.name || '', 140),
      hours: Math.round(((Number(g.playtime_forever) || 0) / 60) * 10) / 10,
    }))
    .filter((g) => Number.isInteger(g.appid) && g.appid > 0 && g.name)
    .sort((a, b) => b.hours - a.hours);
}

/** Relie un jeu Steam à RAWG via la table `steam_map` (sans réinterroger inutilement). */
async function matchSteamGame(game) {
  const cachedRow = q.one('SELECT rawg_id FROM steam_map WHERE appid = ?', game.appid);
  if (cachedRow) return cachedRow.rawg_id || null;
  let found;
  try {
    found = await findGame({ title: game.name });
  } catch {
    // Erreur transitoire RAWG : ne pas figer rawg_id à null dans steam_map.
    return null;
  }
  const rawgId = found && similarity(game.name, found.title) >= 0.92 ? found.id : null;
  q.run(
    'INSERT INTO steam_map (appid, rawg_id, checked_at) VALUES (?, ?, ?) ON CONFLICT (appid) DO UPDATE SET rawg_id = excluded.rawg_id, checked_at = excluded.checked_at',
    game.appid,
    rawgId,
    now()
  );
  return rawgId;
}

/**
 * Importe la bibliothèque Steam d'une personne.
 * Ne remplace JAMAIS une note existante. Enregistre les heures jouées dans `progress`.
 */
export async function importSteamLibrary(user, input, onProgress = () => {}, signal = null) {
  if (!steamImportEnabled()) throw new HttpError(403, 'L’import Steam est désactivé sur cette instance.');
  const key = steamApiKey();
  if (!key) throw new HttpError(400, 'La clé API Steam n’est pas encore configurée par l’administration.');

  const resolved = await resolveSteamId(input, key);
  const allGames = await fetchOwnedGames(resolved.steamId, key);
  signal?.throwIfAborted();
  if (!allGames.length) throw new HttpError(400, PRIVATE_MSG);

  const games = allGames.slice(0, importMax());
  const total = games.length;
  let done = 0;
  let imported = 0;
  let skipped = 0;
  const notFound = [];

  const matched = await pool(games, 3, async (g) => {
    if (signal?.aborted) return null;
    const rawgId = await matchSteamGame(g);
    if (rawgId) await ensureGame(rawgId).catch(() => {});
    onProgress({ done: ++done, total, current: g.name });
    return { g, rawgId };
  });
  signal?.throwIfAborted();

  tx(() => {
    for (const r of matched) {
      if (r instanceof Error) continue;
      const { g, rawgId } = r;
      if (!rawgId) {
        if (notFound.length < 40) notFound.push(g.name);
        continue;
      }
      const existing = q.one('SELECT played, rating FROM marks WHERE user_id = ? AND game_id = ?', user.id, rawgId);
      // Ne jamais écraser une note saisie à la main.
      if (existing && existing.rating != null) {
        skipped++;
      } else {
        const estimatedRating = g.hours >= 50 ? 9 : g.hours >= 10 ? 7 : null;
        if (estimatedRating !== null || g.hours >= 1) {
          writeMarkSync(user, rawgId, {
            played: true,
            ...(estimatedRating !== null ? { rating: estimatedRating } : {}),
          });
          imported++;
        } else {
          skipped++;
        }
      }
      if (g.hours >= 1) {
        const prev = q.one('SELECT state, hours FROM progress WHERE user_id = ? AND game_id = ?', user.id, rawgId);
        // Un suivi déjà choisi à la main est gardé ; seules les heures montent.
        const state = prev?.state || (g.hours >= 10 ? 'done' : 'playing');
        const hours = Math.max(Number(prev?.hours) || 0, Math.round(g.hours));
        q.run(
          `INSERT INTO progress (user_id, game_id, state, hours, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, game_id) DO UPDATE SET hours = excluded.hours`,
          user.id,
          rawgId,
          state,
          hours,
          now()
        );
      }
    }
    const prevPrefs = jsonParse(user.prefs, {});
    const nextPrefs = sanitizePrefs({ ...prevPrefs, steamId: resolved.steamId, steamName: resolved.name });
    q.run('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify(nextPrefs), user.id);
  });

  return { steamId: resolved.steamId, steamName: resolved.name, total, imported, skipped, notFound };
}
