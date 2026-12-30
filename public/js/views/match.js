// Match à plusieurs : chacun trie les mêmes jeux de son côté ; ceux que tout le monde veut apparaissent.
import { api } from '../api.js';
import { esc, img, icon, $, metaHtml, toastError } from '../ui.js';
import { ambient, gameHref } from '../components.js';

export async function render(el, id) {
  let alive = true;
  let data = await api.get(`/match/${id}`);
  let shown = null;
  let editingRef = null;
  let voting = false;
  let version = 0;
  const votedOrder = data.items.filter((i) => i.ref in data.mine).map((i) => i.ref);
  el.innerHTML = `<div class="page narrow match">
    <h1 class="h-page">Le match</h1>
    <p class="muted" data-members></p>
    <div data-winners aria-live="polite"></div>
    <div data-card></div>
  </div>`;

  function paint() {
    $('[data-members]', el).textContent = data.members.map((m) => `${m.you ? 'Toi' : m.name} : ${m.done} sur ${data.items.length}`).join(' · ');
    $('[data-winners]', el).innerHTML = data.matches.length
      ? `<section class="match-winners"><h2>Vous êtes d'accord</h2><ul>${data.matches.map((t) => `<li><a href="${gameHref(t)}">${t.image ? `<img src="${img(t.image, 'thumb')}" alt="">` : ''}<b>${esc(t.title)}</b></a></li>`).join('')}</ul></section>`
      : '';
    const next = editingRef ? data.items.find((i) => i.ref === editingRef) : data.items.find((i) => !(i.ref in data.mine));
    const prevRef = votedOrder.filter((r) => r !== next?.ref).at(-1) || null;
    // La carte en cours n'est pas redessinée pendant que les autres votent.
    if (next && next.ref === shown) return;
    shown = next?.ref || '';
    const box = $('[data-card]', el);
    const backBtn = prevRef ? `<button type="button" class="link small" data-prev="${esc(prevRef)}">${icon('back')}<span>Revenir au jeu précédent</span></button>` : '';
    if (!next) {
      box.innerHTML = `<div class="empty"><h2>Tu as tout trié</h2><p>${data.matches.length ? 'Vos jeux communs sont au-dessus.' : "Pas encore de jeu commun : cette page se met à jour quand les autres votent."}</p><div class="form-actions"><a class="btn" href="#/jouer">Retour</a>${backBtn}</div></div>`;
      return;
    }
    const currentVote = next.ref in data.mine ? data.mine[next.ref] : null;
    box.innerHTML = `<article class="match-card">
      ${next.image ? `<img src="${img(next.image, 'card')}" alt="">` : ''}
      <h2>${esc(next.title)}</h2>
      <p class="meta">${metaHtml(next)}</p>
      ${next.overview ? `<p class="muted small clip" lang="en">${esc(next.overview)}</p>` : ''}
      ${currentVote !== null ? `<p class="muted small">Ton choix actuel : ${currentVote ? 'Ça me dit' : 'Non'}</p>` : ''}
      <div class="match-buttons">
        <button type="button" class="btn btn-ghost" data-vote="no" data-ref="${esc(next.ref)}" aria-pressed="${currentVote === false}">${icon('x')}<span>Non</span></button>
        <button type="button" class="btn btn-lamp" data-vote="yes" data-ref="${esc(next.ref)}" aria-pressed="${currentVote === true}">${icon('heart')}<span>Ça me dit</span></button>
      </div>
      ${backBtn ? `<p class="match-prev">${backBtn}</p>` : ''}
    </article>`;
    if (next.image) ambient(next.image);
  }

  el.addEventListener('click', async (e) => {
    const prev = e.target.closest('[data-prev]');
    if (prev && !voting) {
      editingRef = prev.dataset.prev;
      shown = null;
      paint();
      return;
    }
    const b = e.target.closest('[data-vote]');
    if (!b || voting) return;
    voting = true;
    const ref = b.dataset.ref;
    const buttons = el.querySelectorAll('[data-vote]');
    for (const btn of buttons) btn.disabled = true;
    version++;
    try {
      const nextData = await api.post(`/match/${id}/vote`, { ref, yes: b.dataset.vote === 'yes' });
      version++;
      data = nextData;
      if (!votedOrder.includes(ref)) votedOrder.push(ref);
      editingRef = null;
      shown = null;
      if (alive) paint();
    } catch (err) {
      for (const btn of buttons) btn.disabled = false;
      toastError(err);
    } finally {
      voting = false;
    }
  });

  paint();
  const timer = setInterval(async () => {
    if (document.hidden || voting) return;
    const seq = version;
    try {
      const fresh = await api.get(`/match/${id}`);
      if (!alive || voting || seq !== version) return;
      data = fresh;
      paint();
    } catch {}
  }, 4000);
  return () => {
    alive = false;
    clearInterval(timer);
  };
}
