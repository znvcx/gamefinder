// « On joue ? » : se décider vite. Un jeu tiré pour soi, un match à plusieurs, ou un programme.
import { api } from '../api.js';
import { go } from '../state.js';
import { esc, img, icon, $, metaHtml, press, timeAgo, toast, toastError } from '../ui.js';
import { MODES } from '../vocab.js';
import { marks, ambient, gameHref } from '../components.js';
import { loadMembers, companionPicker, bindCompanions, chosen } from '../people.js';

const TIMES = [['', 'Peu importe'], ['5', 'Quelques soirées (5 h)'], ['12', 'Deux semaines (12 h)'], ['25', 'Un bon mois (25 h)'], ['50', 'Toute la saison (50 h)']];

export async function render(el) {
  const [{ social, members }, matches] = await Promise.all([loadMembers(), api.get('/match').catch(() => ({ matches: [] }))]);
  el.innerHTML = `<div class="page narrow play">
    <h1 class="h-page">On joue à quoi ?</h1>
    ${matches.matches.length ? `<ul class="invites">${matches.matches.map((m) => `<li><a class="nudge" href="#/match/${esc(m.id)}"><span class="nudge-stack" aria-hidden="true">${icon('cards')}</span><span><b>Match lancé par ${esc(m.host)}</b><small>${timeAgo(m.createdAt)}</small></span>${icon('right')}</a></li>`).join('')}</ul>` : ''}
    <section class="panel">
      <h2>Décide pour moi</h2>
      <div class="play-options">
        <div class="seg" role="radiogroup" aria-label="Façon de jouer">
          <label><input type="radio" name="mode" value="" checked><span>Peu importe</span></label>
          ${Object.entries(MODES).map(([k, m]) => `<label><input type="radio" name="mode" value="${k}"><span>${esc(m.label)}</span></label>`).join('')}
        </div>
        <label class="lib-sort">Temps devant toi <select name="time">${TIMES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      </div>
      ${members.length ? companionPicker(members) : `<p class="muted small">${social ? "Pour choisir à plusieurs, il faut qu'une autre personne se rende aussi visible dans ses réglages." : 'Pour choisir à plusieurs, <a class="link" href="#/reglages">rends-toi visible</a> dans tes réglages.'}</p>`}
      <div class="form-actions">
        <button type="button" class="btn btn-lamp" data-choose>${icon('dice')}<span>Choisis pour moi</span></button>
        ${members.length ? `<button type="button" class="btn btn-ghost" data-match>${icon('cards')}<span>Lancer un match</span></button>` : ''}
      </div>
    </section>
    <div class="choice" aria-live="polite"></div>
    <section class="panel">
      <h2>Composer un programme</h2>
      <p class="muted">Un thème, et tu obtiens une liste de jeux dans l'ordre où y jouer.</p>
      <form data-program class="stack">
        <label class="field"><span>Thème</span><input name="theme" maxlength="200" minlength="3" required placeholder="Découvrir les metroidvanias, l'horreur pour débuter, les grands RPG des années 90…"></label>
        <label class="field"><span>Nombre de jeux</span><select name="count">${[3, 5, 7, 10].map((n) => `<option ${n === 5 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <button class="btn btn-ghost" type="submit">${icon('listadd')}<span>Composer</span></button>
      </form>
    </section>
  </div>`;

  const box = $('.choice', el);
  const skip = [];
  const options = () => ({ companions: chosen(members), mode: $('input[name=mode]:checked', el).value || null, hoursMax: Number($('select[name=time]', el).value) || null });

  bindCompanions(el);

  async function choose(button) {
    button.disabled = true;
    try {
      const { item } = await api.post('/choose', { ...options(), skip });
      if (!item) {
        box.innerHTML = '<div class="empty"><h2>Plus rien à proposer</h2><p>Essaie avec plus de temps, une autre façon de jouer, ou décris ton envie depuis « Chercher ».</p></div>';
        return;
      }
      skip.push(item.ref);
      box.innerHTML = `<article class="choice-card">
        <a class="choice-art" href="${gameHref(item)}" tabindex="-1" aria-hidden="true">${item.image ? `<img src="${img(item.image, 'wide')}" alt="">` : ''}</a>
        <div class="choice-body">
          <h2 class="pick-title"><a href="${gameHref(item)}">${esc(item.title)}</a></h2>
          <p class="meta">${metaHtml(item, { genres: 3 })}${press(item.metacritic)}</p>
          ${item.pitch ? `<p>${esc(item.pitch)}</p>` : ''}
          <div class="form-actions">
            <button type="button" class="btn btn-lamp btn-sm" data-start="${item.id}">${icon('check')}<span>Je m'y mets</span></button>
            <button type="button" class="btn btn-ghost btn-sm" data-again>${icon('refresh')}<span>Non, un autre</span></button>
            ${marks(item, { set: ['wishlist', 'played'], variant: 'compact' })}
          </div>
        </div>
      </article>`;
      if (item.image) ambient(item.image);
      box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (err) {
      toastError(err);
    } finally {
      button.disabled = false;
    }
  }

  el.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-choose], [data-again]');
    if (c) return choose(c);
    const s = e.target.closest('[data-start]');
    if (s) {
      s.disabled = true;
      try {
        await api.put(`/progress/${s.dataset.start}`, { state: 'playing' });
        s.querySelector('span').textContent = 'Bonne partie !';
        toast('Ajouté à tes parties en cours.');
      } catch (err) {
        s.disabled = false;
        toastError(err);
      }
    }
    const m = e.target.closest('[data-match]');
    if (m) {
      if (!chosen(members).length) return toastError(new Error('Coche au moins une personne.'));
      m.disabled = true;
      try {
        const { id } = await api.post('/match', options());
        go(`#/match/${id}`);
      } catch (err) {
        m.disabled = false;
        toastError(err);
      }
    }
  });

  $('[data-program]', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Je compose…';
    try {
      const { list } = await api.post('/program', { theme: f.theme.value, count: Number(f.count.value), companions: options().companions });
      go(`#/liste/l/${list.id}`);
    } catch (err) {
      btn.disabled = false;
      btn.querySelector('span').textContent = 'Composer';
      toastError(err);
    }
  });
}
