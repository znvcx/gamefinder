// Ce que la personne ne veut pas qu'on lui propose. Repéré d'après les étiquettes RAWG (en anglais) :
// c'est une aide, pas une garantie, car toutes les fiches ne sont pas renseignées.
import { jsonParse, cleanText, promptText, norm } from '../lib/util.js';
import { forAge } from './ages.js';

export const LIMITS = {
  gore: { label: 'Gore et sang', words: ['gore', 'blood', 'violent'] },
  horror: { label: 'Horreur et sursauts', words: ['horror', 'jump scare', 'survival horror', 'psychological horror'] },
  sexual: { label: 'Nudité et contenu sexuel', words: ['nudity', 'sexual content', 'nsfw', 'erotic'] },
  purchases: { label: 'Achats intégrés', words: ['in app purchase', 'loot box', 'microtransaction'] },
  gambling: { label: 'Jeux d’argent', words: ['gambling', 'casino', 'slot'] },
  online: { label: 'Jeux en ligne massifs', words: ['mmo', 'mmorpg', 'massively multiplayer'] },
  hard: { label: 'Jeux très punitifs', words: ['difficult', 'souls like', 'permadeath', 'perma death'] },
  war: { label: 'Guerre réaliste', words: ['war', 'world war ii', 'world war i', 'military'] },
  spiders: { label: 'Araignées', words: ['spider', 'arachnophobia'] },
};

export function sanitizeLimits(raw) {
  const keys = [...new Set(Array.isArray(raw?.keys) ? raw.keys : [])].filter((k) => Object.hasOwn(LIMITS, k));
  const words = [...new Set((Array.isArray(raw?.words) ? raw.words : []).map((w) => cleanText(w, 40).toLowerCase()).filter((w) => w.length > 2))].slice(0, 15);
  return { keys, words };
}
export const userLimits = (user) => sanitizeLimits(jsonParse(user?.limits, {}));
export const hasLimits = (l) => !!(l && (l.keys.length || l.words.length));

/** Réunion des limites de plusieurs personnes (on joue ensemble). */
export const mergeLimits = (list) => ({
  keys: [...new Set(list.flatMap((l) => l.keys))],
  words: [...new Set(list.flatMap((l) => l.words))].slice(0, 30),
});

// Étiquettes et mots saisis s'écrivent pareil : « sci-fi » doit reconnaître l'étiquette « sci-fi ».
const plain = (s) => norm(s).replace(/-/g, ' ');

const found = (tags, word) => {
  const re = new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?([^a-z]|$)`);
  return tags.some((t) => re.test(t));
};

/** Libellés des limites que ce jeu touche (vide = rien de repéré). */
export function limitHits(d, limits) {
  if (!hasLimits(limits)) return [];
  const tags = [...(d?.tags || []), ...(d?.genres || [])].map(plain);
  const hits = limits.keys.filter((k) => LIMITS[k].words.some((w) => found(tags, w))).map((k) => LIMITS[k].label);
  return [...hits, ...limits.words.filter((w) => found(tags, plain(w)))];
}

/** Consigne pour l'IA (en anglais, comme le reste des consignes). */
export function limitsPrompt(limits) {
  if (!hasLimits(limits)) return '';
  const words = [...limits.keys.flatMap((k) => LIMITS[k].words.slice(0, 3)), ...limits.words.map((w) => promptText(w, 40).replace(/"/g, "'"))].filter(Boolean);
  return words.length ? `Never suggest games that involve any of: """${words.join(', ')}""".` : '';
}

/** Pour ce qui est proposé (et non les listes de la personne) : l'âge du compte, plus ses limites. */
export function forSuggestions(list, user) {
  const limits = userLimits(user);
  return forAge(list, user).filter((c) => !limitHits(c, limits).length);
}
