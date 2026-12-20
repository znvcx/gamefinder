// Affiner ses goûts : une pile de jeux connus, que l'on note de 1 à 10 au curseur (ou au clavier).
import { api } from '../api.js';
import { state, setMark } from '../state.js';
import { esc, img, icon, $, yearOf, toastError } from '../ui.js';
import { genreLabel } from '../vocab.js';
import { ambient } from '../components.js';
import { rateControl, bindRate, setRate, burst } from '../rate.js';
import { band } from '../score.js';

// Chiffres 1 à 9, et 0 pour 10 : la note est donnée et la carte suivante arrive.
const DIGITS = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 0: 10 };

// Jeux passés, mémorisés sur cet appareil pour ne pas les reproposer.
const skipKey = () => `gf:calib-skip:${state.me?.user.id || ''}`;
function loadSkipped() {
  try {
    return new Set(JSON.parse(localStorage.getItem(skipKey()) || '[]'));
  } catch {
    return new Set();
  }
}
function saveSkipped(set) {
  try {
    localStorage.setItem(skipKey(), JSON.stringify([...set].slice(-600)));
  } catch {}
}

export async function render(el) {
  let round = 1;
  let queue = [];
  let count = 0;
  let refilling = false;
  const skipped = loadSkipped();
  const shown = new Set();
  el.innerHTML = `<div class="page calib">
    <header class="calib-head">
      <h1 class="h-page">Note des jeux connus</h1>
      <p class="lede">Glisse le curseur pour dire à quel point tu as aimé chaque jeu, de 1 à 10, puis valide. Pas joué ? Passe au suivant. Arrête quand tu veux.</p>
    </header>
    <div class="calib-stage">
      <div class="deck" aria-live="polite"></div>
      <div class="calib-rate">
        ${rateControl({ label: 'Ta note' })}
        <button type="button" class="btn btn-lamp calib-ok" data-ok disabled>${icon('check')}<span>Valider</span><kbd>Entrée</kbd></button>
      </div>
      <div class="calib-neutral">
        <button type="button" class="calib-pass" data-choice="skip">${icon('right')}<span>Passer<small>pas joué</small></span><kbd>↓</kbd></button>
        <button type="button" class="calib-pass" data-choice="played">${icon('played')}<span>Joué, sans avis<small>ne plus me le suggérer</small></span><kbd>J</kbd></button>
      </div>
      <p class="calib-count"><span data-count>Aucun jeu noté pour l'instant</span>. <a href="#/" class="link" data-done>Terminer</a></p>
    </div>
  </div>`;
  const deck = $('.deck', el);
  const box = $('.calib-rate .rate', el);
  const ok = $('[data-ok]', el);
  let value = null;
  // Le curseur ne touche pas au compte : la note part quand on valide.
  bindRate(box, { save: (v) => ((value = v), (ok.disabled = false)), clear: () => ((value = null), (ok.disabled = true)) });
  // Une note qui change avant validation ne doit pas être ignorée parce qu'elle vaut l'ancienne.
  box.addEventListener('input', () => delete box.dataset.saved);
  const resetRate = () => {
    value = null;
    ok.disabled = true;
    delete box.dataset.saved;
    setRate(box, null);
    $('input', box).value = '5';
    box.style.setProperty('--v', 5);
  };

  async function refill() {
    if (refilling || round > 5) return;
    refilling = true;
    try {
      while (round <= 5) {
        const { items } = await api.get(`/calibrate?round=${round++}`);
        for (const i of items) {
          if (skipped.has(i.ref) || shown.has(i.ref)) continue;
          shown.add(i.ref);
          queue.push(i);
        }
        // Une manche entièrement déjà passée : on essaie la suivante (le serveur en propose cinq).
        if (queue.length || !items.length) break;
      }
      paint();
    } finally {
      refilling = false;
    }
  }

  function paint() {
    const top = queue.slice(0, 3);
    $('.calib-rate', el).hidden = !top.length;
    if (!top.length) {
      deck.innerHTML = `<div class="deck-empty"><p>Plus de jeux à proposer pour le moment.</p><a class="btn btn-lamp" href="#/">Voir mes suggestions</a></div>`;
      return;
    }
    deck.innerHTML = top
      .map(
        (t, i) => `<article class="card${i === 0 ? ' is-top' : ''}" style="--depth:${i}" data-ref="${esc(t.ref)}" ${i === 0 ? 'aria-label="' + esc(`${t.title}, ${yearOf(t)}`) + '"' : 'aria-hidden="true"'}>
          <img src="${img(t.image, 'card')}" alt="" draggable="false">
          <div class="card-cap"><b>${esc(t.title)}</b><small>${esc([yearOf(t), ...t.genres.slice(0, 2).map(genreLabel)].filter(Boolean).join(', '))}</small></div>
          <span class="stamp" aria-hidden="true"></span>
        </article>`
      )
      .reverse()
      .join('');
    if (top[0].image) ambient(top[0].image);
    $('.rate-label', box).textContent = `Ta note pour ${top[0].title}`;
  }

  async function choose(choice, note = null) {
    const t = queue[0];
    const card = $('.card.is-top', deck);
    if (!t || !card || card.classList.contains('gone')) return;
    if (choice === 'rate') {
      const stamp = $('.stamp', card);
      stamp.textContent = `${note}/10`;
      stamp.dataset.band = band(note);
      card.classList.add('stamped');
      if (note === 10) burst($('input', box));
    }
    card.classList.add('gone', `gone-${choice === 'rate' ? (note >= 6 ? 'up' : 'down') : choice}`);
    queue.shift();
    resetRate();
    setTimeout(paint, 320);
    if (queue.length < 6) refill().catch(() => {});
    if (choice === 'skip') {
      skipped.add(t.ref);
      saveSkipped(skipped);
      return;
    }
    count++;
    $('[data-count]', el).textContent = `${count} jeu${count > 1 ? 'x' : ''} noté${count > 1 ? 's' : ''}`;
    try {
      const { mark } = await api.put(`/marks/${t.id}`, choice === 'rate' ? { rating: note } : { played: true });
      setMark(t.ref, mark);
    } catch (err) {
      toastError(err);
    }
  }

  ok.addEventListener('click', () => value && choose('rate', value));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-choice]');
    if (b) choose(b.dataset.choice);
  });
  const onKey = (e) => {
    // Alt+← (retour), Ctrl+V… ne sont pas des avis ; une fiche ou une fenêtre ouverte par-dessus non plus.
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    if (document.body.classList.contains('sheet-open') || document.querySelector('dialog[open], .rate-pop')) return;
    if (e.target.closest?.('textarea, select, input:not([type=range])')) return;
    if (e.key in DIGITS) {
      e.preventDefault();
      return choose('rate', DIGITS[e.key]);
    }
    if (e.key === 'Enter' && value && !e.target.closest?.('button, a')) {
      e.preventDefault();
      return choose('rate', value);
    }
    // Flèches gauche et droite : le curseur, même sans l'avoir sélectionné.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.matches?.('input[type=range]')) {
      e.preventDefault();
      const input = $('input', box);
      const from = box.classList.contains('rate-empty') ? 5 : Number(input.value);
      const v = Math.min(10, Math.max(1, from + (e.key === 'ArrowRight' ? 1 : -1)));
      input.value = String(v);
      setRate(box, v);
      value = v;
      ok.disabled = false;
      return;
    }
    if (e.key === 'ArrowDown' || (e.key === ' ' && !e.target.closest?.('button, a, input'))) {
      e.preventDefault();
      return choose('skip');
    }
    if (e.key === 'j' || e.key === 'J') {
      e.preventDefault();
      choose('played');
    }
  };
  document.addEventListener('keydown', onKey);
  $('[data-done]', el).addEventListener('click', () => api.patch('/me', { calibrated: true }).then((me) => (state.me = me)).catch(() => {}));
  try {
    await refill();
  } catch (err) {
    deck.innerHTML = `<div class="deck-empty"><p>${esc(err.message)}</p></div>`;
  }
  return () => document.removeEventListener('keydown', onKey);
}
