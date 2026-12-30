import { api } from '../api.js';
import { state, go } from '../state.js';
import { cfg } from '../config.js';
import { esc, img, icon, $, metaHtml, press, timeAgo, toast, toastError } from '../ui.js';
import { loadMembers, companionPicker, bindCompanions, chosen } from '../people.js';
import { row, bindRows, ambient, gameHref, marks } from '../components.js';

const PLACEHOLDERS = [
  'Un jeu d’exploration calme, avec une belle histoire, à finir en une dizaine d’heures…',
  'Un RPG au tour par tour avec un univers original, pas trop long…',
  'Un jeu coopératif pour deux débutants, sur Switch…',
  'Comme Hollow Knight, mais un peu moins punitif…',
  'Un jeu de gestion reposant, à moins de 20 $…',
];

const MOODS = [
  ['Une pépite méconnue', 'Une pépite méconnue, très bien notée mais que peu de gens ont jouée'],
  ['Pour décompresser', 'Un jeu relaxant et joli, sans pression ni combat'],
  ['Pour frissonner', 'Un jeu d’horreur à l’atmosphère pesante'],
  ['Une grande histoire', 'Un jeu avec une belle histoire émouvante et des personnages marquants'],
  ['Un vrai défi', 'Un jeu exigeant, où chaque victoire se mérite'],
  ['À deux sur le canapé', 'Un jeu coopératif à deux sur le même écran'],
  ['Fini en un week-end', 'Un jeu marquant qui se termine en moins de 8 heures'],
];

export function startSearch(req) {
  state.pending = req;
  go('#/r/en-cours');
}

export async function render(el) {
  const me = state.me;
  const first = (me.user.name || '').split(' ')[0];
  const titleSuffix = cfg('content.homeTitleSuffix') || 'à quoi on joue ?';
  const placeholder = cfg('content.searchPlaceholder') || PLACEHOLDERS[0];
  const maxLen = Number(cfg('behavior.maxPromptLength')) || 600;
  const minLen = Number(cfg('behavior.minPromptLength')) || 2;
  const customMoods = Array.isArray(cfg('content.moodSuggestions')) ? cfg('content.moodSuggestions').filter(Boolean) : [];
  const moodsList = customMoods.length ? customMoods.map((label) => [label, label]) : MOODS;
  el.innerHTML = `
    <section class="stage">
      <div class="stage-art" aria-hidden="true"></div>
      <form class="ask" id="ask">
        <h1 class="ask-title">${first ? `${esc(first)},<br>${esc(titleSuffix)}` : esc(titleSuffix.charAt(0).toUpperCase() + titleSuffix.slice(1))}</h1>
        <div class="ask-box">
          <label class="sr" for="prompt">Décris ce à quoi tu as envie de jouer</label>
          <textarea id="prompt" name="prompt" rows="3" maxlength="${maxLen}" placeholder="${esc(placeholder)}"></textarea>
          <div class="ask-bar">
            <button type="button" class="btn btn-quiet" data-surprise>${icon('dice')}<span>Surprends-moi</span></button>
            <button class="btn btn-lamp" type="submit">${icon('search')}<span>Trouver</span></button>
          </div>
        </div>
        <div class="moods" aria-label="Idées de départ">
          ${moodsList.map(([label, text]) => `<button type="button" class="chip" data-mood="${esc(text)}">${esc(label)}</button>`).join('')}
        </div>
        <div data-who-box></div>
        <p class="ask-status">${aiStatus(me)}</p>
      </form>
      <div class="feature" hidden></div>
    </section>
    ${!me.instance.rawg ? noRawg(me) : ''}
    <div class="home-extra"></div>
    <div class="rows" aria-busy="true">${skeletonRows()}</div>`;

  const form = $('#ask', el);
  const prompt = $('#prompt', el);
  if (state.draftPrompt) {
    prompt.value = state.draftPrompt;
    state.draftPrompt = '';
    prompt.setSelectionRange(prompt.value.length, prompt.value.length);
  }
  let members = [];
  bindCompanions(form);
  loadMembers().then((r) => {
    members = r.members;
    $('[data-who-box]', el).innerHTML = companionPicker(members);
  });
  const submit = () => {
    const text = prompt.value.trim();
    if (text.length < minLen) {
      prompt.focus();
      prompt.classList.add('shake');
      setTimeout(() => prompt.classList.remove('shake'), 500);
      return;
    }
    startSearch({ prompt: text, mode: 'new', companions: chosen(members) });
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });
  prompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  });
  el.querySelectorAll('[data-mood]').forEach((b) =>
    b.addEventListener('click', () => {
      prompt.value = b.dataset.mood;
      prompt.focus();
      prompt.setSelectionRange(prompt.value.length, prompt.value.length);
    })
  );
  $('[data-surprise]', el).addEventListener('click', () =>
    startSearch({ prompt: "Surprends-moi : un jeu que je n'aurais pas trouvé tout seul, qui colle à mes goûts sans ressembler à ce que j'ai déjà joué", mode: 'new', companions: chosen(members) })
  );
  let ph = 0;
  const phTimer = setInterval(() => {
    if (document.activeElement === prompt || prompt.value) return;
    ph = (ph + 1) % PLACEHOLDERS.length;
    prompt.placeholder = PLACEHOLDERS[ph];
  }, 6000);
  if (matchMedia('(min-width: 800px)').matches) prompt.focus();
  bindRows(el);

  if (!me.instance.rawg) {
    $('.rows', el).remove();
    return () => clearInterval(phTimer);
  }
  loadHome(el).catch((err) => {
    $('.rows', el).innerHTML = `<p class="empty-inline">${esc(err.message)}</p>`;
  });
  loadExtras(el).catch(() => {});
  return () => clearInterval(phTimer);
}

function aiStatus(me) {
  if (!me.ai.available) {
    if (me.ai.reason === 'quota' && !me.user.guest) return `Tu as utilisé tes ${me.ai.quota?.limit ?? ''} recherches IA du jour : la recherche continue en mode simple (sans IA) jusqu'à demain.`;
    if (me.ai.reason === 'own_key') return 'La recherche fonctionne en mode simple (sans IA). Pour utiliser l’IA, <a href="#/reglages">ajoute ta propre clé</a>.';
    if (me.ai.reason === 'budget') return "Le budget IA de l'instance est atteint pour ce mois : la recherche fonctionne en mode simple (sans IA).";
    if (me.ai.reason === 'demo') return 'Pendant l’essai, la recherche fonctionne en mode simple (sans IA) : elle comprend les genres, les thèmes et les machines. <button type="button" class="link" data-convert>Crée un compte</button> pour garder ton profil.';
    if (me.user.guest && me.ai.reason === 'quota') return `Tu as utilisé tes ${me.ai.quota?.limit ?? ''} recherches IA de l'essai : la recherche continue en mode simple (sans IA). <button type="button" class="link" data-convert>Crée un compte</button> pour en avoir davantage.`;
    return me.user.role === 'admin'
      ? `Aucun moteur IA n'est branché : la recherche comprend les genres, les thèmes et les machines, mais pas les nuances. <a href="#/admin">Brancher un moteur</a>`
      : "Aucun moteur IA n'est branché sur cette instance : la recherche comprend les genres, les thèmes et les machines, mais pas les nuances.";
  }
  if (me.ai.quota) {
    const left = Math.max(0, me.ai.quota.limit - me.ai.quota.used);
    return `${left} recherche${left > 1 ? 's' : ''} IA restante${left > 1 ? 's' : ''} aujourd'hui.`;
  }
  return '';
}

function noRawg(me) {
  return `<section class="callout">
    <h2>La base de jeux n'est pas encore branchée</h2>
    <p>${me.user.role === 'admin' ? "Saisis une clé RAWG (gratuite) dans l'administration pour afficher les jeux, leurs images et leurs captures." : "Un administrateur doit saisir une clé RAWG pour que l'instance affiche les jeux."}</p>
    ${me.user.role === 'admin' ? '<a class="btn btn-lamp" href="#/admin">Ouvrir l\'administration</a>' : ''}
  </section>`;
}

const skeletonRows = () =>
  [0, 1].map(() => `<section class="row skeleton"><header class="row-head"><h2>&nbsp;</h2></header><div class="row-track">${'<span class="poster"><span class="poster-frame"></span></span>'.repeat(8)}</div></section>`).join('');

/**
 * L'accueil se construit au fil de l'eau : chaque rangée s'affiche dès que le serveur l'envoie
 * (à sa place, d'après son rang), sans attendre la plus lente. Les images, elles, se chargent
 * d'elles-mêmes à l'approche de l'écran.
 */
async function loadHome(el) {
  const rows = $('.rows', el);
  const alive = () => rows.isConnected;
  const place = (order, html) => {
    if (!alive() || !html) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const node = tpl.content.firstElementChild;
    node.dataset.order = order;
    const sorted = [...rows.querySelectorAll(':scope > .row[data-order]')];
    rows.insertBefore(node, sorted.find((r) => Number(r.dataset.order) > order) || rows.querySelector(':scope > .skeleton'));
  };
  const finish = () => {
    if (!alive()) return;
    rows.removeAttribute('aria-busy');
    rows.querySelectorAll(':scope > .skeleton').forEach((n) => n.remove());
  };
  let error = null;
  if (cfg('features.enablePrices') !== false) {
    // Les bonnes affaires arrivent quand elles arrivent : CheapShark est plus lent, rien ne l'attend.
    api
      .get('/deals')
      .then(({ items }) => items.length && place(2.5, row({ id: 'deals', title: 'Bonnes affaires', hint: 'Des jeux bien notés, en promo sur PC', items: items.slice(0, 20) })))
      .catch(() => {});
  }
  await api.stream(
    '/home/stream',
    undefined,
    (e) => {
      if (!alive()) return;
      if (e.type === 'row') place(e.order, row(e.row));
      else if (e.type === 'hero') paintFeature(el, e.hero);
      else if (e.type === 'meta') {
        const threshold = Number(cfg('behavior.profileNudgeThreshold')) || 5;
        const rated = Number(e.profile?.rated) || 0;
        const extra = $('.home-extra', el);
        if (extra && rated < threshold) {
          // Ajout sans écraser : les dernières recherches ont pu arriver avant.
          extra.insertAdjacentHTML('afterbegin', `<div class="nudge-banner" style="margin:1rem 0;padding:.75rem 1rem;border-radius:12px;background:rgba(255,255,255,.06);display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap">
            <span class="small">${rated === 0 ? 'Note quelques jeux pour des recommandations sur mesure.' : `Tu as noté ${rated}/${threshold} jeux : encore ${threshold - rated} pour affiner tes suggestions.`}</span>
            <a href="#/calibrer" class="btn btn-ghost btn-sm">Affiner mes goûts</a>
          </div>`);
        }
        paintStalled(el, e.stalled || []);
      }
      else if (e.type === 'error') error = e;
    }
  );
  finish();
  if (error && alive() && !rows.querySelector('.row')) rows.innerHTML = `<p class="empty-inline">${esc(error.message)}</p>`;
  else if (alive() && !rows.querySelector('.row')) rows.innerHTML = '<p class="empty-inline">Rien à afficher pour le moment.</p>';
}

function paintFeature(el, h) {
  const art = $('.stage-art', el);
  const box = $('.feature', el);
  if (!art || !box) return;
  const bg = img(h.image, 'wide');
  if (bg) {
    const pre = new Image();
    pre.onload = () => {
      art.style.backgroundImage = `url("${bg}")`;
      art.classList.add('on');
    };
    pre.src = bg;
  }
  ambient(h.image);
  box.innerHTML = `
    <p class="feature-why">${h.reason === 'forYou' ? 'À essayer, d’après tes goûts' : 'En ce moment'}</p>
    <p class="feature-title">${esc(h.title)}</p>
    <p class="meta">${metaHtml(h)}${press(h.metacritic)}</p>
    <div class="feature-actions">
      <a class="btn btn-glass" href="${gameHref(h)}">Voir la fiche</a>
      ${marks(h, { set: ['wishlist', 'played'], variant: 'compact' })}
    </div>`;
  box.hidden = false;
}

const STALLED = [['playing', 'Toujours en cours'], ['done', 'Terminé'], ['paused', 'En pause'], ['dropped', 'Abandonné']];

/** Parties sans nouvelles depuis dix jours : on demande où elles en sont. */
function paintStalled(el, items) {
  const box = $('.home-extra', el);
  if (!box || !items.length) return;
  box.insertAdjacentHTML(
    'afterbegin',
    items
      .map(
        (t) => `<div class="ask-after" data-after="${t.id}">${t.image ? `<img src="${img(t.image, 'thumb')}" alt="">` : ''}
      <div><b>« ${esc(t.title)} », tu en es où ?</b><small class="muted">Dernière nouvelle ${esc(timeAgo(t.since))}</small><div class="ask-after-actions">
        ${STALLED.map(([k, l]) => `<button type="button" class="chip" data-answer="${k}">${l}</button>`).join('')}
      </div></div></div>`
      )
      .join('')
  );
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-answer]');
    if (!b) return;
    const card = b.closest('[data-after]');
    b.disabled = true;
    try {
      await api.put(`/progress/${card.dataset.after}`, { state: b.dataset.answer });
      card.remove();
      toast(b.dataset.answer === 'done' ? 'Bravo ! Ton avis nous aidera à trouver le suivant.' : 'Noté, merci.', b.dataset.answer === 'done' ? { action: 'Donner mon avis', onAction: () => go(`#/j/${card.dataset.after}`) } : {});
    } catch (err) {
      b.disabled = false;
      toastError(err);
    }
  });
}

async function loadExtras(el) {
  // Compteurs frais : les avis donnés ailleurs (tri, fiches) comptent tout de suite.
  const me = await api.get('/auth/me').catch(() => state.me);
  state.me = me;
  const box = $('.home-extra', el);
  const parts = [];
  if (me.counts.rated < 5) {
    // Rien de connu : les premiers pas ; quelques avis déjà : la pile à trier pour compléter.
    const fresh = !me.counts.rated && !me.user.prefs.themes.length && !me.user.prefs.genres.length;
    parts.push(`<a class="nudge" href="${fresh ? '#/bienvenue' : '#/calibrer'}">
      <span class="nudge-stack" aria-hidden="true">${icon('cards')}</span>
      <span><b>${fresh ? 'Dis-nous à quoi tu aimes jouer' : 'Donne ton avis sur quelques jeux connus'}</b><small>Une minute suffit : tes suggestions viseront beaucoup plus juste.</small></span>
      ${icon('right')}</a>`);
  }
  const { searches } = await api.get('/search').catch(() => ({ searches: [] }));
  if (searches.length) {
    parts.push(`<div class="recent"><h2>Tes dernières recherches</h2><ul>${searches
      .slice(0, 4)
      .map((s) => `<li><a href="#/r/${esc(s.id)}"><span class="recent-arts">${s.images.slice(0, 2).map((p) => `<img src="${img(p, 'thumb')}" alt="" loading="lazy">`).join('')}</span><span class="recent-q">${esc(s.prompt)}</span></a></li>`)
      .join('')}</ul></div>`);
  }
  box?.insertAdjacentHTML('beforeend', parts.join(''));
}
