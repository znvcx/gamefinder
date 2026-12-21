// Page « Sorties » : calendrier des jeux à venir, filtré selon les machines et limites d'âge, classé selon les goûts.
import { api } from '../api.js';
import { esc, icon, $, toastError, shortDate } from '../ui.js';
import { poster } from '../components.js';
import { GENRES, PLATFORMS } from '../vocab.js';

function monthLabel(dateStr) {
  const t = Date.parse(`${dateStr.slice(0, 7)}-01T12:00:00Z`);
  if (!Number.isFinite(t)) return dateStr.slice(0, 7);
  const label = new Date(t).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export async function render(el) {
  let page = 1;
  let showAll = false;
  let genre = '';
  let platform = '';
  let dated = [];
  let tba = [];
  let anticipated = [];
  let hasMore = false;

  const genreOpts = Object.entries(GENRES)
    .map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)}</option>`)
    .join('');
  const platOpts = PLATFORMS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');

  el.innerHTML = `
    <section class="page">
      <header class="page-head">
        <div>
          <h1>Sorties à venir</h1>
          <p class="muted">Les jeux attendus, classés selon tes goûts. Ajoute un jeu à ta liste d’envies pour être prévenu à sa sortie.</p>
        </div>
        <div class="row-actions" style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
          <select id="up-genre" class="input" aria-label="Filtrer par genre"><option value="">Tous les genres</option>${genreOpts}</select>
          <select id="up-plat" class="input" aria-label="Filtrer par machine"><option value="">Mes machines</option>${platOpts}</select>
          <label class="chip" style="cursor:pointer;display:inline-flex;align-items:center;gap:.35rem">
            <input type="checkbox" id="up-all"> Tout voir
          </label>
        </div>
      </header>
      <div id="up-body"><p class="muted">Chargement des prochaines sorties…</p></div>
      <div id="up-more" style="margin-top:1.5rem;text-align:center" hidden>
        <button type="button" class="btn btn-ghost" data-more>Charger plus</button>
      </div>
    </section>`;

  const body = $('#up-body', el);
  const moreBox = $('#up-more', el);

  function paint() {
    if (!dated.length && !tba.length) {
      body.innerHTML = '<p class="muted">Aucune sortie trouvée avec ces filtres.</p>';
      moreBox.hidden = true;
      return;
    }
    const groups = new Map();
    for (const g of dated) {
      const key = (g.date || '').slice(0, 7);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(g);
    }
    const card = (g) => poster({ ...g, soon: g.tba ? '' : g.date });
    const parts = [];
    if (anticipated.length && page === 1) {
      parts.push(`<section class="row"><header class="row-head"><h2>Très attendus</h2></header><div class="row-track">${anticipated.map(card).join('')}</div></section>`);
    }
    for (const [m, items] of [...groups.entries()].sort()) {
      parts.push(`<section class="upcoming-month" style="margin-top:2rem"><h2 class="h-small" style="margin-bottom:.75rem">${esc(monthLabel(m))}</h2><div class="grid">${items.map(card).join('')}</div></section>`);
    }
    if (tba.length) {
      parts.push(`<section class="upcoming-month" style="margin-top:2rem"><h2 class="h-small" style="margin-bottom:.75rem">Date à confirmer</h2><div class="grid">${tba.map((g) => poster({ ...g, tba: true })).join('')}</div></section>`);
    }
    body.innerHTML = parts.join('');
    moreBox.hidden = !hasMore;
  }

  async function load(append = false) {
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (showAll) params.set('all', '1');
      if (genre) params.set('genre', genre);
      if (platform) params.set('platform', platform);
      const data = await api.get(`/upcoming?${params}`);
      if (append) {
        const seen = new Set([...dated, ...tba].map((x) => x.id));
        dated = [...dated, ...(data.items || []).filter((x) => !seen.has(x.id))];
        tba = [...tba, ...(data.tba || []).filter((x) => !seen.has(x.id))];
      } else {
        dated = data.items || [];
        tba = data.tba || [];
        anticipated = data.anticipated || [];
      }
      hasMore = !!data.more;
      paint();
    } catch (err) {
      toastError(err);
      if (!append) body.innerHTML = `<p class="muted">${icon('info')} Impossible de charger les sorties.</p>`;
    }
  }

  $('#up-genre', el).addEventListener('change', (e) => {
    genre = e.target.value;
    page = 1;
    load(false);
  });
  $('#up-plat', el).addEventListener('change', (e) => {
    platform = e.target.value;
    page = 1;
    load(false);
  });
  $('#up-all', el).addEventListener('change', (e) => {
    showAll = e.target.checked;
    page = 1;
    load(false);
  });
  $('[data-more]', el).addEventListener('click', () => {
    page++;
    load(true);
  });

  await load(false);
}
