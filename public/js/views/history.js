import { api } from '../api.js';
import { esc, img, icon, $, timeAgo, toast, toastError } from '../ui.js';

const UNDO_MS = 5000;

export async function render(el) {
  const { searches } = await api.get('/search');
  const pendingDeletes = new Map(); // id → { timer, commit }
  const flushAll = () => {
    for (const [id, entry] of [...pendingDeletes]) {
      clearTimeout(entry.timer);
      pendingDeletes.delete(id);
      entry.commit();
    }
  };
  el.innerHTML = `<div class="page">
    <h1 class="h-page">Mes recherches</h1>
    ${
      searches.length
        ? `<ul class="history">${searches
            .map(
              (s) => `<li data-id="${esc(s.id)}"><a href="#/r/${esc(s.id)}">
          <span class="recent-arts">${s.images.slice(0, 3).map((p) => `<img src="${img(p, 'thumb')}" alt="" loading="lazy">`).join('')}</span>
          <span class="history-text"><q>${esc(s.prompt)}</q><small>${timeAgo(s.createdAt)}, ${s.count} jeu${s.count > 1 ? 'x' : ''}${feedback(s.feedback)}</small></span></a>
          <button type="button" class="icon-btn" data-del aria-label="Supprimer cette recherche">${icon('trash')}</button></li>`
            )
            .join('')}</ul>
           <button type="button" class="link danger" data-clear>Effacer tout l'historique</button>`
        : '<div class="empty"><h2>Aucune recherche pour le moment</h2><p>Tes recherches sont gardées ici : tu peux y revenir et les affiner plus tard.</p><a class="btn btn-lamp" href="#/">Faire une recherche</a></div>'
    }
  </div>`;
  el.onclick = async (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      const li = del.closest('li');
      const id = li.dataset.id;
      if (pendingDeletes.has(id)) return;
      del.disabled = true;
      li.hidden = true;
      const commit = () => {
        api.del(`/search/${id}`).catch((err) => {
          li.hidden = false;
          del.disabled = false;
          toastError(err);
        });
      };
      const timer = setTimeout(() => {
        pendingDeletes.delete(id);
        li.remove();
        commit();
      }, UNDO_MS);
      pendingDeletes.set(id, { timer, commit });
      toast('Recherche supprimée.', {
        ms: UNDO_MS,
        action: 'Annuler',
        onAction: () => {
          const entry = pendingDeletes.get(id);
          if (!entry) return;
          clearTimeout(entry.timer);
          pendingDeletes.delete(id);
          li.hidden = false;
          del.disabled = false;
        },
      });
    }
    const clear = e.target.closest('[data-clear]');
    if (clear && confirm('Effacer toutes tes recherches ? Tes avis sur les jeux sont conservés.')) {
      for (const entry of pendingDeletes.values()) clearTimeout(entry.timer);
      pendingDeletes.clear();
      clear.disabled = true;
      try {
        await api.del('/search');
        render(el);
      } catch (err) {
        clear.disabled = false;
        toastError(err);
      }
    }
  };
  window.addEventListener('pagehide', flushAll);
  $('a', el)?.focus({ preventScroll: true });
  return () => {
    window.removeEventListener('pagehide', flushAll);
    flushAll();
  };
}

/** Ce que la personne a pensé des jeux proposés, une fois essayés. */
function feedback(f) {
  if (!f?.played) return '';
  const good = f.loved + f.liked;
  const parts = [good && `${good} aimé${good > 1 ? 's' : ''}`, f.disliked && `${f.disliked} pas aimé${f.disliked > 1 ? 's' : ''}`].filter(Boolean);
  return ` · ${f.played} essayé${f.played > 1 ? 's' : ''}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}
