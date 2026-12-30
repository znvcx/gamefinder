import { api } from './api.js';
import { state, go, clearUserState, replaceHash } from './state.js';
import { setRuntimeConfig, cfg } from './config.js';
import { esc, icon, img, $, toastError, debounce, yearOf, machines, transition, wordmark } from './ui.js';
import { bindMarks, ambient } from './components.js';
import { bindRates } from './rate.js';
import { bindPrefetch } from './prefetch.js';
import * as auth from './views/auth.js';
import * as home from './views/home.js';
import * as results from './views/results.js';
import * as game from './views/game.js';
import * as studio from './views/studio.js';
import * as library from './views/library.js';
import * as historyView from './views/history.js';
import * as calibrate from './views/calibrate.js';
import * as welcome from './views/welcome.js';
import * as settings from './views/settings.js';
import * as admin from './views/admin.js';
import * as shared from './views/shared.js';
import * as reset from './views/reset.js';
import * as about from './views/about.js';
import * as changelog from './views/changelog.js';
import * as play from './views/play.js';
import * as deals from './views/deals.js';
import * as upcoming from './views/upcoming.js';
import * as match from './views/match.js';
import * as alertsView from './views/alerts.js';
import { footer } from './footer.js';
import { mountTelemetryAsk } from './telemetry.js';
import { guestBanner } from './demo.js';

const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const routes = [
  [/^#?\/?$/, home, 'home'],
  [/^#\/r\/en-cours$/, results, 'home'],
  [new RegExp(`^#/r/${UUID}$`, 'i'), results, 'home'],
  [/^#\/j\/(\d+)$/, game, ''],
  [/^#\/studio\/(\d+)$/, studio, ''],
  [new RegExp(`^#/liste/l/${UUID}$`, 'i'), library, 'liste'],
  [/^#\/liste(?:\/(\w+))?$/, library, 'liste'],
  [/^#\/recherches$/, historyView, 'recherches'],
  [/^#\/calibrer$/, calibrate, 'calibrer'],
  [/^#\/jouer$/, play, 'jouer'],
  [/^#\/bons-plans$/, deals, 'promos'],
  [/^#\/sorties$/, upcoming, 'sorties'],
  [new RegExp(`^#/match/${UUID}$`, 'i'), match, 'jouer'],
  [/^#\/alertes$/, alertsView, ''],
  [/^#\/bienvenue$/, welcome, ''],
  [/^#\/reglages$/, settings, ''],
  [/^#\/admin$/, admin, ''],
  [/^#\/a-propos$/, about, ''],
  [/^#\/changelog$/, changelog, ''],
];
// Pages lisibles sans compte : un partage, un lien de nouveau mot de passe, « À propos », les Change Logs.
// Le troisième champ garde la page dans la coque quand la personne est connectée.
const PUBLIC = [
  [/^#\/partage\/([\w-]{10,40})$/, shared],
  [/^#\/nouveau-mot-de-passe\/([\w-]{10,60})$/, reset],
  [/^#\/a-propos$/, about, true],
  [/^#\/changelog$/, changelog, true],
];

// Titre d'onglet des pages publiques, le même que celui rendu par le serveur pour les moteurs de recherche.
const TITLES = { '#/a-propos': (n) => `À propos de ${n}`, '#/changelog': (n) => `Change Logs · ${n}` };
const setTitle = (hash) => {
  const name = cfg('instanceName') || 'GameFinder';
  document.title = (TITLES[hash] || ((n) => n))(name);
};

const app = document.getElementById('app');
let cleanup = null;
let currentKey = null;
let navSeq = 0;
let inAppNav = 0;

function shell() {
  const me = state.me;
  const initial = esc((me.user.name || '?').trim().charAt(0).toUpperCase());
  app.innerHTML = `
    <a class="skip" href="#view">Aller au contenu</a>
    <header class="top">
      <a class="brand" href="#/" aria-label="${esc(me.instance.name)}, accueil">${wordmark(me.instance.name)}</a>
      <nav class="nav" aria-label="Navigation principale">
        <a href="#/" data-nav="home">Chercher</a>
        <a href="#/jouer" data-nav="jouer">On joue ?</a>
        <a href="#/bons-plans" data-nav="promos">Bonnes affaires</a>
        ${cfg('features.enableUpcoming') !== false ? '<a href="#/sorties" data-nav="sorties">Sorties</a>' : ''}
        <a href="#/liste" data-nav="liste">Ma liste</a>
        <a href="#/recherches" data-nav="recherches">Mes recherches</a>
      </nav>
      <div class="quick" role="search">
        <label class="sr" for="quick">Aller directement à un jeu</label>
        <span class="quick-icon">${icon('search')}</span>
        <input id="quick" type="search" placeholder="Le nom d'un jeu…" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-controls="quick-list" aria-expanded="false">
        <div class="quick-list" id="quick-list" role="listbox" hidden></div>
      </div>
      <a class="icon-btn bell" href="#/alertes" aria-label="Alertes">${icon('bell')}<span class="bell-count" hidden></span></a>
      <div class="menu">
        <button type="button" class="avatar" aria-haspopup="menu" aria-expanded="false" aria-label="Menu du compte">${initial}</button>
        <div class="menu-pop" role="menu" hidden>
          <p class="menu-who">${whoHtml(me)}</p>
          <a role="menuitem" href="#/calibrer">${icon('cards')}Affiner mes goûts</a>
          <a role="menuitem" href="#/liste/gouts">${icon('heart')}Mon profil de goût</a>
          <a role="menuitem" href="#/reglages">${icon('gear')}Réglages</a>
          <a role="menuitem" href="#/a-propos">${icon('info')}À propos</a>
          ${me.user.role === 'admin' ? `<a role="menuitem" href="#/admin">${icon('shield')}Administration</a>` : ''}
          ${
            me.user.sso
              ? // Venu du portail : se déconnecter ici ne servirait à rien, le portail reconnecterait aussitôt.
                me.instance.portal
                ? `<a role="menuitem" href="${esc(me.instance.portal)}">${icon('logout')}Portail (déconnexion)</a>`
                : ''
              : `<button type="button" role="menuitem" data-logout>${icon('logout')}Se déconnecter</button>`
          }
        </div>
      </div>
    </header>
    ${guestBanner(me)}
    <main id="view" tabindex="-1"></main>
    <nav class="mobile-nav" aria-label="Navigation">
      <a href="#/" data-nav="home">${icon('search')}Chercher</a>
      <a href="#/jouer" data-nav="jouer">${icon('pad')}Jouer</a>
      <a href="#/bons-plans" data-nav="promos">${icon('price')}Promos</a>
      <a href="#/liste" data-nav="liste">${icon('bookmark')}Ma liste</a>
      <a href="#/recherches" data-nav="recherches">${icon('history')}Recherches</a>
    </nav>
    ${footer()}`;
  shellCleanup?.();
  const ac = new AbortController();
  shellCleanup = () => ac.abort();
  bindShell(ac.signal);
  api
    .get('/alerts')
    .then((r) => paintBell(r.unread))
    .catch(() => {});
}

const whoHtml = (me) => `${esc(me.user.name)}<small>${me.user.guest ? 'Essai sans compte' : esc(me.user.email)}</small>`;

// Un invité vient de créer son compte : le menu affiche son nom et son adresse.
window.addEventListener('gf:shell', () => {
  const who = $('.menu-who');
  if (!who || !state.me) return;
  who.innerHTML = whoHtml(state.me);
  $('.avatar').textContent = (state.me.user.name || '?').trim().charAt(0).toUpperCase();
});

function paintBell(n) {
  const c = $('.bell-count');
  if (!c) return;
  c.hidden = !n;
  c.textContent = n > 9 ? '9+' : String(n);
  c.closest('a').setAttribute('aria-label', n ? `Alertes, ${n} nouvelle${n > 1 ? 's' : ''}` : 'Alertes');
}
window.addEventListener('gf:alerts', (e) => paintBell(e.detail));


let shellCleanup = null;

function bindShell(signal) {
  const btn = $('.avatar');
  const pop = $('.menu-pop');
  const menuItems = () => [...pop.querySelectorAll('[role="menuitem"]')];
  const close = (refocus = false) => {
    if (pop.hidden) return;
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus();
  };
  const openMenu = (focusIdx = -1) => {
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (focusIdx >= 0) menuItems()[focusIdx]?.focus();
  };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pop.hidden) openMenu();
    else close();
  });
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const list = menuItems();
    if (!list.length) return;
    openMenu(e.key === 'ArrowDown' ? 0 : list.length - 1);
  });
  pop.addEventListener('keydown', (e) => {
    const list = menuItems();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list[(i + 1) % list.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      list[(i - 1 + list.length) % list.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      list[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      list[list.length - 1].focus();
    }
  });
  $('.menu').addEventListener('keydown', (e) => e.key === 'Escape' && !pop.hidden && close(true));
  document.addEventListener('click', (e) => !e.target.closest('.menu') && close(), { signal });
  pop.addEventListener('click', (e) => e.target.closest('a') && close());
  $('[data-logout]')?.addEventListener('click', async () => {
    await api.post('/auth/logout').catch(() => {});
    clearUserState();
    state.me = null;
    state.returnTo = null;
    currentKey = null;
    location.hash = '#/';
    boot();
  });
  bindQuick(signal);
}

function bindQuick(signal) {
  const input = $('#quick');
  const list = $('#quick-list');
  let items = [];
  let active = -1;
  // Le focus reste dans le champ : on désigne aux lecteurs d'écran le résultat choisi aux flèches.
  const point = () => {
    if (!list.hidden && active >= 0) input.setAttribute('aria-activedescendant', `quick-option-${active}`);
    else input.removeAttribute('aria-activedescendant');
  };
  const show = (on) => {
    list.hidden = !on;
    input.setAttribute('aria-expanded', String(on));
    point();
  };
  const paint = () => {
    list.innerHTML = items.length
      ? items
          .map(
            (r, i) => `<a role="option" id="quick-option-${i}" class="quick-item${i === active ? ' active' : ''}" href="#/j/${r.id}" aria-selected="${i === active}">
          ${r.image ? `<img src="${img(r.image, 'thumb')}" alt="" loading="lazy">` : '<span class="quick-ph"></span>'}
          <span><b>${esc(r.title)}</b><small>${esc([yearOf(r), machines(r, 3)].filter(Boolean).join(' · '))}</small></span></a>`
          )
          .join('')
      : '<p class="quick-empty">Rien trouvé sous ce nom.</p>';
    point();
  };
  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) return show(false);
    try {
      items = (await api.get(`/quick?q=${encodeURIComponent(q)}`)).results;
      active = -1;
      paint();
      show(true);
    } catch (err) {
      toastError(err);
    }
  }, Number(cfg('performance.quickSearchDebounce')) || 220);
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      paint();
    } else if (e.key === 'Enter') {
      const pick = items[Math.max(0, active)];
      if (pick) {
        e.preventDefault();
        location.hash = `#/j/${pick.id}`;
        input.value = '';
        show(false);
      }
    } else if (e.key === 'Escape') show(false);
  });
  list.addEventListener('click', () => {
    input.value = '';
    show(false);
  });
  document.addEventListener('click', (e) => !e.target.closest('.quick') && show(false), { signal });
}

// ---------------------------------------------------------------- routage

async function route() {
  const hash = location.hash || '#/';
  const pub = PUBLIC.find(([re]) => re.test(hash));
  if (pub && !(pub[2] && state.me)) {
    const seq = ++navSeq;
    cleanup?.();
    cleanup = null;
    shellCleanup?.();
    shellCleanup = null;
    currentKey = null;
    setTitle(hash);
    app.innerHTML = '';
    const nextCleanup = (await pub[1].render(app, ...pub[0].exec(hash).slice(1))) || null;
    if (seq !== navSeq) nextCleanup?.();
    else cleanup = nextCleanup;
    return;
  }
  if (!state.me) {
    if (hash && hash !== '#/' && hash !== '#/r/en-cours' && routes.some(([re]) => re.test(hash))) {
      state.returnTo = hash;
    }
    const seq = ++navSeq;
    cleanup?.();
    cleanup = null;
    shellCleanup?.();
    shellCleanup = null;
    currentKey = null;
    app.innerHTML = '';
    const nextCleanup = (await auth.render(app)) || null;
    if (seq !== navSeq) nextCleanup?.();
    else cleanup = nextCleanup;
    return;
  }
  // Question à l'administrateur, seule à l'écran, tant qu'il n'a pas répondu.
  if (state.me.telemetryAsk) {
    if (currentKey === 'telemetry') return;
    navSeq++;
    cleanup?.();
    cleanup = null;
    shellCleanup?.();
    shellCleanup = null;
    currentKey = 'telemetry';
    ambient(null);
    document.title = state.about.name;
    app.innerHTML = `<div class="tele-brand"><span class="brand">${wordmark(state.about.name)}</span></div><main></main>`;
    window.scrollTo({ top: 0 });
    await mountTelemetryAsk($('main', app), async (answered) => {
      if (answered) state.me = await api.get('/auth/me').catch(() => ({ ...state.me, telemetryAsk: false }));
      else state.me.telemetryAsk = false;
      currentKey = null;
      app.innerHTML = '';
      route();
    });
    return;
  }
  if (!$('#view')) shell();
  // Si « Imposer les premiers pas » est actif, un compte sans profil est redirigé vers #/bienvenue.
  const u = state.me.user;
  const hasProfile =
    (state.me.counts?.rated || 0) > 0 ||
    (u.prefs?.genres?.length || 0) > 0 ||
    (u.prefs?.themes?.length || 0) > 0 ||
    (u.platforms?.length || 0) > 0;
  const allowedOnboarding = ['#/bienvenue', '#/reglages', '#/a-propos', '#/changelog'];
  if (u.role === 'admin') allowedOnboarding.push('#/admin');
  if (cfg('behavior.requireOnboarding') && state.me.instance?.rawg && !u.guest && !hasProfile && !allowedOnboarding.includes(hash)) {
    replaceHash('#/bienvenue', { route: true });
    return;
  }
  // Une page ouverte depuis l'application peut revenir en arrière ; ouverte d'un lien, elle ramène à l'accueil.
  state.canGoBack = inAppNav > 0;
  await renderView(hash);
}

async function renderView(hash) {
  const found = routes.find(([re]) => re.test(hash));
  if (!found) return go('#/');
  const [re, view, nav] = found;
  const key = hash;
  if (key === currentKey && !(key === '#/r/en-cours' && state.pending)) return;
  const seq = ++navSeq;
  cleanup?.();
  cleanup = null;
  currentKey = key;
  setTitle(hash);
  for (const a of document.querySelectorAll('[data-nav]')) {
    if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const el = $('#view');
  const params = re.exec(hash).slice(1);
  ambient(null);
  await transition(async () => {
    if (seq !== navSeq) return;
    // Un conteneur neuf par vue : les écouteurs d'une vue disparaissent avec elle.
    const root = document.createElement('div');
    root.className = 'view-root';
    el.replaceChildren(root);
    window.scrollTo({ top: 0 });
    try {
      const nextCleanup = (await view.render(root, ...params)) || null;
      if (seq !== navSeq) nextCleanup?.();
      else cleanup = nextCleanup;
    } catch (err) {
      if (seq !== navSeq) return;
      root.innerHTML = `<div class="empty"><h1>Cette page n'a pas pu s'afficher</h1><p>${esc(err.message)}</p><a class="btn" href="#/">Revenir à l'accueil</a></div>`;
    }
  });
  if (seq === navSeq) restoreScroll();
}

// Revenir en arrière (depuis la fiche d'un jeu, par exemple) retrouve la page là où on l'avait laissée.
// La position est gardée dans l'entrée d'historique : une page neuve n'en a pas et commence en haut.
const savedScroll = () => Number(history.state?.scrollY) || 0;
window.addEventListener(
  'scroll',
  debounce(() => history.replaceState({ ...(history.state || {}), scrollY: Math.round(window.scrollY) }, ''), 120),
  { passive: true }
);
function restoreScroll() {
  const y = savedScroll();
  if (!y) return;
  // Les rangées arrivent en flux : on réessaie le temps que la page atteigne sa hauteur.
  let tries = 0;
  const tick = () => {
    if (savedScroll() !== y) return;
    window.scrollTo({ top: y });
    if (Math.abs(window.scrollY - y) > 2 && ++tries < 20) setTimeout(tick, 100);
  };
  tick();
}

// La vue de résultats remplace l'adresse « en cours » par celle de la recherche enregistrée.
window.addEventListener('gf:replace', (e) => {
  const detail = typeof e.detail === 'string' ? { hash: e.detail, route: false } : e.detail;
  currentKey = detail.route ? null : detail.hash;
  history.replaceState(null, '', detail.hash);
  if (detail.route) route();
});

window.addEventListener('hashchange', () => {
  inAppNav++;
  route();
});
window.addEventListener('gf:signed-out', () => {
  if (!state.me) return;
  clearUserState();
  state.me = null;
  currentKey = null;
  route();
});
window.addEventListener('gf:me', (e) => {
  if (e.detail?.user?.id && state.me?.user?.id && e.detail.user.id !== state.me.user.id) {
    clearUserState();
  }
  state.me = e.detail;
});

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.target.closest('input, textarea, [contenteditable]')) {
    const field = $('#prompt') || $('#quick');
    if (field) {
      e.preventDefault();
      field.focus();
    }
  }
});

export async function boot() {
  try {
    state.about = await api.get('/about');
    setRuntimeConfig(state.about.config, state.about.configVersion);
  } catch (err) {
    app.innerHTML = `<div class="empty"><h1>Le serveur ne répond pas</h1><p>${esc(err.message)}</p></div>`;
    return;
  }
  try {
    state.me = await api.get('/auth/me');
    if (state.me?.instance?.config) setRuntimeConfig(state.me.instance.config, state.me.instance.configVersion);
  } catch {
    state.me = null;
  }
  app.innerHTML = '';
  currentKey = null;
  route();
}

// Arrivée par une adresse réelle (celles des moteurs de recherche) : on passe à la route de l'interface.
const PATH_ROUTES = { 'a-propos': '#/a-propos', changelog: '#/changelog' };
const landing = PATH_ROUTES[location.pathname.split('/').pop()];
if (landing && !location.hash) history.replaceState(null, '', `./${landing}`);

bindMarks();
bindRates();
bindPrefetch();
boot();

// Application installable (PWA) : le service worker ne s'enregistre qu'en contexte sécurisé (HTTPS ou localhost).
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
