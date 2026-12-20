// Alertes (sorties, baisses de prix, conseils reçus) et retour sur les jeux conseillés.
import { api } from '../api.js';
import { esc, timeAgo, toastError } from '../ui.js';

const feeling = (m) => {
  if (m?.rating === 2) return 'coup de cœur';
  if (m?.rating === 1) return 'a aimé';
  if (m?.rating === -1) return "n'a pas aimé";
  if (m?.played) return 'y a joué';
  if (m?.wishlist) return 'compte y jouer';
  return 'pas encore de réponse';
};

export async function render(el) {
  const [{ alerts }, { sent }] = await Promise.all([api.get('/alerts'), api.get('/recos')]);
  el.innerHTML = `<div class="page narrow">
    <h1 class="h-page">Alertes</h1>
    ${
      alerts.length
        ? `<ul class="alerts">${alerts.map((a) => `<li class="${a.read ? '' : 'new'}"><a href="${a.link.startsWith('#/') ? esc(a.link) : '#/'}"><span>${esc(a.message)}</span><small>${timeAgo(a.createdAt)}</small></a></li>`).join('')}</ul>`
        : '<div class="empty"><h2>Rien de neuf</h2><p>Tu seras prévenu ici quand un jeu de ta liste sort ou baisse de prix, et quand quelqu’un te conseille un jeu.</p></div>'
    }
    ${
      sent.length
        ? `<section class="panel"><h2>Ce que tu as conseillé</h2><ul class="alerts">${sent.map((s) => `<li><a href="#/j/${s.id}"><span><b>${esc(s.title)}</b> à ${esc(s.to)}</span><small>${esc(feeling(s.mark))}</small></a></li>`).join('')}</ul></section>`
        : ''
    }
  </div>`;
  if (alerts.some((a) => !a.read)) {
    try {
      await api.post('/alerts/read');
      window.dispatchEvent(new CustomEvent('gf:alerts', { detail: 0 }));
    } catch (err) {
      toastError(err);
    }
  }
}
