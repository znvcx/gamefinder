// Page partagée : une recherche, une liste ou un jeu, lisible sans compte (lecture seule).
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, img, $, metaHtml, press, wordmark } from '../ui.js';
import { footer } from '../footer.js';
import { ambient } from '../components.js';

const KIND = { search: 'une recherche', list: 'une liste', game: 'un jeu' };

function card(it, { big = false } = {}) {
  const attrs = state.me ? `href="#/j/${it.id}"` : `href="https://rawg.io/games/${it.id}" target="_blank" rel="noopener"`;
  return `<article class="shared-card${big ? ' big' : ''}">
    <a class="shared-art" ${attrs}>${it.image ? `<img src="${img(it.image, big ? 'wide' : 'card')}" alt="Image de ${esc(it.title)}" loading="lazy">` : `<span class="poster-empty">${esc(it.title)}</span>`}</a>
    <div class="shared-text">
      ${it.hook ? `<p class="pick-hook">${esc(it.hook)}</p>` : ''}
      <h2 class="shared-title">${esc(it.title)}</h2>
      <p class="meta">${metaHtml(it)}${press(it.metacritic)}</p>
      ${it.pitch ? `<p class="pick-pitch">${esc(it.pitch)}</p>` : it.overview ? `<p class="shared-overview clip" lang="en">${esc(it.overview)}</p>` : ''}
      ${it.developers.length ? `<p class="pick-credits">Par ${esc(it.developers.map((d) => d.name).join(', '))}</p>` : ''}
    </div>
  </article>`;
}

export async function render(root, token) {
  root.innerHTML = `<div class="shared"><header class="shared-top"><a class="brand" href="#/">${wordmark(state.about?.name || 'GameFinder')}</a></header><main class="shared-main" aria-busy="true"></main></div>`;
  const main = $('.shared-main', root);
  if (!state.about) state.about = await api.get('/about').catch(() => null);
  main.insertAdjacentHTML('afterend', footer());
  let d;
  try {
    d = await api.get(`/shared/${encodeURIComponent(token)}`);
  } catch (err) {
    main.removeAttribute('aria-busy');
    main.innerHTML = `<div class="empty"><h1>Lien introuvable</h1><p>${esc(err.message)}</p><a class="btn btn-lamp" href="#/">Découvrir GameFinder</a></div>`;
    return;
  }
  main.removeAttribute('aria-busy');
  const intro = d.kind === 'search' ? 'cherchait' : d.kind === 'list' ? 'te partage sa liste' : 'te recommande';
  main.innerHTML = `
    <section class="shared-head">
      <p class="shared-who">${esc(d.owner)} ${intro}</p>
      <h1 class="shared-h">${d.kind === 'search' ? `<q>${esc(d.title)}</q>` : esc(d.title)}</h1>
      ${d.summary ? `<p class="res-summary">${esc(d.summary)}</p>` : ''}
      ${d.chips?.length ? `<ul class="chips">${d.chips.map((c) => `<li class="chip chip-static chip-${esc(c.kind)}">${esc(c.label)}</li>`).join('')}</ul>` : ''}
      ${d.intro ? `<p class="res-intro">${esc(d.intro)}</p>` : ''}
    </section>
    ${d.items.length ? `<div class="shared-list">${d.items.map((it) => card(it, { big: d.kind === 'game' })).join('')}</div>` : `<p class="empty-inline">Rien dans ${KIND[d.kind]} pour le moment.</p>`}
    <aside class="shared-cta">
      ${
        state.me
          ? `<a class="btn btn-lamp" href="#/">Revenir à GameFinder</a>`
          : `<p>Dis à quoi tu aimes jouer : GameFinder trouve les jeux qui te correspondent et leur meilleur prix.</p><a class="btn btn-lamp" href="#/">${state.about?.registration ? 'Créer un compte ou se connecter' : 'Se connecter'}</a>`
      }
    </aside>`;
  const first = d.items.find((i) => i.image);
  if (first) ambient(first.image);
  return () => ambient(null);
}
