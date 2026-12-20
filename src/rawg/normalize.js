// Mise en forme des réponses RAWG : une carte compacte (listes) et une fiche complète (page d'un jeu).
// Les cartes portent déjà genres, thèmes, machines et durée : la plupart des contraintes se vérifient sans lire la fiche.

const year = (d) => (/^\d{4}/.test(d || '') ? Number(d.slice(0, 4)) : null);
const slugs = (list) => (list || []).map((x) => x?.slug).filter(Boolean);
const ADULT_TAGS = new Set(['hentai', 'nsfw', 'porn', 'eroge', 'sexual-content', 'adult']);

/** Chemin d'une image RAWG (« games/456/….jpg ») ; toute autre adresse est ignorée. */
export function imagePath(url) {
  const m = /\/media\/((?:games|screenshots)\/[\w./-]+\.(?:jpe?g|png|webp|svg))$/i.exec(String(url || ''));
  return m && !m[1].includes('..') ? m[1] : null;
}

export function card(r) {
  const tags = (r.tags || []).filter((t) => !t.language || t.language === 'eng').map((t) => t.slug).filter(Boolean);
  const esrb = r.esrb_rating?.slug || null;
  return {
    id: r.id,
    title: r.name || '',
    year: year(r.released),
    date: r.released || null,
    tba: !!r.tba,
    image: imagePath(r.background_image),
    genres: slugs(r.genres),
    tags: tags.slice(0, 30),
    platforms: (r.platforms || []).map((p) => p.platform?.id).filter(Number.isInteger),
    vote: Math.round((r.rating || 0) * 10) / 10,
    votes: r.ratings_count || 0,
    added: r.added || 0,
    metacritic: r.metacritic || null,
    playtime: r.playtime || null,
    esrb,
    adult: esrb === 'adults-only' || tags.some((t) => ADULT_TAGS.has(t)),
  };
}

export const ref = (c) => `g${c.id}`;
export function parseRef(s) {
  const m = /^g(\d{1,9})$/.exec(String(s || ''));
  return m ? Number(m[1]) : null;
}

const plain = (html) =>
  String(html || '')
    .replace(/<br\s*\/?>|<\/(?:p|h\d|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{2,}/g, '\n\n')
    .trim();

/** Fiche complète, depuis /games/{id}. */
export function details(d) {
  return {
    ...card(d),
    overview: (d.description_raw || plain(d.description)).slice(0, 4000),
    developers: (d.developers || []).slice(0, 4).map((x) => ({ id: x.id, name: x.name })),
    publishers: (d.publishers || []).slice(0, 3).map((x) => x.name),
    platformNames: (d.platforms || []).map((p) => p.platform?.name).filter(Boolean),
    slug: /^[\w-]+$/.test(d.slug || '') ? d.slug : null,
    art: imagePath(d.background_image_additional),
    website: /^https?:\/\//.test(d.website || '') ? d.website : null,
    seriesCount: d.game_series_count || 0,
    storeCount: (d.stores || []).length,
  };
}

/** Données gardées en base pour la bibliothèque et le profil de goût. */
export const stored = ({ website, platformNames, art, ...rest }) => ({ ...rest, overview: (rest.overview || '').slice(0, 600) });
