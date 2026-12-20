// Préchargement : quand on s'apprête à ouvrir une fiche (survol, focus, doigt posé), on la demande déjà.
// Le résultat attend quelques secondes ; l'ouverture le reprend s'il est là, sinon elle le demande elle-même.
import { api } from './api.js';
import { img } from './ui.js';

const TTL = 45_000;
const waiting = new Map(); // id → { at, promise }

export function prefetchGame(id) {
  const hit = waiting.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.promise;
  const promise = api.get(`/game/${id}?lite=1`);
  promise.then((d) => warmImage(d.image || d.art), () => waiting.delete(id));
  waiting.set(id, { at: Date.now(), promise });
  // Peu de fiches gardées en attente.
  if (waiting.size > 12) waiting.delete(waiting.keys().next().value);
  return promise;
}

/** La fiche d'un jeu : celle préchargée si elle l'est, sinon une nouvelle demande. Usage unique. */
export function takeGame(id) {
  const hit = waiting.get(id);
  waiting.delete(id);
  return hit && Date.now() - hit.at < TTL ? hit.promise : api.get(`/game/${id}?lite=1`);
}

/** Charge une image pour le cache du navigateur, sans l'afficher. */
export function warmImage(path, size = 'wide') {
  const url = img(path, size);
  if (url) new Image().src = url;
}

const idOf = (el) => /^#\/j\/(\d+)$/.exec(el?.closest?.('a[href^="#/j/"]')?.getAttribute('href') || '')?.[1];

/** Un seul jeu d'écouteurs pour toute l'application. */
export function bindPrefetch() {
  let timer = null;
  const arm = (e, delay) => {
    const id = idOf(e.target);
    if (!id) return;
    clearTimeout(timer);
    timer = setTimeout(() => prefetchGame(Number(id)).catch(() => {}), delay);
  };
  const cancel = () => clearTimeout(timer);
  // Souris : un court instant sur le lien suffit à montrer l'intention. Doigt ou clavier : tout de suite.
  document.addEventListener('mouseover', (e) => arm(e, 120), { passive: true });
  document.addEventListener('mouseout', cancel, { passive: true });
  document.addEventListener('touchstart', (e) => arm(e, 0), { passive: true });
  document.addEventListener('focusin', (e) => arm(e, 200));
}
