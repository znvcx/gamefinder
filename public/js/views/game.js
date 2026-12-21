// Fiche d'un jeu : un panneau plein écran par-dessus la vue en cours (qui reste en place dessous).
import { api } from '../api.js';
import { state, go } from '../state.js';
import { esc, img, icon, $, vote, nf, hours, yearOf, press, money, toast, toastError, fadeIn, machines, copyText } from '../ui.js';
import { cfg } from '../config.js';
import { genreLabel, tagLabel, themesOf, THEMES } from '../vocab.js';
import { marks, row, rowSkeleton, bindRows, openTrailer, openShots, ambient, openShare, openListPicker } from '../components.js';
import { takeGame } from '../prefetch.js';
import { rating } from '../rate.js';
import { startSearch } from './home.js';
import { extras, follow, bindExtras, warnings } from '../game-extras.js';

let current = null;
// Pendant que la fiche est ouverte, le reste de la page est hors d'atteinte (clavier, lecteurs d'écran).
const setInert = (on) => document.querySelectorAll('#view, .top, .mobile-nav, .foot').forEach((el) => (el.inert = on));
let lastFocus = null;
let canBack = false;

export function close() {
  const sheet = document.getElementById('sheet');
  if (!sheet || !current) return;
  current = null;
  sheet.classList.remove('open');
  document.body.classList.remove('sheet-open');
  setInert(false);
  setTimeout(() => {
    if (!current) sheet.innerHTML = '';
  }, 260);
  lastFocus?.focus?.({ preventScroll: true });
}

// Au doigt : tirer la fiche vers le bas, depuis le haut de la page, la ferme.
function pullToClose(panel) {
  const body = $('.sheet-body', panel);
  let y0 = null;
  let x0 = 0;
  let dy = 0;
  panel.addEventListener('touchstart', (e) => {
    y0 = body.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
    x0 = e.touches[0].clientX;
    dy = 0;
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    const t = e.touches[0];
    dy = t.clientY - y0;
    if (dy <= 0 || Math.abs(t.clientX - x0) > dy) {
      if (dy < 0 || Math.abs(t.clientX - x0) > 12) y0 = null;
      panel.style.transform = '';
      dy = 0;
      return;
    }
    panel.style.transition = 'none';
    panel.style.transform = `translateY(${Math.round(dy * 0.55)}px)`;
  }, { passive: true });
  panel.addEventListener('touchend', () => {
    panel.style.transition = '';
    panel.style.transform = '';
    if (y0 !== null && dy > 120) leave();
    y0 = null;
    dy = 0;
  });
}

function leave() {
  if (canBack) history.back();
  else go('#/');
}

export async function open(sheet, id, { canGoBack = false } = {}) {
  const key = `g${id}`;
  if (current === key) return;
  if (!current) lastFocus = document.activeElement;
  canBack = canGoBack;
  current = key;
  document.body.classList.add('sheet-open');
  setInert(true);
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Fiche du jeu">
      <button type="button" class="icon-btn sheet-close" aria-label="Fermer la fiche">${icon('x')}</button>
      <div class="sheet-body" aria-busy="true">${instant(state.seen.get(id))}</div>
    </div>`;
  fadeIn(sheet);
  requestAnimationFrame(() => sheet.classList.add('open'));
  $('.sheet-close', sheet).addEventListener('click', leave);
  pullToClose($('.sheet', sheet));
  sheet.onkeydown = (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) leave();
  };
  $('.sheet-close', sheet).focus();

  // Le cœur de la fiche, les captures et les jeux proches partent ensemble ; chacun s'affiche à son arrivée.
  const core = takeGame(id);
  const extrasP = api.get(`/game/${id}/extras`);
  const similarP = api.get(`/game/${id}/similar`);
  extrasP.catch(() => {});
  similarP.catch(() => {});
  let d;
  try {
    d = await core;
  } catch (err) {
    if (current !== key) return;
    $('.sheet-body', sheet).innerHTML = `<div class="empty"><h2>Fiche indisponible</h2><p>${esc(err.message)}</p></div>`;
    return;
  }
  if (current !== key) return;
  paint(sheet, d);
  fill($('.sheet-body', sheet), d, key, extrasP, similarP);
}

/** Le haut de la fiche, tout de suite : titre et image déjà connus par la liste d'où l'on vient. */
function instant(h) {
  if (!h) return '<div class="sheet-skeleton"></div>';
  const facts = [yearOf(h), machines(h, 3)].filter(Boolean);
  return `<section class="hero">
    ${heroArt(h.image)}
    <div class="hero-inner"><h1 class="hero-title">${esc(h.title)}</h1><p class="meta">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}${press(h.metacritic)}</p></div>
  </section>`;
}

/** Grande image avec, derrière, la vignette déjà en cache : pas de trou en attendant la version nette. */
const heroArt = (path) =>
  `<div class="hero-art blurup" ${path ? `style="--ph:url('${img(path, 'tile')}')"` : ''} aria-hidden="true">${path ? `<img data-fade src="${img(path, 'wide')}" alt="" fetchpriority="high">` : ''}</div>`;

const shotsHtml = (d) =>
  d.screenshots.length
    ? `<div class="shots" role="group" aria-label="Captures d'écran">${d.screenshots.slice(0, 5).map((s, i) => `<button type="button" data-shot="${i}" aria-label="Agrandir la capture ${i + 1}"><img src="${img(s, 'card')}" alt="" loading="lazy">${i === 4 && d.screenshots.length > 5 ? `<span>+${d.screenshots.length - 5}</span>` : ''}</button>`).join('')}</div>`
    : '';

/** Range captures, vidéo, série et jeux proches à leur place quand le serveur les envoie. */
function fill(body, d, key, extrasP, similarP) {
  const live = () => current === key && body.isConnected;
  const swap = (slot, html) => {
    const el = $(`[data-slot="${slot}"]`, body);
    if (el) el.outerHTML = html;
  };
  extrasP.then(
    (x) => {
      if (!live()) return;
      Object.assign(d, { screenshots: x.screenshots, trailer: x.trailer, series: x.series, stores: x.stores || [], steam: x.steam || null });
      if (x.trailer) $('.hero-actions', body)?.insertAdjacentHTML('afterbegin', `<button type="button" class="btn btn-lamp" data-trailer>${icon('play')}<span>Voir la vidéo</span></button>`);
      swap('shots', shotsHtml(d));
      swap('steam', steamInfoHtml(d.steam));
      swap('stores', storesHtml(d.stores));
      swap('series', row({ id: 'series', title: 'Dans la même série', hint: "Dans l'ordre de sortie", items: d.series }));
      // Jeu sans image de couverture : une capture fait l'affaire.
      if (!(d.image || d.art) && x.screenshots[0]) {
        const art = $('.hero-art', body);
        art.outerHTML = heroArt(x.screenshots[0]);
        fadeIn(body);
        ambient(x.screenshots[0]);
      }
    },
    () => live() && (swap('shots', ''), swap('steam', ''), swap('stores', ''), swap('series', ''))
  );
  similarP.then(
    (x) => live() && swap('similar', row({ id: 'similar', title: 'Dans la même veine', hint: 'Mêmes thèmes, mêmes genres', items: x.similar })),
    () => live() && swap('similar', '')
  );
}

const ESRB = { everyone: 'Tout public', 'everyone-10-plus': 'Dès 10 ans', teen: 'Dès 13 ans', mature: 'Dès 17 ans', 'adults-only': 'Adultes' };

function paint(sheet, d) {
  const body = $('.sheet-body', sheet);
  body.removeAttribute('aria-busy');
  body.scrollTop = 0;
  const pitch = state.pitches.get(d.ref);
  const facts = [yearOf(d), d.playtime ? `environ ${hours(d.playtime)}` : '', ESRB[d.esrb]].filter(Boolean);
  const studios = d.developers.map((s) => `<a href="#/studio/${s.id}">${esc(s.name)}</a>`).join(', ');
  const themes = themesOf(d.tags).slice(0, 12);
  const art = d.image || d.art || d.screenshots[0];
  const showPrices = cfg('features.enablePrices') !== false && d.platforms.includes(4);

  body.innerHTML = `
    <section class="hero">
      ${heroArt(art)}
      <div class="hero-inner">
        <h1 class="hero-title">${esc(d.title)}</h1>
        <p class="meta">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}${studios ? `<span>par ${studios}</span>` : ''}${press(d.metacritic)}</p>
        <p class="hero-genres">${d.genres.map((g) => `<span class="chip chip-static">${esc(genreLabel(g))}</span>`).join('')}</p>
        <div class="hero-actions">
          ${marks(d, { set: ['wishlist', 'played'], variant: 'full' })}
          <button type="button" class="mark" data-lists aria-haspopup="dialog">${icon('listadd')}<span>Listes${d.lists.some((l) => l.has) ? ` <small>(${d.lists.filter((l) => l.has).length})</small>` : ''}</span></button>
          <button type="button" class="mark" data-share aria-haspopup="dialog">${icon('share')}<span>Partager</span></button>
        </div>
        <div class="hero-rate">${rating(d)}</div>
      </div>
    </section>
    <div class="sheet-grid">
      <div class="sheet-main">
        ${pitch?.pitch ? `<aside class="why"><p class="why-label">Pourquoi pour toi${pitch.score ? ` <span>${pitch.score} %</span>` : ''}</p><p>${esc(pitch.pitch)}</p></aside>` : ''}
        ${warnings(d)}
        ${extras(d)}
        <div data-slot="shots"></div>
        <div data-slot="steam"></div>
        <section class="about-game"><h2 class="h-small">Présentation</h2>
          <div class="overview clamp" data-overview ${d.overview ? 'lang="en"' : ''}>${paragraphs(d.overview || 'Pas de présentation disponible pour ce jeu.')}</div>
          <p class="form-actions"><button type="button" class="link" data-more hidden>Lire la suite</button>${d.canTranslate ? `<button type="button" class="link" data-translate>${icon('lang')} Traduire</button>` : ''}</p>
        </section>
        ${
          themes.length
            ? `<div class="themes"><h2 class="h-small">Thèmes</h2><p>${themes.map((k) => (THEMES[k] ? `<button type="button" class="chip" data-theme="${esc(tagLabel(k))}">${esc(tagLabel(k))}</button>` : `<span class="chip chip-static chip-quiet" lang="en">${esc(tagLabel(k))}</span>`)).join('')}</p></div>`
            : ''
        }
      </div>
      <aside class="sheet-side">
        ${showPrices ? `<section class="buy" data-buy aria-live="polite"><h2 class="h-small">Prix sur PC</h2><p class="muted small">Je compare les boutiques…</p></section>` : ''}
        <div data-slot="stores"></div>
        ${follow(d)}
        <dl class="facts">
          ${d.votes > 0 ? `<div><dt>Note des joueurs</dt><dd><b>${vote(d.vote)}</b>/5 <small>${nf(d.votes)} votes</small></dd></div>` : ''}
          ${d.affinity !== null && d.affinity !== undefined ? `<div><dt>Accord avec tes goûts</dt><dd>${affinityText(d.affinity)}</dd></div>` : ''}
          ${d.platformNames.length ? `<div><dt>Machines</dt><dd>${esc(d.platformNames.join(', '))}</dd></div>` : ''}
          ${d.publishers.length ? `<div><dt>Édition</dt><dd>${esc(d.publishers.join(', '))}</dd></div>` : ''}
        </dl>
        <p class="links">
          ${d.website ? `<a href="${esc(d.website)}" target="_blank" rel="noopener noreferrer">Site officiel ${icon('external')}</a>` : ''}
          <a href="https://rawg.io/games/${esc(d.slug || d.id)}" target="_blank" rel="noopener">RAWG ${icon('external')}</a>
        </p>
      </aside>
    </div>
    ${d.seriesCount > 0 ? `<div data-slot="series">${rowSkeleton(6)}</div>` : ''}
    <div data-slot="similar">${rowSkeleton()}</div>
    <div class="sheet-cta">
      <button type="button" class="btn btn-ghost" data-like-this>${icon('search')}<span>Trouver des jeux comme celui-ci</span></button>
    </div>`;

  fadeIn(body);
  if (art) ambient(art);
  bindRows(body);
  bindExtras(body, d);
  if (showPrices) loadBuy($('[data-buy]', body), d);
  const text = $('[data-overview]', body);
  const more = $('[data-more]', body);
  const measure = () => {
    more.hidden = !text.classList.contains('clamp') || text.scrollHeight <= text.clientHeight + 8;
    text.classList.toggle('cut', !more.hidden);
  };
  measure();
  more.addEventListener('click', () => {
    text.classList.remove('clamp');
    measure();
  });
  $('[data-translate]', body)?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.lastChild.textContent = ' Je traduis…';
    try {
      const { text: fr } = await api.post(`/game/${d.id}/translate`);
      text.innerHTML = paragraphs(fr);
      text.lang = (state.me?.user.language || 'fr').slice(0, 2);
      text.classList.remove('clamp');
      measure();
      b.remove();
    } catch (err) {
      b.disabled = false;
      b.lastChild.textContent = ' Traduire';
      toastError(err);
    }
  });
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-trailer]')) openTrailer(d.trailer, d.title);
    const sh = e.target.closest('[data-shot]');
    if (sh) openShots(d.screenshots, Number(sh.dataset.shot), d.title);
    const th = e.target.closest('[data-theme]');
    if (th) startSearch({ mode: 'new', prompt: `Des jeux sur le thème « ${th.dataset.theme} », dans l'esprit de ${d.title}` });
    if (e.target.closest('[data-share]')) {
      if (navigator.share) {
        api.post('/shares', { kind: 'game', target: d.ref }).then(({ token }) => {
          const url = `${location.origin}${location.pathname.replace(/\/+$/, '')}/s/${token}`;
          navigator.share({ title: d.title, url }).catch(() => {});
        }).catch(() => openShare('game', d.ref));
      } else {
        openShare('game', d.ref);
      }
    }
    if (e.target.closest('[data-lists]'))
      openListPicker(d, d.lists, {
        onChange: (lists) => {
          const n = lists.filter((l) => l.has).length;
          $('[data-lists] span', body).innerHTML = `Listes${n ? ` <small>(${n})</small>` : ''}`;
        },
      });
    if (e.target.closest('[data-like-this]')) startSearch({ mode: 'new', prompt: `Des jeux comme ${d.title}` });
  });
}

const paragraphs = (t) => esc(t).split(/\n+/).filter(Boolean).map((p) => `<p>${p}</p>`).join('');

function storesHtml(stores) {
  if (!Array.isArray(stores) || !stores.length) return '';
  const consoleStores = stores.filter((s) => s.kind === 'console');
  if (!consoleStores.length) return '';
  return `<section class="buy" style="margin-top:1rem"><h2 class="h-small">Boutiques console</h2>
    <p class="small muted">Disponible sur : ${consoleStores.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.store)}</a>`).join(', ')}</p></section>`;
}

function steamInfoHtml(s) {
  if (!s) return '';
  const rows = [];
  if (s.french?.interface) {
    const parts = [s.french.interface ? 'interface' : '', s.french.audio ? 'voix' : '', s.french.subtitles ? 'sous-titres' : ''].filter(Boolean);
    rows.push(`<div><dt>Français</dt><dd>${esc(parts.join(', '))}</dd></div>`);
  } else if (s.languages?.length) {
    rows.push(`<div><dt>Langues</dt><dd>${esc(s.languages.slice(0, 6).join(', '))}</dd></div>`);
  }
  if (s.controller) {
    const lbl = s.controller === 'full' ? 'Prise en charge complète' : s.controller === 'partial' ? 'Partielle' : 'Non prise en charge';
    rows.push(`<div><dt>Manette</dt><dd>${lbl}</dd></div>`);
  }
  if (s.deck) {
    const lbl = s.deck === 'verified' ? 'Vérifié' : s.deck === 'playable' ? 'Jouable' : 'Non compatible';
    rows.push(`<div><dt>Steam Deck</dt><dd>${lbl}</dd></div>`);
  }
  if (s.reviews) {
    rows.push(`<div><dt>Avis francophones</dt><dd><b>${s.reviews.percent} %</b> positifs (${nf(s.reviews.total)} avis)</dd></div>`);
  }
  if (s.minimumReq) {
    rows.push(`<div><dt>Config minimale</dt><dd class="small muted">${esc(s.minimumReq)}</dd></div>`);
  }
  if (!rows.length) return '';
  return `<section class="about-game" style="margin-top:1.25rem"><h2 class="h-small">Bon à savoir <small class="muted" style="font-weight:400">(Steam)</small></h2><dl class="facts">${rows.join('')}</dl></section>`;
}

/** Meilleur prix et offres des autres boutiques, convertis dans la devise du compte, avec prix cible. */
async function loadBuy(box, d) {
  let p;
  try {
    p = (await api.get(`/prices?refs=${d.ref}`)).prices[d.ref];
  } catch {
    box.innerHTML = '<h2 class="h-small">Prix sur PC</h2><p class="muted small">Les prix ne répondent pas pour le moment.</p>';
    return;
  }
  if (!p) {
    box.innerHTML = '<h2 class="h-small">Prix sur PC</h2><p class="muted small">Aucune offre connue dans les boutiques suivies.</p>';
    return;
  }
  const cur = p.currency || 'USD';
  const approx = !!p.converted;
  const fmt = (v) => money(v, cur, { approx });
  const link = (o, inner, cls = '') => `<a class="${cls}" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
  const lowest = p.low !== null && p.price <= p.low + 0.01;
  const targetData = d.mark?.wishlist
    ? await api.get('/me/targets').then((r) => (r.targets || []).find((t) => t.gameId === d.id) || null).catch(() => null)
    : null;
  const suggested = Math.max(1, Math.round((p.low !== null ? p.low : p.price * 0.7) * 100) / 100);
  const curSym = cur === 'EUR' ? '€' : cur === 'CHF' ? 'CHF' : '$';
  const targetHtml = d.mark?.wishlist
    ? `<div class="target-box" style="margin-top:.85rem;padding-top:.75rem;border-top:1px solid rgba(255,255,255,.1)">
        <label class="small muted" for="price-target-input">Me prévenir sous (${esc(curSym)})</label>
        <div style="display:flex;gap:.4rem;margin-top:.3rem">
          <input id="price-target-input" type="number" step="0.5" min="0.01" class="input" style="max-width:110px" value="${targetData ? esc(targetData.target) : ''}" placeholder="${esc(suggested)}">
          <button type="button" class="btn btn-ghost" data-target-save>${targetData ? 'Modifier' : 'Suivre'}</button>
          ${targetData ? '<button type="button" class="btn btn-ghost" data-target-del title="Supprimer le prix cible">×</button>' : ''}
        </div>
      </div>`
    : '';
  box.innerHTML = `<h2 class="h-small">Prix sur PC</h2>
    <p class="buy-best"><b>${fmt(p.price)}</b>${p.savings >= 5 ? `<s>${fmt(p.retail)}</s><span class="price-cut">-${p.savings} %</span>` : ''}</p>
    ${link(p, `${icon('price')}<span>Voir chez ${esc(p.store)}</span>`, 'btn btn-lamp btn-block')}
    ${p.low !== null ? `<p class="small muted">${lowest ? "C'est son prix le plus bas connu." : `Prix le plus bas connu : ${fmt(p.low)}.`}</p>` : ''}
    ${p.deals.length > 1 ? `<ul class="buy-more">${p.deals.slice(1).map((o) => `<li>${link(o, `<span>${esc(o.store)}</span><b>${fmt(o.price)}</b>`)}</li>`).join('')}</ul>` : ''}
    ${targetHtml}
    <p class="small muted">${approx ? 'Prix converti automatiquement. ' : ''}D'après <a href="https://www.cheapshark.com" target="_blank" rel="noopener">CheapShark</a>.</p>`;
  $('[data-target-save]', box)?.addEventListener('click', async () => {
    const val = Number($('#price-target-input', box).value);
    if (!Number.isFinite(val) || val <= 0) return toastError('Indique un montant valide.');
    try {
      await api.put(`/me/targets/${d.id}`, { target: val, currency: cur });
      toast(`Prix cible enregistré (${money(val, cur)}).`);
      loadBuy(box, d);
    } catch (err) {
      toastError(err);
    }
  });
  $('[data-target-del]', box)?.addEventListener('click', async () => {
    try {
      await api.del(`/me/targets/${d.id}`);
      toast('Prix cible retiré.');
      loadBuy(box, d);
    } catch (err) {
      toastError(err);
    }
  });
}

function affinityText(a) {
  if (a >= 45) return 'Très fort';
  if (a >= 20) return 'Bon';
  if (a > -10) return 'Neutre';
  if (a > -35) return 'Plutôt faible';
  return 'Faible';
}
