// Premiers pas, en deux temps : les univers et les machines, puis les jeux aimés dans une grille connue.
// Sur un jeu : un toucher le note 7/10 et ouvre le curseur pour ajuster ; « Retirer » l'enlève.
import { api } from '../api.js';
import { state, go } from '../state.js';
import { esc, img, icon, $, yearOf, debounce, toast, toastError } from '../ui.js';
import { cfg } from '../config.js';
import { genreLabel } from '../vocab.js';
import { prefsPicker, platformPicker, bindTastes, readTastes } from '../tastes.js';
import { openRate } from '../rate.js';

const GOAL = 5;
const START = 7; // note donnée d'un toucher, avant d'ajuster

export async function render(el) {
  const u = state.me.user;
  const storageKey = `gf:welcome:${u.id}`;
  const loadDraft = () => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    } catch {
      return null;
    }
  };
  const draft = loadDraft();
  const picks = new Map(Array.isArray(draft?.picks) ? draft.picks : []); // ref → note sur 10
  const pickMeta = new Map(Array.isArray(draft?.pickMeta) ? draft.pickMeta : []); // ref → métadonnées du jeu
  const known = new Set();
  const first = (u.name || '').trim().split(/\s+/)[0];
  let step = draft?.step === 2 ? 2 : 1;
  let page = 0;
  let busy = false;
  let tastes = draft?.tastes?.prefs && Array.isArray(draft?.tastes?.platforms) ? draft.tastes : { prefs: u.prefs, platforms: u.platforms };
  let loadedFor = null;
  const required = Boolean(cfg('behavior.requireOnboarding'));

  const saveDraft = () => {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ step, tastes, picks: [...picks], pickMeta: [...pickMeta] })
      );
    } catch {}
  };
  const clearDraft = () => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {}
  };

  el.innerHTML = `<div class="page welcome">
    <section data-step="1">
      <header class="welcome-head">
        <h1 class="h-page">${first ? `${esc(first)}, à quoi aimes-tu jouer ?` : 'À quoi aimes-tu jouer ?'}</h1>
        <p class="lede">Touche ce qui te plaît. Touche une deuxième fois ce que tu préfères éviter.</p>
      </header>
      <div class="welcome-tastes">
        <div class="pref-group"><h2 class="h-small">Sur quoi joues-tu ?</h2>${platformPicker(tastes.platforms)}<p class="muted small">On ne te proposera que des jeux qui tournent chez toi. Rien de coché : toutes les machines.</p></div>
        ${prefsPicker(tastes.prefs)}
      </div>
    </section>
    <section data-step="2" hidden>
      <header class="welcome-head">
        <h1 class="h-page">Et dans ceux-là ?</h1>
        <p class="lede">Touche les jeux auxquels tu as joué, puis glisse pour dire à quel point tu les as aimés, de 1 à 10. Cinq suffisent pour que tes premières suggestions visent juste.</p>
        <label class="welcome-search">${icon('search')}<input type="search" placeholder="Un autre jeu en tête ? Cherche-le" autocomplete="off" aria-label="Chercher un jeu"><div class="welcome-found" role="listbox" hidden></div></label>
      </header>
      <ul class="wl-grid" aria-label="Jeux à choisir"></ul>
      <div class="welcome-more"><button type="button" class="btn btn-ghost" data-more>${icon('refresh')}<span>Voir d'autres jeux</span></button></div>
    </section>
    <div class="welcome-bar" role="region" aria-label="Ta sélection">
      <div class="welcome-progress">
        <span class="welcome-dots" aria-hidden="true">${Array.from({ length: GOAL }, () => '<i></i>').join('')}</span>
        <span data-status aria-live="polite"></span>
      </div>
      <div class="welcome-actions">
        ${required ? '' : '<a href="#/" class="link" data-later>Passer, je veux chercher</a>'}
        <button type="button" class="link" data-back hidden>Retour</button>
        <button type="button" class="btn btn-lamp" data-next></button>
      </div>
    </div>
  </div>`;

  const grid = $('.wl-grid', el);
  const status = $('[data-status]', el);
  const next = $('[data-next]', el);

  const tile = (t, rating) => `<li><button type="button" class="wl-tile" data-ref="${esc(t.ref)}" ${rating ? `data-r="${rating}"` : ''} data-title="${esc(t.title)}" aria-pressed="${rating ? 'true' : 'false'}" aria-haspopup="dialog" aria-label="${esc(`${t.title}, ${yearOf(t)}`)}">
      <img src="${img(t.image, 'card')}" alt="" loading="lazy" draggable="false">
      <span class="wl-badge" aria-hidden="true">${rating || ''}</span>
      <span class="wl-cap"><b>${esc(t.title)}</b><small>${esc([yearOf(t), t.genres?.[0] ? genreLabel(t.genres[0]) : ''].filter(Boolean).join(', '))}</small></span>
    </button></li>`;

  // Lignes pleines : les dernières vignettes qui ne remplissent pas une rangée restent cachées
  // jusqu'au prochain chargement (sauf si elles sont choisies).
  function fit() {
    if (!grid.isConnected || step !== 2) return;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    const items = [...grid.children];
    items.forEach((li) => (li.hidden = false));
    let extra = items.length > cols ? items.length % cols : 0;
    for (let i = items.length - 1; extra > 0 && i >= 0; i--, extra--) {
      if (picks.has(items[i].firstElementChild?.dataset.ref)) break;
      items[i].hidden = true;
    }
  }
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry.contentRect.width);
    if (w !== lastWidth) (lastWidth = w), fit();
  }).observe(grid);

  function refresh() {
    const liked = tastes.prefs.genres.length + tastes.prefs.themes.length;
    const n = step === 1 ? liked : picks.size;
    el.querySelectorAll('.welcome-dots i').forEach((d, i) => d.classList.toggle('on', i < n));
    $('[data-back]', el).hidden = step === 1;
    const later = $('[data-later]', el);
    if (later) later.hidden = step === 2;
    if (step === 1) {
      status.textContent = n ? `${n} choisi${n > 1 ? 's' : ''}${tastes.prefs.avoid.length ? `, ${tastes.prefs.avoid.length} à éviter` : ''}.` : 'Choisis au moins un genre ou un univers, ou passe directement aux jeux.';
      next.textContent = 'Continuer';
      next.disabled = busy;
      return;
    }
    const loved = [...picks.values()].filter((r) => r >= 9).length;
    status.textContent =
      n === 0 ? 'Aucun jeu choisi pour le moment.' : n < GOAL ? `${n} jeu${n > 1 ? 'x' : ''}, encore ${GOAL - n} pour un bon départ.` : `${n} jeux${loved ? `, dont ${loved} coup${loved > 1 ? 's' : ''} de cœur` : ''}. Parfait, continue si tu veux.`;
    next.disabled = busy || (!n && !liked && !tastes.platforms.length);
    next.textContent = busy ? 'Création…' : 'Créer mon profil';
  }

  function show(to, { push = true } = {}) {
    if (push && to === 2 && step === 1) {
      history.pushState({ ...(history.state || {}), welcomeStep: 2 }, '', '#/bienvenue');
    }
    step = to;
    saveDraft();
    el.querySelectorAll('[data-step]').forEach((s) => (s.hidden = s.dataset.step !== String(to)));
    window.scrollTo({ top: 0 });
    refresh();
    if (to !== 2) return;
    // Les univers ont changé : une grille neuve, en gardant les jeux déjà choisis.
    const key = JSON.stringify(tastes.prefs);
    if (key === loadedFor) return fit();
    loadedFor = key;
    page = 0;
    for (const li of [...grid.children]) {
      const { ref } = li.firstElementChild.dataset;
      if (!picks.has(ref)) li.remove(), known.delete(ref);
    }
    for (const [ref, rating] of picks) {
      if (!known.has(ref) && pickMeta.has(ref)) {
        known.add(ref);
        grid.insertAdjacentHTML('beforeend', tile(pickMeta.get(ref), rating));
      }
    }
    more();
  }

  async function more() {
    const btn = $('[data-more]', el);
    btn.disabled = true;
    try {
      const { items, more: hasMore } = await api.get(`/welcome?page=${++page}&themes=${tastes.prefs.themes.join(',')}&genres=${tastes.prefs.genres.join(',')}`);
      const fresh = items.filter((t) => !known.has(t.ref));
      fresh.forEach((t) => {
        known.add(t.ref);
        pickMeta.set(t.ref, { ref: t.ref, title: t.title, image: t.image, year: t.year, tba: t.tba, genres: t.genres });
      });
      grid.insertAdjacentHTML('beforeend', fresh.map((t) => tile(t, picks.get(t.ref))).join(''));
      $('.welcome-more', el).hidden = !hasMore;
      if (!grid.children.length) status.textContent = 'Aucun jeu à proposer pour le moment. Tu pourras donner ton avis depuis les fiches.';
      fit();
    } catch (err) {
      toastError(err);
    }
    btn.disabled = false;
  }

  function setPick(btn, value) {
    const { ref } = btn.dataset;
    if (value) picks.set(ref, value);
    else picks.delete(ref);
    if (value) btn.dataset.r = String(value);
    else delete btn.dataset.r;
    $('.wl-badge', btn).textContent = value ? String(value) : '';
    btn.setAttribute('aria-pressed', value ? 'true' : 'false');
    btn.setAttribute('aria-label', `${btn.dataset.title}${value ? `, noté ${value} sur 10` : ''}`);
    saveDraft();
    refresh();
  }

  // Premier toucher : 7/10 tout de suite, et le curseur s'ouvre pour nuancer.
  function toggle(btn) {
    const { ref } = btn.dataset;
    const fresh = !picks.has(ref);
    if (fresh) {
      setPick(btn, START);
      btn.classList.remove('pop');
      void btn.offsetWidth;
      btn.classList.add('pop');
    }
    openRate(btn, { title: btn.dataset.title, value: picks.get(ref), h: { save: (v) => setPick(btn, v), clear: () => setPick(btn, null) } });
  }

  bindTastes($('.welcome-tastes', el), (t) => {
    tastes = t;
    saveDraft();
    refresh();
  });
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.wl-tile');
    if (b) toggle(b);
  });
  $('[data-more]', el).addEventListener('click', more);
  $('[data-back]', el).addEventListener('click', () => {
    if (history.state?.welcomeStep === 2) history.back();
    else show(1, { push: false });
  });
  const onPopState = () => {
    if (location.hash === '#/bienvenue' && step === 2 && history.state?.welcomeStep !== 2) {
      show(1, { push: false });
    }
  };
  window.addEventListener('popstate', onPopState);

  // Recherche : le jeu trouvé rejoint la grille en tête, déjà choisi.
  const input = $('.welcome-search input', el);
  const found = $('.welcome-found', el);
  let results = [];
  const search = debounce(async () => {
    const qv = input.value.trim();
    if (qv.length < 2) {
      found.hidden = true;
      return;
    }
    try {
      results = (await api.get(`/quick?q=${encodeURIComponent(qv)}`)).results.filter((r) => r.image);
      found.innerHTML = results.length
        ? results
            .slice(0, 6)
            .map((r, i) => `<button type="button" role="option" data-i="${i}"><img src="${img(r.image, 'thumb')}" alt=""><span><b>${esc(r.title)}</b><small>${esc(yearOf(r))}</small></span></button>`)
            .join('')
        : '<p class="muted small">Aucun jeu trouvé.</p>';
      found.hidden = false;
    } catch {
      found.hidden = true;
    }
  }, 250);
  input.addEventListener('input', search);
  found.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const t = results[Number(b.dataset.i)];
    input.value = '';
    found.hidden = true;
    const existing = grid.querySelector(`.wl-tile[data-ref="${CSS.escape(t.ref)}"]`);
    if (existing) {
      if (!picks.has(t.ref)) toggle(existing);
      existing.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    known.add(t.ref);
    pickMeta.set(t.ref, { ref: t.ref, title: t.title, image: t.image, year: t.year, tba: t.tba, genres: t.genres });
    grid.insertAdjacentHTML('afterbegin', tile(t));
    toggle(grid.querySelector('.wl-tile'));
    fit();
    input.focus();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') found.hidden = true;
  });

  next.addEventListener('click', async () => {
    if (step === 1) return show(2);
    busy = true;
    refresh();
    try {
      const { saved, me } = await api.post('/welcome', { rated: [...picks].map(([ref, rating]) => ({ ref, rating })), ...readTastes($('.welcome-tastes', el)) });
      api.post('/me/onboarding-event', { event: 'done' }).catch(() => {});
      clearDraft();
      state.me = me;
      toast(saved ? `Profil créé à partir de ${saved} jeu${saved > 1 ? 'x' : ''}. Voici tes premières suggestions.` : 'Profil créé. Voici tes premières suggestions.', { kind: 'ok' });
      go('#/');
    } catch (err) {
      busy = false;
      refresh();
      toastError(err);
    }
  });

  $('[data-later]', el)?.addEventListener('click', () => {
    clearDraft();
    api.post('/me/onboarding-event', { event: 'skip' }).catch(() => {});
  });
  api.post('/me/onboarding-event', { event: 'start' }).catch(() => {});
  if (step === 2) show(2, { push: false });
  else refresh();
  return () => window.removeEventListener('popstate', onPopState);
}
