// Petits outils d'interface : échappement, images RAWG, icônes, notifications, formats.
import { state } from './state.js';
import { genreLabel, platformShort } from './vocab.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const SIZES = { thumb: 'resize/200/-/', tile: 'resize/420/-/', card: 'resize/640/-/', crop: 'crop/600/400/', wide: 'resize/1280/-/' };

/** Adresse d'une image RAWG à la bonne taille. On n'accepte que la forme de chemin attendue. */
export function img(path, size = 'card') {
  if (!path || !/^(?:games|screenshots)\/[\w./-]+$/.test(path)) return '';
  return `${state.about?.images || 'https://media.rawg.io/media'}/${SIZES[size] || SIZES.card}${path}`;
}

/**
 * Fondu enchaîné d'une image qui arrive : la miniature déjà affichée (fond du conteneur `.blurup`)
 * reste visible jusqu'à ce que la version nette soit chargée.
 */
export function fadeIn(root = document) {
  for (const im of $$('.blurup img[data-fade]:not(.in)', root)) {
    const show = () => im.classList.add('in');
    if (im.complete) show();
    else {
      im.addEventListener('load', show, { once: true });
      im.addEventListener('error', show, { once: true });
    }
  }
}

export const nf = (n) => Number(n || 0).toLocaleString('fr-FR');
export const vote = (v) => String(Number(v || 0).toFixed(1)).replace('.', ',');
/** Durée moyenne d'une partie complète. */
export const hours = (h) => (h ? `${nf(h)}\u00a0h` : '');
/** Formate un montant dans la devise voulue (« 9,20 € », « 8,80 CHF », « 10,00 $ »). */
export function money(v, currency = 'USD', { approx = false } = {}) {
  const n = Number(v || 0);
  if (n === 0) return 'Gratuit';
  const c = String(currency || 'USD').toUpperCase();
  const num = n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const suffix = c === 'EUR' ? '€' : c === 'CHF' ? 'CHF' : '$';
  return `${approx ? '≈\u00a0' : ''}${num}\u00a0${suffix}`;
}
/** Les prix bruts en dollars (coûts IA ou repli). */
export const usd = (v) => money(v, 'USD');
export const yearOf = (t) => (t.year ? String(t.year) : t.tba ? 'Date à venir' : '');

/** Les machines principales d'un jeu, en abrégé. */
export const machines = (t, max = 4) => {
  const all = [...new Set((t.platforms || []).map(platformShort).filter(Boolean))];
  return all.length > max ? `${all.slice(0, max).join(', ')}…` : all.join(', ');
};

/** Ligne d'infos commune aux cartes : année, durée, genres, machines. */
export const metaOf = (t, { genres = 2 } = {}) =>
  [yearOf(t), t.playtime ? `environ ${hours(t.playtime)}` : '', (t.genres || []).slice(0, genres).map(genreLabel).join(', '), machines(t)].filter(Boolean);
export const metaHtml = (t, opts) => metaOf(t, opts).map((m) => `<span>${esc(m)}</span>`).join('');

/** Note de la presse (Metacritic), en pastille. */
export const press = (n) => (n ? `<span class="press ${n >= 75 ? 'good' : n >= 55 ? 'mid' : 'low'}" title="Note de la presse (Metacritic)">${Number(n)}</span>` : '');

export function timeAgo(s) {
  const d = Date.parse(String(s).replace(' ', 'T') + 'Z');
  const diff = (Date.now() - d) / 1000;
  if (diff < 60) return "à l'instant";
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 7) return `il y a ${Math.floor(diff / 86400)} j`;
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

// ---------------------------------------------------------------- icônes (traits, 24×24)

const P = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>',
  bookmark: '<path d="M6 3.5h12v17l-6-4-6 4z"/>',
  bookmarked: '<path d="M6 3.5h12v17l-6-4-6 4z" fill="currentColor"/>',
  pad: '<path d="M7.5 7h9a5 5 0 0 1 4.9 6l-.7 3.4a2.4 2.4 0 0 1-4.3.9L15 15.5H9l-1.4 1.8a2.4 2.4 0 0 1-4.3-.9L2.6 13a5 5 0 0 1 4.9-6z"/><path d="M8 9.8v3M6.5 11.3h3M15.5 10.2h.01M17.4 12.2h.01"/>',
  played: '<path d="M7.5 7h9a5 5 0 0 1 4.9 6l-.7 3.4a2.4 2.4 0 0 1-4.3.9L15 15.5H9l-1.4 1.8a2.4 2.4 0 0 1-4.3-.9L2.6 13a5 5 0 0 1 4.9-6z" fill="currentColor" fill-opacity=".2"/><path d="m9 11.2 2.2 2.1 4-4"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="2.6"/>',
  price: '<path d="M11.5 3.5H20v8.5l-8.6 8.5a1.6 1.6 0 0 1-2.3 0L3.6 15a1.6 1.6 0 0 1 0-2.3z"/><path d="M15.8 8.2h.01" stroke-width="2.6"/>',
  lang: '<path d="M3.5 6h9M8 4v2M11 6c-.8 3.6-3.2 6.4-7 8M5.6 9c1.2 2 3 3.6 5.4 4.6M12.5 20l4-9 4 9M14 17h5"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/>',
  star: '<path d="M12 3.8l2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z"/>',
  hearted: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z" fill="currentColor"/>',
  up: '<path d="M7 10.5V20H4v-9.5zM7 10.5 11 3c1.7 0 2.7 1.2 2.4 2.8L12.8 9H18a2 2 0 0 1 2 2.3l-1.2 6.9A2 2 0 0 1 16.8 20H7"/>',
  down: '<path d="M17 13.5V4h3v9.5zM17 13.5 13 21c-1.7 0-2.7-1.2-2.4-2.8l.6-3.2H6a2 2 0 0 1-2-2.3l1.2-6.9A2 2 0 0 1 7.2 4H17"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1.2-3.8 4-5.5 7.5-5.5s6.3 1.7 7.5 5.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3m0 13v3M2.5 12h3m13 0h3M5.3 5.3l2.1 2.1m9.2 9.2 2.1 2.1M5.3 18.7l2.1-2.1m9.2-9.2 2.1-2.1"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  send: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  external: '<path d="M14 4h6v6m0-6-9 9M18 14v6H4V6h6"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4v4h4"/><path d="M12 7.5V12l3 2"/>',
  cards: '<rect x="6.5" y="3.5" width="11" height="15" rx="1.5"/><path d="M4 7v12.5a1.5 1.5 0 0 0 1.5 1.5H15"/>',
  logout: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
  listadd: '<path d="M4 6h11M4 12h11M4 18h7M18 14v7M14.5 17.5h7"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  download: '<path d="M12 4v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
  bell: '<path d="M6 16V10a6 6 0 0 1 12 0v6l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  screen: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 20.5h8"/>',
};
export const icon = (name, cls = '') =>
  `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// ---------------------------------------------------------------- notifications

export function toast(message, { kind = 'info', action, onAction, ms = 4200 } = {}) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button" class="toast-action">${esc(action)}</button>` : ''}`;
  if (action) el.querySelector('button').addEventListener('click', () => {
    onAction?.();
    el.remove();
  });
  box.append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}
export const toastError = (err) => toast(err?.message || String(err), { kind: 'error', ms: 6000 });

/** Transition de vue animée quand le navigateur sait la faire (sinon, changement direct). */
export function transition(fn) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return fn();
  return document.startViewTransition(fn).updateCallbackDone;
}

export const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

/** Logo : une croix directionnelle dont une branche, allumée, montre la voie. */
export function wordmark(name = 'GameFinder') {
  return `<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><path class="brand-pad" d="M11 3.5h7.5v25H11V21H3.5V11H11z"/><path d="M20.5 9 30 16l-9.5 7z" fill="currentColor"/></svg><span class="brand-name">${esc(name)}</span>`;
}

/** Date courte en français (« 12 janv. »), pour une sortie prochaine. */
export const shortDate = (d) => {
  const t = Date.parse(String(d || ''));
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '';
};

/** Adresse complète d'une page de l'application (lien de partage, de réinitialisation). */
export const appUrl = (hash) => `${location.origin}${location.pathname}${hash}`;

/** Copie un texte ; renvoie false si le navigateur refuse (page non sécurisée, permission). */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
