// Noter un jeu de 1 à 10 avec un curseur : dans la fiche, en petite fenêtre depuis une vignette, et pour les premiers pas.
import { api } from './api.js';
import { state, setMark, markFor } from './state.js';
import { esc, icon, toast, toastError, $, $$ } from './ui.js';
import { band, ratingWord, MAX } from './score.js';

const handlers = new WeakMap(); // .rate → { save(value), clear() } ; sans gestionnaire : enregistrement sur le compte

/** Le curseur. value null : pas encore noté (le curseur attend au milieu, estompé). */
export function rateControl({ value = null, ref = '', id = '', label = 'Ta note', clear = 'Retirer ma note' } = {}) {
  const v = value || 5;
  return `<div class="rate${value ? '' : ' rate-empty'}" data-rate="${esc(ref)}" data-id="${esc(id)}" data-band="${band(value) || ''}" style="--v:${v}">
    <div class="rate-head"><span class="rate-label">${esc(label)}</span><output class="rate-out" aria-hidden="true">${outHtml(value)}</output></div>
    <input type="range" min="1" max="${MAX}" step="1" value="${v}" aria-label="${esc(label)}, sur 10" aria-valuetext="${esc(valueText(value))}">
    <div class="rate-scale" aria-hidden="true"><span>1</span><span>5</span><span>10</span></div>
    <button type="button" class="link rate-clear" ${value ? '' : 'hidden'}>${esc(clear)}</button>
  </div>`;
}

const outHtml = (v) => (v ? `<b>${v}</b><small>/10</small><span>${esc(ratingWord(v))}</span>` : '<span>Glisse pour noter</span>');
const valueText = (v) => (v ? `${v} sur 10, ${ratingWord(v).toLowerCase()}` : 'pas encore noté');

/** Curseur de la fiche, relié au compte. */
export const rating = (t) => rateControl({ value: markFor(t)?.rating ?? null, ref: t.ref, id: t.id });

/** Bouton compact (vignettes, résultats) qui ouvre le curseur dans une petite fenêtre. */
export function rateButton(ref, m) {
  const r = m?.rating;
  return `<button type="button" class="mark mark-rate${r ? ' on' : ''}" data-rate-open="${esc(ref)}" data-band="${band(r) || ''}" aria-haspopup="dialog" aria-label="${esc(r ? `Ta note : ${r} sur 10. Modifier` : 'Noter ce jeu')}" title="${esc(r ? `Ta note : ${r}/10` : 'Noter')}">${r ? `<b>${r}</b>` : icon('star')}</button>`;
}

/** Met un curseur dans un état donné, sans le reconstruire (le focus reste en place). */
export function setRate(box, value) {
  const input = $('input', box);
  if (value) input.value = String(value);
  const v = value || 5;
  box.classList.toggle('rate-empty', !value);
  box.dataset.band = band(value) || '';
  box.style.setProperty('--v', v);
  $('.rate-out', box).innerHTML = outHtml(value);
  input.setAttribute('aria-valuetext', valueText(value));
  $('.rate-clear', box).hidden = !value;
}

/** Branche un curseur sur autre chose que le compte (premiers pas, calibrage). */
export const bindRate = (box, h) => handlers.set(box, h);

async function saveToAccount(box, value) {
  const ref = box.dataset.rate;
  const before = state.marks.get(ref) ?? markFor({ ref });
  try {
    const { mark } = await api.put(`/marks/${box.dataset.id}`, { rating: value });
    setMark(ref, mark);
    if (value === MAX) burst($('input', box));
    toast(value ? `Noté ${value}/10 : ${ratingWord(value).toLowerCase()}.` : 'Note retirée.', {
      action: 'Annuler',
      onAction: async () => {
        const restore = { played: !!before?.played, rating: before?.rating ?? null, wishlist: !!before?.wishlist, hidden: !!before?.hidden };
        const r = await api.put(`/marks/${box.dataset.id}`, restore).catch(toastError);
        if (r) setMark(ref, r.mark);
      },
    });
  } catch (err) {
    toastError(err);
    setRate(box, before?.rating ?? null);
  }
}

const handler = (box) => handlers.get(box) || { save: (v) => saveToAccount(box, v), clear: () => saveToAccount(box, null) };

// Le clavier envoie un « change » à chaque flèche : on attend que la personne s'arrête.
const timers = new WeakMap();
function commit(box, delay) {
  clearTimeout(timers.get(box));
  timers.set(
    box,
    setTimeout(() => {
      const v = Number($('input', box).value);
      if (Number(box.dataset.saved) === v) return;
      box.dataset.saved = String(v);
      handler(box).save(v);
      box.dispatchEvent(new CustomEvent('rate:saved', { bubbles: true, detail: { value: v } }));
    }, delay)
  );
}

let pointer = false;
export function bindRates() {
  document.addEventListener('keydown', () => (pointer = false), true);
  document.addEventListener('pointerdown', (e) => (pointer = !!e.target.closest?.('.rate input')), true);
  document.addEventListener('input', (e) => {
    const box = e.target.closest?.('.rate');
    if (box && e.target.matches('input[type=range]')) setRate(box, Number(e.target.value));
  });
  document.addEventListener('change', (e) => {
    const box = e.target.closest?.('.rate');
    if (box && e.target.matches('input[type=range]')) commit(box, pointer ? 0 : 700);
  });
  // Un clic sur le curseur encore vide, pile sur sa valeur de départ, ne change rien : c'est quand même une note.
  document.addEventListener('click', (e) => {
    const box = e.target.closest?.('.rate');
    if (!box) return;
    if (e.target.matches('input[type=range]') && box.classList.contains('rate-empty')) {
      setRate(box, Number(e.target.value));
      commit(box, 0);
    }
    if (e.target.closest('.rate-clear')) {
      clearTimeout(timers.get(box));
      delete box.dataset.saved;
      setRate(box, null);
      handler(box).clear();
      box.dispatchEvent(new CustomEvent('rate:saved', { bubbles: true, detail: { value: null } }));
    }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rate-open]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const group = b.closest('[data-marks]');
    openRate(b, { ref: b.dataset.rateOpen, id: group?.dataset.id, title: group?.dataset.title });
  });
  // Une note enregistrée ailleurs (fiche, autre fenêtre) met à jour les curseurs et boutons affichés.
  window.addEventListener('gf:mark', (e) => {
    const { ref, mark } = e.detail;
    for (const box of $$(`.rate[data-rate="${CSS.escape(ref)}"]`)) {
      if (!handlers.has(box) && Number($('input', box).value) !== mark?.rating) setRate(box, mark?.rating ?? null);
      box.dataset.saved = mark?.rating ? String(mark.rating) : '';
    }
    for (const b of $$(`[data-rate-open="${CSS.escape(ref)}"]`)) b.outerHTML = rateButton(ref, mark);
  });
}

let open = null;
/**
 * Petite fenêtre avec le curseur, sous l'élément qui l'ouvre (en bas de l'écran sur téléphone).
 * Sans `h`, la note va au compte ; avec, elle va à h.save / h.clear.
 */
export function openRate(anchor, { ref = '', id = '', title = '', value, h } = {}) {
  closeRate();
  const pop = document.createElement('div');
  pop.className = 'rate-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', title ? `Noter ${title}` : 'Noter ce jeu');
  pop.innerHTML = `${title ? `<p class="rate-pop-title">${esc(title)}</p>` : ''}${rateControl({ value: value !== undefined ? value : (markFor({ ref })?.rating ?? null), ref, id })}
    <button type="button" class="icon-btn rate-pop-close" aria-label="Fermer">${icon('x')}</button>`;
  document.body.append(pop);
  const box = $('.rate', pop);
  box.dataset.saved = $('input', box).value;
  if (box.classList.contains('rate-empty')) delete box.dataset.saved;
  if (h) bindRate(box, h);
  place(pop, anchor);
  const input = $('input', box);
  input.focus({ preventScroll: true });
  const onDown = (e) => {
    if (!pop.contains(e.target) && !anchor.contains(e.target)) closeRate();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeRate(true);
    }
  };
  // Note donnée à la souris ou au doigt : la fenêtre se referme d'elle-même ; au clavier, Échap la ferme.
  const onSaved = () => pointer && setTimeout(() => open?.pop === pop && closeRate(true), 450);
  pop.addEventListener('rate:saved', onSaved);
  $('.rate-pop-close', pop).addEventListener('click', () => closeRate(true));
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  const onScroll = () => place(pop, anchor);
  window.addEventListener('resize', onScroll);
  open = {
    pop,
    anchor,
    off: () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onScroll);
    },
  };
  return box;
}

export function closeRate(refocus = false) {
  if (!open) return;
  const { pop, anchor, off } = open;
  open = null;
  off();
  pop.remove();
  if (refocus && anchor.isConnected) anchor.focus({ preventScroll: true });
}

function place(pop, anchor) {
  if (matchMedia('(max-width: 760px)').matches) return pop.classList.add('rate-pop-sheet');
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  const below = r.bottom + 8 + h < innerHeight;
  pop.style.left = `${left}px`;
  pop.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - h - 8)}px`;
}

/** Petite gerbe de cœurs, réservée au 10/10. */
export function burst(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = el.getBoundingClientRect();
  const x = r.left + r.width * ((Number(el.value) || 10) / 10);
  for (let i = 0; i < 7; i++) {
    const s = document.createElement('span');
    s.className = 'burst';
    s.innerHTML = icon('hearted');
    s.style.left = `${x}px`;
    s.style.top = `${r.top + r.height / 2}px`;
    s.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`);
    s.style.setProperty('--dy', `${-40 - Math.random() * 70}px`);
    s.style.setProperty('--r', `${(Math.random() - 0.5) * 60}deg`);
    document.body.append(s);
    setTimeout(() => s.remove(), 900);
  }
}
