import { api } from '../api.js';
import { state, go } from '../state.js';
import { esc, $, $$, img, icon, hours, toast, toastError } from '../ui.js';
import { cfg } from '../config.js';
import { PLATFORMS } from '../vocab.js';
import { poster, openShare, loadPrices } from '../components.js';
import { STATES } from '../game-extras.js';
import { prefsPicker, bindTastes } from '../tastes.js';

const TABS = [
  ['wishlist', 'À jouer', 'Ta liste est vide. Ajoute des jeux avec « À jouer » depuis une recherche ou une fiche.'],
  ['encours', 'Mes parties', 'Aucune partie suivie. Indique où tu en es depuis la fiche d’un jeu.'],
  ['loved', 'Coups de cœur', 'Les jeux notés 9 ou 10 apparaîtront ici. Ce sont eux qui comptent le plus dans tes suggestions.'],
  ['liked', 'Aimés', 'Les jeux notés de 6 à 8 apparaîtront ici.'],
  ['played', 'Joués', 'Aucun jeu marqué comme joué pour le moment.'],
  ['disliked', 'Pas aimés', "Les jeux notés 4 ou moins, et ceux que tu as écartés. Ils ne te seront plus proposés."],
  ['listes', 'Mes listes', ''],
  ['gouts', 'Mes goûts', ''],
];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SORTS = [
  ['order', 'Ordre du programme', (a, b) => (a.position || 100000) - (b.position || 100000)],
  ['recent', 'Ajout récent', (a, b) => String(b.markedAt || '').localeCompare(String(a.markedAt || ''))],
  ['mine', 'Ta note', (a, b) => (b.mark?.rating || 0) - (a.mark?.rating || 0)],
  ['title', 'Titre', (a, b) => a.title.localeCompare(b.title, 'fr')],
  ['press', 'Note de la presse', (a, b) => (b.metacritic || 0) - (a.metacritic || 0)],
  ['short', 'Les plus courts', (a, b) => (a.playtime || 9999) - (b.playtime || 9999)],
  ['year', 'Les plus récents', (a, b) => (b.year || 0) - (a.year || 0)],
];

export async function render(el, param = 'wishlist') {
  const listId = UUID_RE.test(param) ? param : null;
  const tab = listId ? 'listes' : TABS.some(([k]) => k === param) ? param : 'wishlist';
  el.innerHTML = `<div class="page">
    <h1 class="h-page">Ma liste</h1>
    <nav class="tabs tabs-page" aria-label="Listes">${TABS.map(([k, label]) => `<a href="#/liste/${k}" ${k === tab ? 'aria-current="page"' : ''}>${label}<span class="tab-count" data-count="${k}"></span></a>`).join('')}</nav>
    <div class="lib" aria-busy="true"></div>
  </div>`;
  const box = $('.lib', el);
  // Sur petit écran, l'onglet choisi peut être hors champ : on le ramène dans la vue.
  const cur = $('.tabs [aria-current]', el);
  if (cur) cur.parentElement.scrollLeft = cur.offsetLeft - 16;
  if (tab === 'gouts') return taste(box);
  if (listId) return customList(box, listId);
  if (tab === 'listes') return listsOverview(box);
  if (tab === 'encours') return following(box);

  const data = await api.get(`/library?list=${tab}`);
  for (const [k, n] of Object.entries(data.counts)) {
    const c = $(`[data-count="${k}"]`, el);
    if (c) c.textContent = n ? String(n) : '';
  }
  box.removeAttribute('aria-busy');
  const empty = TABS.find(([k]) => k === tab)[2];
  const grid = mountGrid(box, data.items, { empty, prices: tab === 'wishlist', sort: ['loved', 'liked', 'disliked'].includes(tab) ? 'mine' : null });
  // Un titre retiré de la liste en cours disparaît de la grille.
  const onMark = (e) => {
    const { ref, mark } = e.detail;
    const still = { wishlist: mark?.wishlist, played: mark?.played, loved: mark?.rating >= 9, liked: mark?.rating >= 6 && mark?.rating <= 8, disliked: (mark?.rating && mark.rating <= 4) || mark?.hidden }[tab];
    if (!still) grid.remove(ref);
  };
  window.addEventListener('gf:mark', onMark);
  return () => window.removeEventListener('gf:mark', onMark);
}

/** Grille de jeux avec filtre par machine, tri et, si demandé, le meilleur prix de chacun. */
function mountGrid(box, items, { empty, prices = false, removable = null, sort = null }) {
  const ordered = items.some((i) => i.position);
  const sorts = SORTS.filter(([k]) => k !== 'order' || ordered);
  const own = PLATFORMS.filter((p) => items.some((i) => (i.platforms || []).includes(p.id))).slice(0, 12);
  const opts = { platform: 0, sort: sort || (ordered ? 'order' : 'recent') };
  const showPrices = prices && cfg('features.enablePrices') !== false;
  box.innerHTML = `${
    items.length
      ? `<div class="lib-tools">
      <label class="lib-sort">Trier par <select name="sort">${sorts.map(([k, l]) => `<option value="${k}" ${k === opts.sort ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${own.length > 1 ? `<label class="lib-sort">Machine <select name="platform"><option value="0">Toutes</option>${own.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>` : ''}
    </div>`
      : ''
  }<div class="grid"></div>`;
  const paint = () => {
    const sorter = SORTS.find(([k]) => k === opts.sort)[2];
    const list = items.filter((i) => !opts.platform || i.platforms.includes(opts.platform)).sort(sorter);
    const tile = (i) => poster(i, { price: showPrices });
    $('.grid', box).innerHTML = list.length
      ? list.map((i) => (removable ? `<div class="lib-item">${tile(i)}${i.note ? `<p class="lib-note">${esc(i.note)}</p>` : ''}<button type="button" class="link small" data-remove="${esc(i.ref)}">Retirer</button></div>` : tile(i))).join('')
      : `<p class="empty-inline">${esc(items.length ? 'Aucun jeu de cette liste sur cette machine.' : empty)}</p>`;
    if (showPrices) loadPrices(box);
  };
  paint();
  $('select[name=sort]', box)?.addEventListener('change', (e) => ((opts.sort = e.target.value), paint()));
  $('select[name=platform]', box)?.addEventListener('change', (e) => ((opts.platform = Number(e.target.value)), paint()));
  if (removable) {
    const pending = new Map(); // ref → { timer, commit }
    const flushAll = () => {
      for (const [ref, entry] of [...pending]) {
        clearTimeout(entry.timer);
        pending.delete(ref);
        entry.commit();
      }
    };
    window.addEventListener('pagehide', flushAll);
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]');
      if (!b) return;
      const it = items.find((i) => i.ref === b.dataset.remove);
      if (!it || pending.has(it.ref)) return;
      const idx = items.indexOf(it);
      items = items.filter((i) => i !== it);
      paint();
      const commit = () => {
        Promise.resolve(removable(it)).catch((err) => {
          items.splice(Math.min(idx, items.length), 0, it);
          paint();
          toastError(err);
        });
      };
      const timer = setTimeout(() => {
        pending.delete(it.ref);
        commit();
      }, 5000);
      pending.set(it.ref, { timer, commit });
      toast(`« ${it.title} » retiré de la liste.`, {
        ms: 5000,
        action: 'Annuler',
        onAction: () => {
          const entry = pending.get(it.ref);
          if (!entry) return;
          clearTimeout(entry.timer);
          pending.delete(it.ref);
          if (!items.some((x) => x.ref === it.ref)) {
            items.splice(Math.min(idx, items.length), 0, it);
            paint();
          }
        },
      });
    });
    return {
      remove(ref) {
        items = items.filter((i) => i.ref !== ref);
        $(`.grid [data-ref="${CSS.escape(ref)}"]`, box)?.remove();
        if (!items.length) paint();
      },
      cleanup() {
        window.removeEventListener('pagehide', flushAll);
        flushAll();
      },
    };
  }
  return {
    remove(ref) {
      items = items.filter((i) => i.ref !== ref);
      $(`.grid [data-ref="${CSS.escape(ref)}"]`, box)?.remove();
      if (!items.length) paint();
    },
    cleanup() {},
  };
}

/** Parties suivies, groupées par état. */
async function following(box) {
  const { items } = await api.get('/progress');
  box.removeAttribute('aria-busy');
  box.innerHTML = items.length
    ? STATES.map(([state, label]) => {
        const part = items.filter((i) => i.progress.state === state);
        return part.length
          ? `<section class="lib-state"><h2 class="h-small">${label} <small>${part.length}</small></h2><div class="grid">${part.map((i) => `<div class="lib-item">${poster(i)}<p class="lib-note">${i.progress.hours ? `${hours(i.progress.hours)}${i.playtime ? ` sur environ ${hours(i.playtime)}` : ''}` : 'Temps de jeu non noté'}</p></div>`).join('')}</div></section>`
          : '';
      }).join('')
    : `<p class="empty-inline">${esc(TABS.find(([k]) => k === 'encours')[2])}</p>`;
}

async function listsOverview(box) {
  const { lists } = await api.get('/lists');
  box.removeAttribute('aria-busy');
  box.innerHTML = `<form class="lib-new" autocomplete="off"><label class="sr" for="new-list">Nom de la nouvelle liste</label>
      <input id="new-list" name="name" maxlength="60" placeholder="À deux, Pour cet hiver, À refaire…" required>
      <button class="btn btn-lamp btn-sm" type="submit">${icon('plus')}<span>Nouvelle liste</span></button></form>
    ${
      lists.length
        ? `<ul class="lists">${lists
            .map(
              (l) => `<li><a href="#/liste/l/${esc(l.id)}"><span class="lists-art">${l.images.slice(0, 3).map((p) => `<img src="${img(p, 'thumb')}" alt="" loading="lazy">`).join('') || `<span class="lists-ph">${icon('list')}</span>`}</span>
          <span class="lists-text"><b>${esc(l.name)}</b><small>${l.count} jeu${l.count > 1 ? 'x' : ''}${l.shared ? ' · partagée' : ''}</small></span></a></li>`
            )
            .join('')}</ul>`
        : '<p class="empty-inline">Range tes jeux comme tu veux : une liste pour les soirées à deux, une autre pour ceux à refaire un jour. Ajoute un jeu depuis sa fiche, bouton « Listes ».</p>'
    }`;
  $('.lib-new', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const { list } = await api.post('/lists', { name: e.target.name.value });
      go(`#/liste/l/${list.id}`);
    } catch (err) {
      btn.disabled = false;
      toastError(err);
    }
  });
}

async function customList(box, id) {
  let l;
  try {
    l = await api.get(`/lists/${id}`);
  } catch (err) {
    box.innerHTML = `<div class="empty"><h2>Liste introuvable</h2><p>${esc(err.message)}</p><a class="btn" href="#/liste/listes">Mes listes</a></div>`;
    return;
  }
  box.removeAttribute('aria-busy');
  box.innerHTML = `<header class="lib-head">
      <a class="link" href="#/liste/listes">${icon('back')} Mes listes</a>
      <h2 class="lib-title">${esc(l.name)}</h2>
      <div class="lib-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-share>${icon('share')}<span>${l.share ? 'Partagée' : 'Partager'}</span></button>
        <button type="button" class="btn btn-ghost btn-sm" data-rename>${icon('edit')}<span>Renommer</span></button>
        <button type="button" class="link danger" data-delete>Supprimer la liste</button>
      </div>
    </header><div data-grid></div>`;
  const grid = mountGrid($('[data-grid]', box), l.items, {
    empty: 'Cette liste est vide. Ajoute des jeux depuis leur fiche, bouton « Listes ».',
    prices: true,
    removable: (it) => api.del(`/lists/${l.id}/items/${it.id}`),
  });
  $('[data-share]', box).addEventListener('click', () =>
    openShare('list', l.id, { onChange: (token) => ($('[data-share] span', box).textContent = token ? 'Partagée' : 'Partager') })
  );
  $('[data-rename]', box).addEventListener('click', async () => {
    const name = prompt('Nouveau nom de la liste', l.name);
    if (!name || name.trim() === l.name) return;
    try {
      await api.patch(`/lists/${l.id}`, { name });
      l.name = name.trim();
      $('.lib-title', box).textContent = l.name;
    } catch (err) {
      toastError(err);
    }
  });
  $('[data-delete]', box).addEventListener('click', async (e) => {
    if (!confirm(`Supprimer la liste « ${l.name} » ? Les jeux restent dans tes avis.`)) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.del(`/lists/${l.id}`);
      toast('Liste supprimée.');
      go('#/liste/listes');
    } catch (err) {
      btn.disabled = false;
      toastError(err);
    }
  });
  return () => grid.cleanup();
}

function bars(list, label = (x) => x.label) {
  if (!list.length) return '<p class="muted small">Pas encore assez d’avis.</p>';
  const max = Math.max(...list.map((x) => Math.abs(x.value)), 0.01);
  return `<ul class="bars">${list
    .map((x) => {
      const w = Math.round((Math.abs(x.value) / max) * 100);
      return `<li class="${x.value < 0 ? 'neg' : 'pos'}"><span class="bar-label">${esc(label(x))}</span><span class="bar"><span style="width:${w}%"></span></span></li>`;
    })
    .join('')}</ul>`;
}

async function taste(box) {
  const t = await api.get('/taste');
  box.removeAttribute('aria-busy');
  box.innerHTML = `<div class="taste">
    <section class="taste-note">
      <h2 class="h-small">Tes goûts en quelques mots</h2>
      <p class="muted small">L'IA lit ce texte à chaque recherche. Dis ce que tu aimes, ce qui t'ennuie, ce que tu ne veux jamais croiser.</p>
      <form><label class="sr" for="taste-note-input">Tes goûts en quelques mots</label>
      <textarea id="taste-note-input" name="note" rows="4" maxlength="800" placeholder="J'aime les mondes à explorer à mon rythme, les histoires bien écrites et la musique qui reste en tête. Les jeux punitifs et les quêtes à rallonge m'ennuient.">${esc(t.note || '')}</textarea>
      <button class="btn btn-lamp" type="submit">Enregistrer</button></form>
    </section>
    <section><h2 class="h-small">Genres</h2>${bars(t.genres)}</section>
    <section><h2 class="h-small">Thèmes</h2>${bars(t.themes)}</section>
    <section><h2 class="h-small">Époques</h2>${bars(t.decades, (x) => `Années ${x.key}`)}
      ${t.studios.length ? `<h2 class="h-small taste-studios">Studios qui te réussissent</h2><p>${t.studios.map((s) => `<a class="chip" href="#/studio/${s.id}">${esc(s.name)}</a>`).join('')}</p>` : ''}</section>
    <section class="taste-prefs"><h2 class="h-section">Tes univers</h2>
      <p class="muted small">Un toucher : ça te plaît. Un deuxième : à éviter. C'est enregistré tout de suite.</p>
      <div data-prefs>${prefsPicker(t.prefs)}</div></section>
    <p class="muted small">Calculé à partir de ${t.rated} avis et ${t.played} jeu${t.played > 1 ? 'x' : ''} joué${t.played > 1 ? 's' : ''}. Tes coups de cœur comptent double, ceux que tu n'as pas aimés comptent contre. <a class="link" href="#/calibrer">Donner plus d'avis</a></p>
  </div>`;
  let timer;
  bindTastes($('[data-prefs]', box), ({ prefs }) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        state.me = await api.patch('/me', { prefs });
      } catch (err) {
        toastError(err);
      }
    }, 500);
  });
  $('form', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      state.me = await api.patch('/me', { tasteNote: e.target.note.value });
      toast('Tes goûts sont enregistrés. Ils comptent dès ta prochaine recherche.');
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
}
