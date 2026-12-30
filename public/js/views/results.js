import { api, ApiError } from '../api.js';
import { state, go, replaceHash, markFor } from '../state.js';
import { esc, img, icon, $, $$, metaHtml, press, nf, fadeIn } from '../ui.js';
import { cfg } from '../config.js';
import { marks, meter, ambient, gameHref, openShare, loadPrices, priceTag, remember } from '../components.js';
import { warmImage } from '../prefetch.js';
import { startSearch } from './home.js';

const STEPS = [
  ['understand', 'Je lis ta demande'],
  ['gather', 'Je fouille la base RAWG'],
  ['verify', 'Je vérifie chaque fiche'],
  ['curate', "Je choisis et j'explique"],
];

let offMark = null;

export async function render(el, id) {
  let alive = true;
  let controller = null;
  if (id) {
    el.innerHTML = '<div class="res"><div class="res-loading" aria-busy="true"></div></div>';
    try {
      const search = await api.get(`/search/${id}`);
      if (alive) paint(el, search);
    } catch (err) {
      el.innerHTML = `<div class="empty"><h1>Recherche introuvable</h1><p>${esc(err.message)}</p><a class="btn" href="#/">Faire une nouvelle recherche</a></div>`;
    }
    return () => {
      alive = false;
      offMark?.();
    };
  }

  const req = state.pending;
  state.pending = null;
  if (!req) {
    replaceHash('#/', { route: true });
    return;
  }
  controller = new AbortController();
  el.innerHTML = `<div class="res">
      <header class="res-head">
        <ol class="thread">${(req.thread || []).map((t) => `<li><q>${esc(t)}</q></li>`).join('')}${req.mode !== 'more' ? `<li class="now"><q>${esc(req.prompt)}</q></li>` : ''}</ol>
        <p class="res-summary" hidden></p>
        <ul class="chips" hidden></ul>
      </header>
      ${leader()}
      <div class="res-warn" hidden></div>
    </div>`;
  const setStep = (step) => {
    const idx = STEPS.findIndex(([k]) => k === step);
    $$('.leader-steps li', el).forEach((li, i) => {
      li.classList.toggle('done', i < idx);
      li.classList.toggle('active', i === idx);
    });
    const num = $('.leader-num', el);
    if (num) num.textContent = String(STEPS.length - idx);
    const detail = $('.leader-detail', el);
    if (detail && step !== 'gather') detail.textContent = '';
  };
  let finished = false;
  (async () => {
    try {
      await api.stream(
        '/search',
        { prompt: req.prompt, parent: req.parent, mode: req.mode, companions: req.companions },
        (ev) => {
          if (!alive) return;
          if (ev.type === 'step') setStep(ev.step);
          else if (ev.type === 'intent') {
            const s = $('.res-summary', el);
            s.textContent = ev.intent.summary;
            s.hidden = !ev.intent.summary;
            const chips = $('.chips', el);
            chips.innerHTML = ev.chips.map((c) => `<li class="chip chip-static chip-${c.kind}">${esc(c.label)}</li>`).join('');
            chips.hidden = !ev.chips.length;
          } else if (ev.type === 'gathered') {
            $('.leader-detail', el).textContent = `${nf(ev.count)} jeux trouvés${ev.aiProposed ? `, dont ${ev.aiVerified} des ${ev.aiProposed} idées de l'IA, vérifiées sur RAWG` : ''}.`;
          } else if (ev.type === 'progress' && ev.step === 'verify') {
            $('.leader-detail', el).textContent = `${ev.done} fiches complètes lues sur ${ev.total}.`;
          } else if (ev.type === 'preview') {
            // Pendant que l'IA choisit, les images des meilleurs candidats arrivent dans le cache.
            ev.images.forEach((p) => warmImage(p, 'card'));
          } else if (ev.type === 'warning') {
            const w = $('.res-warn', el);
            w.textContent = ev.message;
            w.hidden = false;
          } else if (ev.type === 'done') {
            finished = true;
            state.me = ev.me;
            replaceHash(`#/r/${ev.search.id}`);
            paint(el, ev.search, { fresh: true });
          } else if (ev.type === 'error') {
            finished = true;
            throw new ApiError(ev.status, ev.message);
          }
        },
        controller.signal
      );
      if (alive && !finished) throw new ApiError(0, 'La connexion a été interrompue avant la fin de la recherche.');
    } catch (err) {
      if (err.name === 'AbortError' || !alive) return;
      $('.leader', el)?.remove();
      const canEdit = req.mode !== 'more' && Boolean(req.prompt);
      el.querySelector('.res').insertAdjacentHTML(
        'beforeend',
        `<div class="empty"><h2>La recherche n'a pas abouti</h2><p>${esc(err.message)}</p><div class="form-actions"><button class="btn btn-lamp" type="button" data-retry>Réessayer</button>${canEdit ? '<button class="btn btn-ghost" type="button" data-edit-prompt>Modifier ma demande</button>' : ''}</div></div>`
      );
      $('[data-retry]', el).addEventListener('click', () => startSearch(req));
      $('[data-edit-prompt]', el)?.addEventListener('click', () => {
        state.draftPrompt = req.prompt;
        go('#/');
      });
    }
  })();
  return () => {
    alive = false;
    controller?.abort();
    offMark?.();
  };
}

function leader() {
  return `<div class="leader" role="status" aria-live="polite">
    <div class="leader-dial" aria-hidden="true"><span class="leader-sweep"></span><span class="leader-cross"></span><span class="leader-num">4</span></div>
    <div>
      <ol class="leader-steps">${STEPS.map(([k, label]) => `<li data-step="${k}">${icon('check')}<span>${label}</span></li>`).join('')}</ol>
      <p class="leader-detail"></p>
    </div>
  </div>`;
}

function pick(it, i) {
  remember(it);
  const feature = i === 0 && it.image;
  const studio = it.developers?.map((d) => d.name).join(', ');
  return `<article class="pick${feature ? ' pick-feature' : ''}" data-ref="${esc(it.ref)}" data-art="${esc(it.image || '')}" style="--i:${i}">
    <a class="pick-art${it.image ? ' blurup' : ''}" ${it.image ? `style="--ph:url('${img(it.image, feature ? 'card' : 'thumb')}')"` : ''} href="${gameHref(it)}" data-poster tabindex="-1" aria-hidden="true">${it.image ? `<img data-fade src="${img(it.image, feature ? 'wide' : 'card')}" alt="" loading="${i < 3 ? 'eager' : 'lazy'}"${i === 0 ? ' fetchpriority="high"' : ''}>` : ''}</a>
    <div class="pick-body">
      <div class="pick-head">
        ${it.hook ? `<p class="pick-hook">${esc(it.hook)}</p>` : ''}
        <h2 class="pick-title"><a href="${gameHref(it)}">${esc(it.title)}</a></h2>
        <p class="meta">${metaHtml(it)}${studio ? `<span>${esc(studio)}</span>` : ''}${press(it.metacritic)}</p>
      </div>
      ${it.pitch ? `<p class="pick-pitch">${esc(it.pitch)}</p>` : ''}
      <div class="pick-foot">
        ${meter(it.score, 'Correspondance avec ta demande')}
        ${cfg('features.enablePrices') !== false && it.platforms.includes(4) ? `<a class="price" href="${gameHref(it)}" data-price="${esc(it.ref)}" title="Meilleur prix sur PC">${priceTag(it.price)}</a>` : ''}
        ${marks(it, { variant: 'compact' })}
      </div>
    </div>
  </article>`;
}

const NOTES = {
  quota: "Tu as utilisé tes recherches IA du jour : celle-ci a été faite en mode simple, sans IA.",
  budget: "Le budget IA de l'instance est atteint pour ce mois : recherche faite en mode simple.",
};

/** Bilan, une fois les jeux essayés : la recherche avait-elle vu juste ? */
function verdict(items) {
  const rated = items.map((i) => markFor(i)).filter((m) => m && (m.played || m.rating !== null));
  if (!rated.length) return '';
  const notes = rated.map((m) => m.rating).filter(Boolean);
  const avg = notes.length ? Math.round((notes.reduce((a, b) => a + b, 0) / notes.length) * 10) / 10 : null;
  return `Tu as joué à ${rated.length} de ces jeux${avg ? `, note moyenne ${String(avg).replace('.', ',')}/10` : ''}.`;
}

function paint(el, s, { fresh = false } = {}) {
  for (const it of s.items) state.pitches.set(it.ref, { pitch: it.pitch, hook: it.hook, score: it.score });
  const canEditChips = !!s.engine;
  const last = s.thread.length - 1;
  el.innerHTML = `<div class="res${fresh ? ' fresh' : ''}">
    <header class="res-head">
      <h1 class="sr">Résultats de la recherche</h1>
      <ol class="thread">${s.thread.map((t, i) => `<li class="${i === last ? 'now' : ''}">${i === last ? `<q>${esc(t.prompt)}</q>` : `<a href="#/r/${esc(t.id)}"><q>${esc(t.prompt)}</q></a>`}</li>`).join('')}</ol>
      ${s.intent.summary ? `<p class="res-summary">${esc(s.intent.summary)}</p>` : ''}
      ${s.chips.length ? `<ul class="chips" aria-label="Critères compris">${s.chips.map((c) => `<li class="chip chip-static chip-${c.kind}">${esc(c.label)}${canEditChips ? `<button type="button" class="chip-x" data-drop="${esc(c.label)}" aria-label="Retirer le critère ${esc(c.label)}">${icon('x')}</button>` : ''}</li>`).join('')}</ul>` : ''}
    </header>
    ${s.group?.length ? `<p class="res-summary">Choisi pour toi et ${esc(s.group.map((g) => g.name).join(', '))}.</p>` : ''}
    <div class="res-tools"><p class="res-verdict" data-verdict>${esc(verdict(s.items))}</p><button type="button" class="btn btn-ghost btn-sm" data-share>${icon('share')}<span>Partager</span></button></div>
    ${s.notes.filter((n) => NOTES[n]).map((n) => `<p class="res-warn">${NOTES[n]}</p>`).join('')}
    ${s.intro ? `<p class="res-intro">${esc(s.intro)}</p>` : ''}
    ${
      s.items.length
        ? `<div class="res-list">${s.items.map(pick).join('')}</div>`
        : `<div class="empty"><h2>Aucun jeu ne passe tous les critères</h2><p>Essaie d'assouplir une contrainte (la durée, la machine ou le prix), ou décris ton envie autrement.</p></div>`
    }
    <form class="refine" autocomplete="off">
      <label for="refine" class="refine-label">Pas tout à fait ça ? Précise.</label>
      <div class="refine-box">
        <input id="refine" name="refine" required minlength="2" maxlength="400" placeholder="Plus court, sans combat, jouable à deux, plus récent…">
        <button class="btn btn-lamp" type="submit">${icon('send')}<span>Affiner</span></button>
      </div>
      <div class="refine-chips">
        ${s.followups.map((f) => `<button type="button" class="chip" data-follow="${esc(f)}">${esc(f)}</button>`).join('')}
        <button type="button" class="chip chip-lamp" data-more>${icon('refresh')}Autres idées</button>
      </div>
    </form>
    ${footer(s)}
    ${rejectedPanel(s)}
  </div>`;

  const first = s.items.find((i) => i.image);
  if (first) ambient(first.image);
  fadeIn(el);
  loadPrices(el);
  // Survoler ou parcourir un jeu au clavier éclaire la page à ses couleurs.
  for (const card of $$('.pick', el)) {
    const light = () => card.dataset.art && ambient(card.dataset.art);
    card.addEventListener('pointerenter', light);
    card.addEventListener('focusin', light);
  }
  el.addEventListener('click', (e) => {
    const f = e.target.closest('[data-follow]');
    if (f) refine(s, f.dataset.follow);
    const d = e.target.closest('[data-drop]');
    if (d) refine(s, `Retire ce critère : ${d.dataset.drop}`);
    if (e.target.closest('[data-share]')) {
      if (navigator.share) {
        api.post('/shares', { kind: 'search', target: s.id }).then(({ token }) => {
          const url = `${location.origin}${location.pathname.replace(/\/+$/, '')}/s/${token}`;
          navigator.share({ title: s.prompt, url }).catch(() => {});
        }).catch(() => openShare('search', s.id));
      } else {
        openShare('search', s.id);
      }
    }
    const relax = e.target.closest('[data-relax]');
    if (relax) {
      const reason = relax.dataset.relax;
      if (reason === 'played') refine(s, 'Inclus aussi les jeux auxquels j’ai déjà joué');
      if (reason === 'platform') refine(s, 'Toutes les plateformes');
    }
    if (e.target.closest('[data-more]')) startSearch({ mode: 'more', parent: s.id, prompt: '', thread: s.thread.map((t) => t.prompt) });
  });
  // Le bilan suit les avis donnés depuis cette page.
  const onMark = () => {
    const v = $('[data-verdict]', el);
    if (v) v.textContent = verdict(s.items);
  };
  offMark?.();
  window.addEventListener('gf:mark', onMark);
  offMark = () => window.removeEventListener('gf:mark', onMark);
  $('.refine', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.refine;
    const v = input.value.trim();
    if (v.length < 2) {
      input.focus();
      input.classList.add('shake');
      setTimeout(() => input.classList.remove('shake'), 500);
      return;
    }
    refine(s, v);
  });
}

function refine(s, prompt) {
  startSearch({ mode: 'refine', parent: s.id, prompt, thread: s.thread.map((t) => t.prompt) });
}

function rejectedPanel(s) {
  if (cfg('behavior.showRejected') === false) return '';
  const r = s.rejected;
  if (!r || (!r.items?.length && !r.protectedCount)) return '';
  const hasPlayed = r.items?.some((x) => x.reason === 'played');
  const hasPlatform = r.items?.some((x) => x.reason === 'platform');
  const itemsHtml = (r.items || [])
    .map((x) => `<li><b>${esc(x.title)}</b> <span class="muted">— ${esc(x.label || x.reason)}</span></li>`)
    .join('');
  return `<details class="rejected-panel" style="margin-top:1.5rem;opacity:.85">
    <summary class="small muted" style="cursor:pointer">Ce que j'ai écarté (${(r.items || []).length}${r.protectedCount ? ` + ${r.protectedCount} masqués` : ''})</summary>
    <div style="margin-top:.75rem;padding:.75rem 1rem;border-radius:10px;background:rgba(255,255,255,.04)">
      ${r.protectedCount ? `<p class="small muted">${r.protectedCount} jeu${r.protectedCount > 1 ? 'x ont' : ' a'} été masqué${r.protectedCount > 1 ? 's' : ''} par tes limites d'âge ou ton contrôle parental.</p>` : ''}
      ${itemsHtml ? `<ul class="small" style="margin:.5rem 0;padding-left:1.2rem">${itemsHtml}</ul>` : ''}
      <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem">
        ${hasPlayed ? '<button type="button" class="btn btn-ghost btn-sm" data-relax="played">Montrer aussi les jeux déjà joués</button>' : ''}
        ${hasPlatform ? '<button type="button" class="btn btn-ghost btn-sm" data-relax="platform">Montrer aussi les autres machines</button>' : ''}
      </div>
    </div>
  </details>`;
}

function footer(s) {
  const st = s.stats;
  const bits = [];
  if (st) bits.push(`${nf(st.pool)} jeux examinés`);
  if (st?.ai?.proposed) bits.push(`${st.ai.verified} des ${st.ai.proposed} jeux proposés par l'IA existent bien sur RAWG`);
  bits.push(s.engine ? `Choix et arguments : ${s.engine}` : 'Mode simple, sans IA : classement calculé');
  return `<p class="res-foot">${bits.map(esc).join('<br>')}</p>`;
}

