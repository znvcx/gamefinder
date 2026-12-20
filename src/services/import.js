// Import d'une liste de jeux : export GameFinder (JSON) ou tableau CSV avec une colonne « titre ».
import { HttpError, norm, jsonParse, cleanText, pool } from '../lib/util.js';
import { findGame } from '../rawg/api.js';
import { ensureGame, writeMarkSync } from './marks.js';

export const MAX_ENTRIES = 500;

/** Découpe un CSV (virgule, point-virgule ou tabulation ; guillemets doublés). */
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const head = src.slice(0, src.indexOf('\n') < 0 ? undefined : src.indexOf('\n'));
  const sep = [',', ';', '\t'].map((s) => [s, head.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  endRow();
  return rows;
}

const COLUMNS = {
  title: ['titre', 'title', 'name', 'nom', 'jeu', 'game'],
  year: ['annee', 'year', 'sortie', 'release year'],
  rating: ['note', 'rating', 'score', 'avis'],
  status: ['statut', 'status', 'etat', 'liste', 'list'],
};

/** Note sur une échelle quelconque → avis : 2 coup de cœur, 1 aimé, -1 pas aimé, null sans avis. */
export function ratingFrom(value, scale) {
  const v = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(v) || v <= 0 || !scale) return null;
  const f = v / scale;
  return f >= 0.9 ? 2 : f >= 0.7 ? 1 : f <= 0.4 ? -1 : null;
}
const scaleOf = (values) => {
  const max = Math.max(0, ...values.map((v) => Number(String(v).replace(',', '.'))).filter(Number.isFinite));
  return [5, 10, 20, 100].find((s) => max <= s) || null;
};
const WISH = /wish|souhait|a jouer|envie|backlog|plan/;

function fromCsv(text) {
  const rows = parseCsv(text);
  const head = (rows[0] || []).map((h) => norm(h).replace(/[^a-z0-9]+/g, ' ').trim());
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
  if (col.title < 0) return [];
  const get = (r, k) => (col[k] < 0 ? '' : String(r[col[k]] ?? '').trim());
  const scale = scaleOf(rows.slice(1).map((r) => get(r, 'rating')));
  return rows.slice(1).map((r) => {
    const rating = ratingFrom(get(r, 'rating'), scale);
    const mark = rating !== null ? { rating } : WISH.test(norm(get(r, 'status'))) ? { wishlist: true } : { played: true };
    return { title: cleanText(get(r, 'title'), 160), year: Number(/\d{4}/.exec(get(r, 'year'))?.[0]) || null, mark };
  });
}

function fromExport(text) {
  const data = jsonParse(text, null);
  return (Array.isArray(data?.marks) ? data.marks : []).map((m) => ({
    id: Number.isInteger(m.gameId) && m.gameId > 0 ? m.gameId : null,
    title: cleanText(m.title, 160),
    year: Number(m.year) || null,
    mark: [2, 1, -1].includes(m.rating) ? { rating: m.rating } : m.wishlist ? { wishlist: true } : m.hidden ? { hidden: true } : { played: true },
  }));
}

/** Entrées lisibles d'un fichier ({ name, text }). */
export function readFile({ text }) {
  const list = /^\s*\{/.test(text) ? fromExport(text) : fromCsv(text);
  const entries = list.filter((e) => e.title || e.id);
  if (!entries.length) throw new HttpError(400, "Aucun jeu reconnu. Formats lus : l'export de GameFinder, ou un CSV avec une colonne « titre » (et, au choix, année, note, statut).");
  if (entries.length > MAX_ENTRIES) throw new HttpError(400, `${MAX_ENTRIES} jeux au plus par import : découpe le fichier.`);
  return entries;
}

/** Retrouve chaque jeu sur RAWG et enregistre l'avis. onProgress({ done, total }) au fil de l'eau. */
export async function runImport(user, entries, onProgress) {
  let done = 0;
  const missing = [];
  let imported = 0;
  await pool(entries, 4, async (e) => {
    try {
      const id = e.id || (await findGame(e))?.id;
      if (!id) throw new Error('introuvable');
      await ensureGame(id);
      writeMarkSync(user, id, e.mark);
      imported++;
    } catch {
      missing.push(e.title || `g${e.id}`);
    }
    onProgress({ done: ++done, total: entries.length });
  });
  return { imported, missing: missing.slice(0, 60), missingCount: missing.length };
}
