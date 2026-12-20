// Bonnes affaires sur PC : des jeux bien notés en promotion, ceux qui collent aux goûts d'abord.
import { api } from '../api.js';
import { esc, $, $$, usd } from '../ui.js';
import { poster } from '../components.js';

const CEILINGS = [[0, 'Tous les prix'], [5, 'Moins de 5 $'], [10, 'Moins de 10 $'], [20, 'Moins de 20 $']];
const SORTS = { taste: ['Pour toi', null], price: ['Prix', (a, b) => a.price.price - b.price.price], cut: ['Remise', (a, b) => b.price.savings - a.price.savings], press: ['Note de la presse', (a, b) => (b.metacritic || 0) - (a.metacritic || 0)] };

export async function render(el) {
  el.innerHTML = `<div class="page">
    <header class="page-head"><h1 class="h-page">Bonnes affaires</h1>
    <p class="lede">Des jeux PC bien notés, en promotion en ce moment. Ceux qui collent à tes goûts passent devant.</p></header>
    <div data-list aria-busy="true"><div class="grid skeleton">${'<span class="poster"><span class="poster-frame"></span></span>'.repeat(12)}</div></div>
  </div>`;
  const box = $('[data-list]', el);
  const { items } = await api.get('/deals');
  box.removeAttribute('aria-busy');
  if (!items.length) {
    box.innerHTML = '<div class="empty"><h2>Pas de promo à montrer</h2><p>CheapShark ne répond pas, ou aucune remise ne concerne tes goûts. Reviens un peu plus tard.</p></div>';
    return;
  }
  const opts = { max: 0, sort: 'taste' };
  box.innerHTML = `<div class="lib-tools">
      <div class="seg seg-sm" role="radiogroup" aria-label="Budget">${CEILINGS.map(([v, l]) => `<label><input type="radio" name="max" value="${v}" ${v ? '' : 'checked'}><span>${l}</span></label>`).join('')}</div>
      <label class="lib-sort">Trier par <select name="sort">${Object.entries(SORTS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    </div><div class="grid"></div>
    <p class="small muted deals-note">Prix en dollars, d'après <a class="link" href="https://www.cheapshark.com" target="_blank" rel="noopener">CheapShark</a>. Le prix en euros peut différer.</p>`;
  const paint = () => {
    const list = items.filter((i) => !opts.max || i.price.price < opts.max);
    const by = SORTS[opts.sort][1];
    if (by) list.sort(by);
    $('.grid', box).innerHTML = list.map((i) => `<div class="lib-item">${poster(i)}<p class="lib-note">${esc(i.price.store)}, au lieu de ${usd(i.price.retail)}</p></div>`).join('') || '<p class="empty-inline">Rien à ce prix pour le moment.</p>';
  };
  $$('input[name=max]', box).forEach((r) => r.addEventListener('change', () => ((opts.max = Number(r.value)), paint())));
  $('select', box).addEventListener('change', (e) => ((opts.sort = e.target.value), paint()));
  paint();
}
