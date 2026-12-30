import { api } from '../api.js';
import { state } from '../state.js';
import { cfg } from '../config.js';
import { esc, img, $, wordmark } from '../ui.js';
import { footer } from '../footer.js';
import { startGuest } from '../demo.js';

const EXAMPLES = [
  'Un jeu d’exploration calme, avec une belle histoire, en une dizaine d’heures',
  'Comme Stardew Valley, mais dans l’espace',
  'Un jeu coopératif à deux, drôle, sur Switch',
  'Un RPG au tour par tour, pas trop long, à moins de 20 $',
];

export async function render(root) {
  const about = state.about;
  const setup = about.setup;
  const canRegister = about.registration || !!setup;
  let mode = setup ? 'register' : 'login';

  root.innerHTML = `
    <div class="auth">
      <div class="wall" aria-hidden="true"><div class="wall-track"></div></div>
      <div class="auth-inner">
        <div class="auth-pitch">
          <p class="brand brand-lg">${wordmark(about.name)}</p>
          <h1>Trouve le jeu qui te ressemble.</h1>
          <p class="lede">Dis quels jeux tu as aimés et décris ton envie avec tes mots. On fouille une base de plusieurs centaines de milliers de jeux pour trouver ceux qui te correspondent, au meilleur prix.</p>
          <p class="auth-example" aria-live="off">« <span data-example>${esc(EXAMPLES[0])}</span> »</p>
          <p><a class="link" href="#/a-propos">Comment ça marche et ce que deviennent tes données</a></p>
        </div>
        <form class="auth-card" novalidate>
          ${
            canRegister
              ? `<div class="tabs" role="tablist">
              <button type="button" role="tab" data-mode="login">Se connecter</button>
              <button type="button" role="tab" data-mode="register">Créer un compte</button>
            </div>`
              : '<h2 class="auth-title">Se connecter</h2>'
          }
          ${setup ? `<p class="notice">${setup.codeRequired ? "Cette instance n'a pas encore d'administrateur. Saisis le code d'installation affiché par YunoHost pour le devenir." : 'Cette instance est toute neuve : le compte que tu crées en sera l\'administrateur.'}</p>` : ''}
          <label class="field" data-only="register"><span>Prénom ou pseudo</span><input name="name" autocomplete="nickname" maxlength="40"></label>
          <label class="field"><span>Adresse e-mail</span><input name="email" type="email" autocomplete="email" required></label>
          <label class="field"><span>Mot de passe</span><input name="password" type="password" autocomplete="current-password" required minlength="10"><small data-only="register">10 caractères au moins.</small></label>
          ${setup?.codeRequired ? `<label class="field" data-only="register"><span>Code d'installation</span><input name="setupCode" autocomplete="off" spellcheck="false"></label>` : ''}
          ${about.ownKeys && !setup ? '<p class="muted small" data-only="register">Ici, les fonctions IA demandent ta propre clé, à ajouter ensuite dans tes réglages. Sans clé, la recherche fonctionne en mode simple.</p>' : ''}
          <p class="form-error" role="alert" hidden></p>
          <button class="btn btn-lamp btn-block" type="submit"></button>
          <details class="auth-forgot" data-only="login">
            <summary class="link small">Mot de passe oublié ?</summary>
            <p class="muted small">${esc(cfg('content.forgotPasswordHelp') || 'Demande un lien de réinitialisation à l’administrateur de cette instance.')}</p>
          </details>
          ${!canRegister ? '<p class="muted small">Les inscriptions sont fermées sur cette instance.</p>' : ''}
          ${
            about.demo && !setup
              ? `<div class="demo-try"><span class="muted small">ou</span>
            <button type="button" class="btn btn-ghost btn-block" data-guest>Essayer sans compte</button>
            <small class="muted">Aucune adresse e-mail demandée. L'essai disparaît de lui-même, sauf si tu crées ton compte.</small></div>`
              : ''
          }
        </form>
      </div>
    </div>
    ${footer()}`;

  const form = $('.auth-card', root);
  const err = $('.form-error', form);
  const apply = () => {
    for (const el of root.querySelectorAll('[data-only]')) el.hidden = el.dataset.only !== mode;
    for (const t of root.querySelectorAll('[data-mode]')) t.setAttribute('aria-selected', String(t.dataset.mode === mode));
    form.querySelector('[type=submit]').textContent = mode === 'login' ? 'Se connecter' : 'Créer mon compte';
    form.password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    err.hidden = true;
  };
  root.querySelectorAll('[data-mode]').forEach((t) =>
    t.addEventListener('click', () => {
      mode = t.dataset.mode;
      apply();
    })
  );
  apply();

  $('[data-guest]', form)?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    err.hidden = true;
    try {
      await startGuest();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      b.disabled = false;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    err.hidden = true;
    try {
      const body = { email: form.email.value, password: form.password.value };
      const me =
        mode === 'login'
          ? await api.post('/auth/login', body)
          : await api.post('/auth/register', { ...body, name: form.name.value, setupCode: form.setupCode?.value || undefined });
      state.me = me;
      state.about = await api.get('/about');
      const back = state.returnTo;
      state.returnTo = null;
      // Nouveau compte : quelques jeux aimés d'abord, pour que les premières suggestions visent juste.
      location.hash = mode === 'register' && me.instance.rawg ? '#/bienvenue' : me.user.role === 'admin' && !me.instance.rawg ? '#/admin' : back || '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      btn.disabled = false;
    }
  });

  // Mur d'images : les sorties du moment, qui dérivent lentement derrière le formulaire.
  api
    .get('/wall')
    .then(({ images }) => {
      if (!images.length) return;
      const track = $('.wall-track', root);
      // Assez d'images pour quatre colonnes, même si l'instance en a peu.
      const list = Array.from({ length: 48 }, (_, i) => images[i % images.length]);
      track.innerHTML = [0, 1, 2, 3].map((c) => `<div class="wall-col">${list.slice(c * 7, c * 7 + 12).map((p) => `<img src="${img(p, 'card')}" alt="" loading="lazy">`).join('')}</div>`).join('');
      requestAnimationFrame(() => root.querySelector('.wall').classList.add('ready'));
    })
    .catch(() => {});

  let i = 0;
  const ex = $('[data-example]', root);
  const timer = setInterval(() => {
    i = (i + 1) % EXAMPLES.length;
    ex.classList.add('swap');
    setTimeout(() => {
      ex.textContent = EXAMPLES[i];
      ex.classList.remove('swap');
    }, 350);
  }, 5200);
  form.email.focus();
  return () => clearInterval(timer);
}

