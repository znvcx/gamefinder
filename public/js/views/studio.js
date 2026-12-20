import { api } from '../api.js';
import { esc, img, nf, $ } from '../ui.js';
import { poster, ambient } from '../components.js';
import { startSearch } from './home.js';

export async function render(el, id) {
  el.innerHTML = '<div class="page"><div class="res-loading" aria-busy="true"></div></div>';
  const s = await api.get(`/studio/${id}`);
  const art = s.image || s.works[0]?.image;
  el.innerHTML = `<div class="page studio">
    <header class="studio-head" ${art ? `style="--art:url('${img(art, 'wide')}')"` : ''}>
      <p class="muted">Studio</p>
      <h1 class="h-page">${esc(s.name)}</h1>
      <p class="meta"><span>${nf(s.count)} jeu${s.count > 1 ? 'x' : ''}</span></p>
      <button type="button" class="btn btn-glass" data-search>Par lequel commencer ?</button>
    </header>
    <div class="grid">${s.works.map((w) => poster(w)).join('') || '<p class="muted">Aucun jeu connu.</p>'}</div>
  </div>`;
  if (art) ambient(art);
  $('[data-search]', el).addEventListener('click', () => startSearch({ mode: 'new', prompt: `Les meilleurs jeux du studio ${s.name}, ceux qui valent vraiment le détour` }));
}
