// Sur la fiche : avertissements, suivi de la partie, avis anticipé et conseil à une autre personne.
import { api } from './api.js';
import { esc, icon, $, toast, toastError, hours } from './ui.js';
import { modal } from './components.js';
import { loadMembers } from './people.js';

export const STATES = [['playing', 'En cours'], ['paused', 'En pause'], ['dropped', 'Abandonné'], ['done', 'Terminé']];
const VERDICTS = { yes: 'Oui, sans doute', maybe: 'Peut-être', no: 'Plutôt pas', unknown: 'Difficile à dire' };

export const warnings = (d) =>
  d.warnings?.length ? `<p class="notice">Attention, ce jeu touche à ce que tu évites : ${esc(d.warnings.join(', ').toLowerCase())}. D'autres sujets peuvent ne pas être signalés.</p>` : '';

export const extras = () => `<section class="extras">
    <div class="form-actions">
      <button type="button" class="btn btn-ghost btn-sm" data-x="verdict">${icon('info')}<span>Ça va me plaire ?</span></button>
      <button type="button" class="btn btn-ghost btn-sm" data-x="reco">${icon('send')}<span>Conseiller</span></button>
    </div>
    <div data-verdict aria-live="polite"></div>
  </section>`;

export function follow(d) {
  const p = d.progress;
  return `<section class="follow-box"><h2 class="h-small">Ma partie</h2>
    <form class="follow" data-follow>
      <label>Où j'en suis <select name="state"><option value="">Pas commencé</option>${STATES.map(([k, l]) => `<option value="${k}" ${k === p?.state ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Heures jouées <input name="hours" type="number" min="0" max="20000" step="0.5" inputmode="decimal" value="${p?.hours || ''}" placeholder="0"></label>
    </form>
    <div class="follow-bar" data-bar></div></section>`;
}

/** Avancement estimé : temps joué rapporté à la durée moyenne. */
function bar(d, played) {
  if (!d.playtime || !played) return '';
  const pct = Math.min(100, Math.round((played / d.playtime) * 100));
  return `<span class="bar"><span style="width:${pct}%"></span></span><small class="muted">${hours(played)} sur environ ${hours(d.playtime)} en moyenne</small>`;
}

export function bindExtras(body, d) {
  const form = $('[data-follow]', body);
  const gauge = $('[data-bar]', body);
  gauge.innerHTML = bar(d, d.progress?.hours);
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', async (e) => {
    // Saisir des heures, c'est avoir commencé.
    if (e.target.name === 'hours' && !form.state.value) form.state.value = 'playing';
    try {
      if (!form.state.value) {
        await api.del(`/progress/${d.id}`);
        form.hours.value = '';
      } else await api.put(`/progress/${d.id}`, { state: form.state.value, hours: Number(form.hours.value) || 0 });
      gauge.innerHTML = bar(d, Number(form.hours.value));
      toast(form.state.value === 'done' ? 'Bravo ! Dis si tu as aimé : tes suggestions en tiendront compte.' : 'Suivi enregistré.');
    } catch (err) {
      toastError(err);
    }
  });

  $('.extras', body).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-x]');
    if (!b) return;
    if (b.dataset.x === 'reco') return openReco(d);
    b.disabled = true;
    const out = $('[data-verdict]', body);
    out.innerHTML = '<p class="muted small">Je compare avec tes goûts…</p>';
    try {
      const v = await api.post(`/verdict/${d.id}`);
      out.innerHTML = `<aside class="why"><p class="why-label">${VERDICTS[v.verdict]}${v.score === null ? '' : ` <span>${v.score} %</span>`}</p>${v.reasons.map((r) => `<p>${esc(r)}</p>`).join('')}</aside>`;
    } catch (err) {
      out.innerHTML = '';
      toastError(err);
    } finally {
      b.disabled = false;
    }
  });
}

async function openReco(d) {
  const { social, members } = await loadMembers();
  if (!members.length) {
    modal('Conseiller ce jeu', `<p class="muted">${social ? "Aucune autre personne de l'instance ne s'est rendue visible pour le moment." : 'Pour conseiller un jeu, rends-toi d’abord visible dans tes réglages.'}</p><a class="btn btn-ghost btn-sm" href="#/reglages">Réglages</a>`);
    return;
  }
  const dlg = modal('Conseiller ce jeu', `<form class="stack">
    <label class="field"><span>À qui ?</span><select name="to">${members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Un mot (facultatif)</span><input name="note" maxlength="300"></label>
    <button class="btn btn-lamp" type="submit">Envoyer</button></form>`);
  $('form', dlg).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api.post('/recos', { id: d.id, to: f.to.value, note: f.note.value });
      dlg.close();
      toast('Conseil envoyé.');
    } catch (err) {
      btn.disabled = false;
      toastError(err);
    }
  });
}
