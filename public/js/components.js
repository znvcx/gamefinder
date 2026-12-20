// Briques réutilisées par les vues : vignettes, prix, rangées, boutons d'avis, bande-annonce, lumière d'ambiance.
import { api } from './api.js';
import { state, setMark, markFor } from './state.js';
import { cfg } from './config.js';
import { esc, img, icon, toast, toastError, $, $$, yearOf, machines, usd, shortDate, appUrl, copyText } from './ui.js';

export const gameHref = (t) => `#/j/${t.id}`;

/** Prix en une ligne : remise, montant, boutique. */
export const priceTag = (p) => (p ? `${p.savings >= 5 ? `<b class="price-cut">-${p.savings} %</b>` : ''}<span>${usd(p.price)}</span>` : '');

/** Remplit les emplacements [data-price] encore vides, en une seule demande. */
export async function loadPrices(root) {
  if (cfg('features.enablePrices') === false) return {};
  const slots = $$('[data-price]:empty', root);
  const refs = [...new Set(slots.map((s) => s.dataset.price))].slice(0, 40);
  if (!refs.length) return {};
  const { prices } = await api.get(`/prices?refs=${refs.join(',')}`).catch(() => ({ prices: {} }));
  for (const s of slots) {
    const p = prices[s.dataset.price];
    if (p) s.innerHTML = priceTag(p);
  }
  return prices;
}

/** Vignette cliquable (rangées, grilles). */
export function poster(t, { size = 'card', caption = true, price = false } = {}) {
  const m = markFor(t);
  const badges = [
    m?.rating === 2 ? `<span class="badge badge-love" title="Coup de cœur">${icon('hearted')}</span>` : '',
    m?.rating === 1 ? `<span class="badge" title="Aimé">${icon('up')}</span>` : '',
    m?.played && !m?.rating ? `<span class="badge" title="Déjà joué">${icon('pad')}</span>` : '',
    m?.wishlist ? `<span class="badge badge-lamp" title="À jouer">${icon('bookmarked')}</span>` : '',
  ].join('');
  const src = img(t.image, size);
  return `<a class="poster" href="${gameHref(t)}" data-ref="${esc(t.ref || '')}" data-poster>
    <span class="poster-frame">${src ? `<img src="${src}" alt="" loading="lazy" decoding="async">` : `<span class="poster-empty">${esc(t.title)}</span>`}
      <span class="poster-badges" data-badges="${esc(t.ref || '')}">${badges}</span>${t.price || price ? `<span class="poster-price" data-price="${esc(t.ref || '')}">${priceTag(t.price)}</span>` : ''}</span>
    ${caption ? `<span class="poster-cap"><span class="poster-title">${esc(t.title)}</span><span class="poster-year">${t.soon ? `<b class="poster-soon">${esc(shortDate(t.soon))}</b>` : esc([yearOf(t), machines(t, 3)].filter(Boolean).join(' · '))}</span></span>` : ''}
  </a>`;
}

/** Rangée défilante de vignettes avec titre. */
export function row({ id, title, hint, items }) {
  if (!items?.length) return '';
  return `<section class="row" data-row="${esc(id)}">
    <header class="row-head"><h2>${esc(title)}</h2>${hint ? `<p>${esc(hint)}</p>` : ''}
      <span class="row-nav"><button type="button" class="icon-btn" data-scroll="-1" aria-label="Défiler vers la gauche">${icon('left')}</button><button type="button" class="icon-btn" data-scroll="1" aria-label="Défiler vers la droite">${icon('right')}</button></span>
    </header>
    <div class="row-track">${items.map((t) => poster(t)).join('')}</div>
  </section>`;
}

export function bindRows(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scroll]');
    if (!b) return;
    const track = b.closest('.row').querySelector('.row-track');
    track.scrollBy({ left: Number(b.dataset.scroll) * track.clientWidth * 0.85, behavior: 'smooth' });
  });
}

// ---------------------------------------------------------------- avis (joué, aimé, à jouer…)

const ACTIONS = {
  wishlist: { label: (m) => (m?.wishlist ? 'Dans ta liste' : 'À jouer'), icon: (m) => (m?.wishlist ? 'bookmarked' : 'bookmark'), on: (m) => !!m?.wishlist, body: (m) => ({ wishlist: !m?.wishlist }) },
  played: { label: (m) => (m?.played ? 'Joué' : 'Déjà joué'), icon: (m) => (m?.played ? 'played' : 'pad'), on: (m) => !!m?.played, body: (m) => ({ played: !m?.played }) },
  love: { label: () => 'Coup de cœur', icon: (m) => (m?.rating === 2 ? 'hearted' : 'heart'), on: (m) => m?.rating === 2, body: (m) => ({ rating: m?.rating === 2 ? null : 2 }) },
  like: { label: () => 'Aimé', icon: () => 'up', on: (m) => m?.rating === 1, body: (m) => ({ rating: m?.rating === 1 ? null : 1 }) },
  dislike: { label: () => 'Pas aimé', icon: () => 'down', on: (m) => m?.rating === -1, body: (m) => ({ rating: m?.rating === -1 ? null : -1 }) },
  hide: { label: (m) => (m?.hidden ? 'Écarté' : 'Pas pour moi'), icon: () => 'x', on: (m) => !!m?.hidden, body: (m) => ({ hidden: !m?.hidden }) },
};

const CONFIRM = {
  wishlist: (m) => (m.wishlist ? 'Ajouté à ta liste « À jouer ».' : 'Retiré de ta liste.'),
  played: (m) => (m.played ? 'Noté comme joué. Dis si tu as aimé : tes prochaines suggestions en tiendront compte.' : 'Retiré des jeux joués.'),
  love: (m) => (m.rating === 2 ? 'Coup de cœur enregistré.' : 'Avis retiré.'),
  like: (m) => (m.rating === 1 ? 'Noté : tu as aimé.' : 'Avis retiré.'),
  dislike: (m) => (m.rating === -1 ? 'Noté : pas pour toi. On évitera ce genre de jeu.' : 'Avis retiré.'),
  hide: (m) => (m.hidden ? 'Écarté de tes suggestions.' : 'De nouveau proposé.'),
};

/** Groupe de boutons d'avis. set : liste d'actions ; variant : 'full' (libellés) ou 'compact' (icônes). */
export function marks(t, { set = ['wishlist', 'played', 'love', 'like', 'dislike'], variant = 'full' } = {}) {
  return `<div class="marks marks-${variant}" data-marks="${esc(t.ref)}" data-id="${t.id}" data-set="${set.join(',')}" data-variant="${variant}" role="group" aria-label="Ton avis">${marksInner(t.ref, markFor(t), set, variant)}</div>`;
}

function marksInner(ref, m, set, variant) {
  return set
    .map((a) => {
      const def = ACTIONS[a];
      const on = def.on(m);
      return `<button type="button" class="mark mark-${a}${on ? ' on' : ''}" data-mark="${a}" aria-pressed="${on}" ${variant === 'compact' ? `aria-label="${esc(def.label(m))}" title="${esc(def.label(m))}"` : ''}>${icon(def.icon(m))}${variant === 'compact' ? '' : `<span>${esc(def.label(m))}</span>`}</button>`;
    })
    .join('');
}

/** Un seul écouteur pour tous les boutons d'avis de l'application. */
export function bindMarks() {
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mark]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const group = b.closest('[data-marks]');
    const ref = group.dataset.marks;
    const action = b.dataset.mark;
    const before = state.marks.get(ref) ?? currentMark(group);
    b.classList.add('busy');
    try {
      const { mark } = await api.put(`/marks/${group.dataset.id}`, ACTIONS[action].body(before));
      setMark(ref, mark);
      if (action === 'love' && mark?.rating === 2) burst(b);
      toast(CONFIRM[action](mark || {}), {
        action: 'Annuler',
        onAction: async () => {
          const restore = { played: !!before?.played, rating: before?.rating ?? null, wishlist: !!before?.wishlist, hidden: !!before?.hidden };
          const r = await api.put(`/marks/${group.dataset.id}`, restore).catch(toastError);
          if (r) setMark(ref, r.mark);
        },
      });
    } catch (err) {
      toastError(err);
    } finally {
      b.classList.remove('busy');
    }
  });
  window.addEventListener('gf:mark', (e) => {
    const { ref, mark } = e.detail;
    for (const g of $$(`[data-marks="${CSS.escape(ref)}"]`)) g.innerHTML = marksInner(ref, mark, g.dataset.set.split(','), g.dataset.variant);
    for (const p of $$(`[data-badges="${CSS.escape(ref)}"]`)) {
      const tmp = document.createElement('div');
      tmp.innerHTML = poster({ ref, id: 0, title: '', mark });
      p.innerHTML = $('[data-badges]', tmp).innerHTML;
    }
  });
}

function currentMark(group) {
  const on = (a) => !!group.querySelector(`[data-mark="${a}"].on`);
  return { wishlist: on('wishlist'), played: on('played'), rating: on('love') ? 2 : on('like') ? 1 : on('dislike') ? -1 : null, hidden: on('hide') };
}

/** Petite gerbe de cœurs : le seul effet appuyé de l'application, réservé au coup de cœur. */
function burst(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = el.getBoundingClientRect();
  for (let i = 0; i < 7; i++) {
    const s = document.createElement('span');
    s.className = 'burst';
    s.innerHTML = icon('hearted');
    s.style.left = `${r.left + r.width / 2}px`;
    s.style.top = `${r.top + r.height / 2}px`;
    s.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`);
    s.style.setProperty('--dy', `${-40 - Math.random() * 70}px`);
    s.style.setProperty('--r', `${(Math.random() - 0.5) * 60}deg`);
    document.body.append(s);
    setTimeout(() => s.remove(), 900);
  }
}

// ---------------------------------------------------------------- vidéo et captures

/** Fenêtre plein cadre pour une vidéo ou une capture. */
function viewer(label, inner, extra = '') {
  const dlg = document.createElement('dialog');
  dlg.className = 'trailer';
  dlg.setAttribute('aria-label', label);
  dlg.innerHTML = `<div class="trailer-box">${inner}</div>${extra}
    <button type="button" class="icon-btn trailer-close" aria-label="Fermer">${icon('x')}</button>`;
  document.body.append(dlg);
  dlg.querySelector('.trailer-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => e.target === dlg && dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  return dlg;
}

export function openTrailer(url, title = '') {
  const src = String(url || '').replace(/^http:/, 'https:');
  if (!/^https:\/\/[\w.-]+\//.test(src)) return;
  const dlg = viewer(`Vidéo de ${title}`, `<video src="${esc(src)}" controls autoplay playsinline></video>`);
  $('video', dlg).addEventListener('error', () => {
    dlg.close();
    toast("Cette vidéo n'est plus disponible.", { kind: 'error' });
  });
}

/** Captures en grand ; flèches du clavier ou boutons pour passer de l'une à l'autre. */
export function openShots(shots, start = 0, title = '') {
  let i = start;
  const dlg = viewer(`Captures de ${title}`, '<img alt="">', `<div class="shots-nav"><button type="button" class="icon-btn" data-step="-1" aria-label="Capture précédente">${icon('left')}</button><span aria-live="polite"></span><button type="button" class="icon-btn" data-step="1" aria-label="Capture suivante">${icon('right')}</button></div>`);
  const step = (n) => {
    i = (i + n + shots.length) % shots.length;
    const im = $('.trailer-box img', dlg);
    im.src = img(shots[i], 'wide');
    im.alt = `Capture ${i + 1} de ${title}`;
    $('.shots-nav span', dlg).textContent = `${i + 1} sur ${shots.length}`;
  };
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (b) step(Number(b.dataset.step));
  });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'ArrowLeft') step(-1);
  });
  step(0);
}

// ---------------------------------------------------------------- lumière d'ambiance

/**
 * Le fond de l'application prend la lumière de l'image affichée, floutée,
 * comme une pièce éclairée par l'écran. Deux couches se relaient pour un fondu enchaîné.
 */
let ambientCurrent = '';
export function ambient(path, size = 'card') {
  const url = img(path, size);
  if (url === ambientCurrent) return;
  ambientCurrent = url;
  const layers = $$('.ambient-layer');
  if (layers.length < 2) return;
  const [a, b] = layers;
  const next = a.classList.contains('on') ? b : a;
  const prev = next === a ? b : a;
  if (!url) {
    prev.classList.remove('on');
    return;
  }
  const pre = new Image();
  pre.onload = () => {
    if (ambientCurrent !== url) return;
    next.style.backgroundImage = `url("${url}")`;
    next.classList.add('on');
    prev.classList.remove('on');
  };
  pre.src = url;
}

/** Correspondance, en barre de remplissage. */
export function meter(score, label = '') {
  const v = Math.max(0, Math.min(100, Number(score) || 0));
  return `<span class="meter" title="${esc(label)}"><span class="meter-bar"><span style="width:${v}%"></span></span><span class="meter-val">${v}<small> %</small></span></span>`;
}

// ---------------------------------------------------------------- fenêtres (partage, listes)

let modalCount = 0;

/** Petite fenêtre modale ; se ferme par Échap, le bouton ou un clic à côté, et disparaît du DOM. */
export function modal(title, body, { cls = '' } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = `pop ${cls}`;
  const titleId = `pop-title-${++modalCount}`;
  dlg.setAttribute('aria-labelledby', titleId);
  dlg.innerHTML = `<div class="pop-box"><header class="pop-head"><h2 id="${titleId}">${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Fermer">${icon('x')}</button></header><div class="pop-body">${body}</div></div>`;
  document.body.append(dlg);
  const close = () => dlg.close();
  dlg.querySelector('[data-close]').addEventListener('click', close);
  dlg.addEventListener('click', (e) => e.target === dlg && close());
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  return dlg;
}

const SHARE_WHAT = { search: 'cette recherche', list: 'cette liste', game: 'ce jeu' };

/** Crée (ou retrouve) le lien de partage et le propose : copier, partager, ou arrêter de partager. */
export async function openShare(kind, target, { onChange } = {}) {
  let token;
  try {
    token = (await api.post('/shares', { kind, target })).token;
  } catch (err) {
    return toastError(err);
  }
  onChange?.(token);
  const url = appUrl(`#/partage/${token}`);
  const dlg = modal(`Partager ${SHARE_WHAT[kind]}`, `
    <p class="muted small">Toute personne qui a ce lien voit ${SHARE_WHAT[kind]}, même sans compte. Elle voit ton prénom, pas ton adresse.</p>
    <div class="share-row"><input class="share-url" readonly value="${esc(url)}" aria-label="Lien de partage"><button type="button" class="btn btn-lamp btn-sm" data-copy>Copier</button></div>
    <div class="form-actions">${navigator.share ? `<button type="button" class="btn btn-ghost btn-sm" data-native>${icon('share')}<span>Envoyer…</span></button>` : ''}
    <button type="button" class="link danger" data-revoke>Ne plus partager</button></div>`);
  const input = $('.share-url', dlg);
  input.addEventListener('focus', () => input.select());
  $('[data-copy]', dlg).addEventListener('click', async () => {
    if (await copyText(url)) toast('Lien copié.');
    else {
      input.focus();
      toast('Sélectionne le lien et copie-le.');
    }
  });
  $('[data-native]', dlg)?.addEventListener('click', () => navigator.share({ url }).catch(() => {}));
  $('[data-revoke]', dlg).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.del(`/shares/${token}`);
      onChange?.(null);
      dlg.close();
      toast('Le lien ne marche plus.');
    } catch (err) {
      btn.disabled = false;
      toastError(err);
    }
  });
}

/** Ajouter un jeu à ses listes personnelles, ou en créer une. lists : [{ id, name, has }]. */
export function openListPicker(t, lists, { onChange } = {}) {
  const paint = () =>
    lists.length
      ? `<ul class="pick-lists">${lists.map((l) => `<li><label class="check"><input type="checkbox" data-list="${esc(l.id)}" ${l.has ? 'checked' : ''}><span>${esc(l.name)}</span></label></li>`).join('')}</ul>`
      : '<p class="muted small">Tu n’as pas encore de liste. Crée la première :</p>';
  const dlg = modal('Ajouter à une liste', `<div data-lists>${paint()}</div>
    <form class="share-row" data-new><input name="name" maxlength="60" placeholder="Nouvelle liste (À deux, Pour cet hiver…)" aria-label="Nom de la nouvelle liste" required><button class="btn btn-ghost btn-sm" type="submit">${icon('plus')}<span>Créer</span></button></form>`);
  dlg.addEventListener('change', async (e) => {
    const box = e.target.closest('[data-list]');
    if (!box) return;
    const l = lists.find((x) => x.id === box.dataset.list);
    try {
      if (box.checked) await api.put(`/lists/${l.id}/items/${t.id}`);
      else await api.del(`/lists/${l.id}/items/${t.id}`);
      l.has = box.checked;
      onChange?.(lists);
    } catch (err) {
      box.checked = !box.checked;
      toastError(err);
    }
  });
  $('[data-new]', dlg).addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const { list } = await api.post('/lists', { name: e.target.name.value, item: { id: t.id } });
      lists.unshift({ id: list.id, name: list.name, has: true });
      e.target.reset();
      $('[data-lists]', dlg).innerHTML = paint();
      onChange?.(lists);
      toast(`Ajouté à « ${list.name} ».`);
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
}
