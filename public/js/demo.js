// Mode démonstration côté interface : bouton d'essai, bandeau de l'invité, et passage à un vrai compte.
import { api } from './api.js';
import { state } from './state.js';
import { esc, toast } from './ui.js';
import { modal } from './components.js';

/** Ouvre un compte invité et entre dans l'application. */
export async function startGuest() {
  const me = await api.post('/auth/guest');
  state.me = me;
  state.about = await api.get('/about');
  const back = state.returnTo;
  state.returnTo = null;
  location.hash = back || '#/';
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Bandeau en haut de l'application tant que la personne est invitée. */
export function guestBanner(me) {
  if (!me?.user?.guest) return '';
  const h = me.user.guestTtlHours || 24;
  return `<div class="demo-banner" role="status">
    <span>Tu essaies ${esc(me.instance.name)} sans compte : cet essai disparaît après ${h} h sans visite.</span>
    <button type="button" class="btn btn-lamp btn-sm" data-convert>Crée un compte pour garder ton profil</button>
  </div>`;
}

/** Fenêtre qui transforme l'essai en compte : avis, listes et recherches sont gardés. */
export function openConvert() {
  const closed = state.about && state.about.registration === false;
  const dlg = modal(
    'Garder mon profil',
    closed
      ? '<p class="muted">Les inscriptions sont fermées sur cette instance : ton essai reste disponible jusqu’à sa suppression automatique.</p>'
      : `<form class="convert" novalidate>
      <p class="muted small">Tes avis, tes listes et tes recherches passent dans ton nouveau compte.</p>
      <label class="field"><span>Prénom ou pseudo</span><input name="name" autocomplete="nickname" maxlength="40" required></label>
      <label class="field"><span>Adresse e-mail</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span>Mot de passe</span><input name="password" type="password" autocomplete="new-password" minlength="10" required><small>10 caractères au moins.</small></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-lamp btn-block" type="submit">Créer mon compte</button>
    </form>`
  );
  const form = dlg.querySelector('form');
  if (!form) return;
  const err = form.querySelector('.form-error');
  form.name.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    err.hidden = true;
    try {
      const me = await api.post('/auth/guest/convert', { name: form.name.value, email: form.email.value, password: form.password.value });
      state.me = me;
      dlg.close();
      document.querySelector('.demo-banner')?.remove();
      window.dispatchEvent(new CustomEvent('gf:me', { detail: me }));
      window.dispatchEvent(new CustomEvent('gf:shell'));
      toast('Ton compte est créé : tout ce que tu as fait pendant l’essai est gardé.');
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      btn.disabled = false;
    }
  });
}

// Un seul écouteur pour tous les boutons « Crée un compte » (bandeau, réglages, messages).
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-convert]')) openConvert();
});
