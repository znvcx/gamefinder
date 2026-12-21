import { api, ApiError } from '../api.js';
import { state } from '../state.js';
import { cfg } from '../config.js';
import { esc, $, $$, icon, nf, toast, toastError, timeAgo, shortDate, copyText } from '../ui.js';
import { mountEngines } from '../engines.js';
import { platformPicker, bindTastes } from '../tastes.js';

export const LANGUAGES = [
  ['fr-FR', 'Français'],
  ['fr-CA', 'Français (Canada)'],
  ['en-US', 'Anglais'],
  ['es-ES', 'Espagnol'],
  ['de-DE', 'Allemand'],
  ['it-IT', 'Italien'],
  ['pt-BR', 'Portugais (Brésil)'],
];

const LIMITS = [
  ['gore', 'Gore et sang'],
  ['horror', 'Horreur et sursauts'],
  ['sexual', 'Nudité et contenu sexuel'],
  ['purchases', 'Achats intégrés'],
  ['gambling', 'Jeux d’argent'],
  ['online', 'Jeux en ligne massifs'],
  ['hard', 'Jeux très punitifs'],
  ['war', 'Guerre réaliste'],
  ['spiders', 'Araignées'],
];

export const languageOptions = (sel) => LANGUAGES.map(([k, n]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');

export async function render(el) {
  const me = state.me;
  const u = me.user;
  el.innerHTML = `<div class="page narrow">
    <h1 class="h-page">Réglages</h1>
    <section class="panel">
      <h2>Profil</h2>
      <form data-form="profile" class="stack">
        <label class="field"><span>Prénom ou pseudo</span><input name="name" value="${esc(u.name)}" maxlength="40" required></label>
        <label class="field"><span>Langue des réponses</span><select name="language">${languageOptions(u.language)}</select><small>Pour les arguments de l'IA et les traductions. Les présentations de RAWG sont en anglais.</small></label>
        <label class="field"><span>Devise d'affichage des prix</span>
          <select name="currency">
            <option value="EUR" ${(u.prefs?.currency || cfg('prices.currency') || 'EUR') === 'EUR' ? 'selected' : ''}>Euro (€)</option>
            <option value="CHF" ${(u.prefs?.currency || cfg('prices.currency')) === 'CHF' ? 'selected' : ''}>Franc suisse (CHF)</option>
            <option value="USD" ${(u.prefs?.currency || cfg('prices.currency')) === 'USD' ? 'selected' : ''}>Dollar américain ($)</option>
          </select>
        </label>
        <button class="btn btn-lamp" type="submit">Enregistrer</button>
      </form>
      ${u.maxAge !== null ? `<p class="notice">${icon('lock')} Contrôle parental : ce compte ne voit que des jeux conseillés jusqu'à ${u.maxAge} ans. Seul un administrateur peut le changer.</p>` : ''}
    </section>
    <section class="panel" id="autres">
      <h2>Avec les autres</h2>
      <label class="check"><input type="checkbox" data-social ${u.social ? 'checked' : ''}><span>Me rendre visible pour choisir à plusieurs</span></label>
      <p class="muted small">Les personnes qui ont aussi activé cette option voient ton prénom. Elles peuvent choisir un jeu avec toi (tes goûts et les jeux que tu connais sont alors pris en compte et transmis au moteur IA utilisé), te conseiller des jeux et voir ce que tu as pensé de ceux qu'elles t'ont conseillés.</p>
      <label class="check" style="margin-top:.75rem"><input type="checkbox" data-share-name ${u.prefs?.shareShowName ? 'checked' : ''}><span>Afficher mon prénom sur mes liens partagés</span></label>
      <p class="muted small">Si décoché, les liens publics indiquent simplement « partagé par un joueur ».</p>
    </section>
    <section class="panel" id="notifications" data-mail hidden>
      <h2>Notifications par e-mail</h2>
      <form data-form="mail" class="stack">
        <label class="field"><span>Recevoir mes alertes par e-mail</span>
          <select name="mode">
            <option value="off">Non, seulement dans l'application</option>
            <option value="instant">Oui, dès qu'il y a du nouveau</option>
            <option value="daily">Oui, un résumé par jour</option>
          </select>
          <small data-mail-note></small>
        </label>
        <button class="btn btn-lamp" type="submit">Enregistrer</button>
      </form>
    </section>
    <section class="panel" id="limites">
      <h2>Ce que je préfère éviter</h2>
      <p class="muted">Ces sujets sont écartés des suggestions et signalés sur les fiches. C'est une aide, pas une garantie : toutes les fiches ne sont pas renseignées. Tes listes ne changent pas.</p>
      <form data-form="limits" class="stack">
        ${LIMITS.map(([k, l]) => `<label class="check"><input type="checkbox" name="key" value="${k}" ${u.limits.keys.includes(k) ? 'checked' : ''}><span>${l}</span></label>`).join('')}
        <label class="field"><span>Autres mots-clés</span><input name="words" maxlength="400" value="${esc(u.limits.words.join(', '))}" placeholder="clowns, snakes, jump scare"><small>Séparés par des virgules, en anglais de préférence (les thèmes des fiches le sont).</small></label>
        <button class="btn btn-ghost" type="submit">Enregistrer</button>
      </form>
    </section>
    <section class="panel" id="machines">
      <h2>Mes machines</h2>
      <p class="muted">On ne te propose que des jeux qui tournent chez toi. Rien de coché : toutes les machines. C'est enregistré tout de suite.</p>
      ${platformPicker(u.platforms)}
    </section>
    ${
      me.instance.userKeys
        ? `<section class="panel">
      <h2>Ma propre clé IA</h2>
      <p class="muted">${me.ai.instanceKeys ? 'Facultatif.' : "Ton compte n'utilise pas les moteurs IA de l'instance."} Avec ta propre clé (OpenAI, Anthropic, Gemini, Mistral…), tes recherches passent par ton compte chez le fournisseur, sans limite quotidienne. Sinon, ${!me.ai.instanceKeys ? 'la recherche fonctionne en mode simple (sans IA).' : me.ai.available || me.ai.reason !== 'none' ? "les moteurs de l'instance sont utilisés." : "la recherche fonctionne en mode simple (l'instance n'a pas de moteur IA)."}</p>
      <div data-engines></div>
    </section>`
        : ''
    }
    <section class="panel" id="connexion">
      <h2>Connexion</h2>
      ${u.sso ? `<p class="muted">Tu te connectes par le portail${me.instance.portal ? ` (<a class="link" href="${esc(me.instance.portal)}">ouvrir</a>)` : ''}. ${u.hasPassword ? 'Tu as aussi un mot de passe propre à GameFinder.' : 'Une adresse et un mot de passe te permettraient aussi de te connecter directement, sans le portail.'}</p>` : ''}
      <h3 class="h-small">Adresse e-mail</h3>
      <form data-form="email" class="stack">
        <label class="field"><span>${u.noEmail ? 'Adresse e-mail (aucune pour le moment)' : 'Adresse e-mail'}</span><input name="email" type="email" value="${u.noEmail ? '' : esc(u.email)}" autocomplete="email" maxlength="254" required><small>Elle sert à te connecter. GameFinder ne t'écrit jamais.${u.hasPassword ? ' Tes autres appareils seront déconnectés.' : ''}</small></label>
        ${u.hasPassword ? '<label class="field"><span>Mot de passe actuel</span><input name="current" type="password" autocomplete="current-password" required></label>' : ''}
        <button class="btn btn-ghost" type="submit">Changer l'adresse</button>
      </form>
      <h3 class="h-small">Mot de passe</h3>
      <form data-form="password" class="stack">
        ${u.hasPassword ? '<label class="field"><span>Mot de passe actuel</span><input name="current" type="password" autocomplete="current-password" required></label>' : ''}
        <input type="email" name="username" value="${esc(u.email)}" autocomplete="username" hidden>
        <label class="field"><span>${u.hasPassword ? 'Nouveau mot de passe' : 'Mot de passe'}</span><input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="256" required><small>10 caractères au moins, et pas un mot de passe courant. Une phrase de trois ou quatre mots sans lien entre eux est facile à retenir et difficile à deviner.${u.hasPassword ? ' Tes autres appareils seront déconnectés.' : ''}</small></label>
        <button class="btn btn-ghost" type="submit">${u.hasPassword ? 'Changer le mot de passe' : 'Définir un mot de passe'}</button>
      </form>
      ${
        u.sso
          ? `<details class="link-account"><summary>Tu avais un compte GameFinder avant le portail ?</summary>
        <form data-form="link" class="stack">
          <p class="small muted">Reprends-le avec son adresse et son mot de passe : il devient ton compte du portail, avec ses avis et ses listes. Ce que tu as fait depuis ton arrivée par le portail y est ajouté.</p>
          <label class="field"><span>Adresse de l'ancien compte</span><input name="email" type="email" autocomplete="off" required></label>
          <label class="field"><span>Son mot de passe</span><input name="password" type="password" autocomplete="off" required></label>
          <button class="btn btn-ghost" type="submit">Reprendre ce compte</button>
        </form>
      </details>`
          : ''
      }
    </section>
    <section class="panel" id="appareils">
      <h2>Appareils connectés</h2>
      <p class="muted">Les navigateurs où ton compte est ouvert. Un appareil que tu ne reconnais pas ? Déconnecte-le, puis change ton mot de passe.</p>
      <div data-sessions aria-busy="true"></div>
    </section>
    <section class="panel" id="import">
      <h2>Importer une liste de jeux</h2>
      <p class="muted">Dépose un tableau ou un export : chaque jeu est cherché sur RAWG et rejoint tes avis.</p>
      <ul class="import-help small muted">
        <li><b>Un tableur ou un autre site</b> : un CSV avec une colonne « titre » et, si possible, « année », « note » et « statut » (joué, à jouer).</li>
        <li><b>GameFinder</b> : le fichier JSON de « Télécharger mes données », d'ici ou d'une autre instance.</li>
      </ul>
      <form data-form="import" class="stack">
        <label class="field"><span>Fichier</span><input name="file" type="file" accept=".csv,.json,.txt,text/csv,application/json" required><small>500 jeux au plus par fichier.</small></label>
        <button class="btn btn-lamp" type="submit">${icon('upload')}<span>Importer</span></button>
      </form>
      <div class="import-progress" data-import hidden></div>
    </section>
    ${cfg('features.enableSteamImport') !== false ? `<section class="panel" id="steam-import">
      <h2>Bibliothèque Steam</h2>
      <p class="muted small">Importe tes jeux Steam publics et tes heures jouées (lecture seule, aucun mot de passe demandé). Tes notes existantes ne sont jamais écrasées.</p>
      <form data-form="steam" class="stack" style="margin-top:.75rem">
        <label class="field"><span>Pseudo Steam, SteamID64 ou URL du profil</span><input name="profile" value="${esc(u.prefs?.steamName || u.prefs?.steamId || '')}" placeholder="ex. https://steamcommunity.com/id/monpseudo"></label>
        <div style="display:flex;gap:.5rem;flex-wrap:wrap">
          <button class="btn btn-lamp" type="submit">Synchroniser</button>
          ${u.prefs?.steamId ? '<button class="btn btn-ghost" type="button" data-steam-disconnect>Déconnecter Steam</button>' : ''}
        </div>
        <p class="small muted" data-steam-status aria-live="polite"></p>
      </form>
    </section>` : ''}
    <section class="panel">
      <h2>Mes données</h2>
      <p class="muted">Télécharge tout ce que l'instance sait de toi : avis, listes, recherches.</p>
      <a class="btn btn-ghost" href="api/me/export" download>${icon('download')}<span>Télécharger mes données (JSON)</span></a>
      <details class="danger-zone"><summary>Supprimer mon compte</summary>
        <form data-form="delete" class="stack">
          <p>Ton compte, tes avis, tes listes et tes recherches seront effacés définitivement.${u.sso ? ' Si tu reviens par le portail, un compte neuf et vide sera créé.' : ''}</p>
          ${u.hasPassword ? '<label class="field"><span>Mot de passe</span><input name="password" type="password" autocomplete="current-password" required></label>' : '<label class="check"><input type="checkbox" name="confirm" required><span>Je veux supprimer mon compte et tout ce qu’il contient.</span></label>'}
          <button class="btn btn-danger" type="submit">Supprimer définitivement</button>
        </form>
      </details>
    </section>
  </div>`;

  $('[data-social]', el).addEventListener('change', async (e) => {
    const box = e.target;
    box.disabled = true;
    try {
      state.me = await api.patch('/me', { social: box.checked });
      toast(box.checked ? 'Tu es visible pour les personnes qui ont aussi activé cette option.' : 'Tu n’es plus visible.');
    } catch (err) {
      box.checked = !box.checked;
      toastError(err);
    } finally {
      box.disabled = false;
    }
  });
  // Notifications par e-mail : la section n'apparaît que si l'instance sait en envoyer (ou si la personne en reçoit déjà).
  const mailBox = $('[data-mail]', el);
  const mailForm = $('[data-form=mail]', el);
  api
    .get('/me/mail')
    .then((m) => {
      if (!m.available && m.mode === 'off') return;
      mailBox.hidden = false;
      mailForm.mode.value = m.mode;
      $('[data-mail-note]', el).textContent = `Les messages partent à ${m.email}. La première fois, un lien de confirmation t'est envoyé. Chaque e-mail permet aussi de se désinscrire.${m.available ? '' : " L'envoi est actuellement suspendu sur cette instance."}`;
    })
    .catch(() => {});
  mailForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = mailForm.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const r = await api.put('/me/mail', { mode: mailForm.mode.value });
      if (r.pending) {
        mailForm.mode.value = r.mode;
        toast(`Un e-mail de confirmation vient de partir à ${r.email}. Ouvre son lien pour activer les notifications.`);
      } else toast('Enregistré.');
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
  $('[data-form=limits]', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const keys = $$('input[name=key]:checked', f).map((i) => i.value);
      state.me = await api.patch('/me', { limits: { keys, words: f.words.value.split(',') } });
      toast('Enregistré.');
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
  el.querySelector('[data-form=profile]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      state.me = await api.patch('/me', { name: f.name.value, language: f.language.value, prefs: { currency: f.currency.value } });
      toast('Profil enregistré.');
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
  $('[data-share-name]', el)?.addEventListener('change', async (e) => {
    try {
      state.me = await api.patch('/me', { prefs: { shareShowName: e.target.checked } });
      toast('Enregistré.');
    } catch (err) {
      e.target.checked = !e.target.checked;
      toastError(err);
    }
  });
  $('[data-steam-disconnect]', el)?.addEventListener('click', async () => {
    try {
      state.me = await api.del('/me/steam');
      toast('Compte Steam déconnecté.');
      render(el);
    } catch (err) {
      toastError(err);
    }
  });
  $('[data-form=steam]', el)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    const status = $('[data-steam-status]', f);
    btn.disabled = true;
    status.textContent = 'Connexion à Steam…';
    try {
      await api.stream(
        '/me/steam/import',
        { profile: f.profile.value.trim() },
        (ev) => {
          if (ev.type === 'progress') status.textContent = `Analyse : ${ev.done}/${ev.total} (${ev.current || ''})`;
          else if (ev.type === 'done') {
            state.me = ev.me;
            status.textContent = `Terminé : ${ev.imported} importé(s), ${ev.skipped} ignoré(s)${ev.notFound?.length ? `, ${ev.notFound.length} introuvable(s)` : ''}.`;
            toast('Bibliothèque Steam synchronisée.');
          } else if (ev.type === 'error') {
            status.textContent = ev.message;
            toastError(ev.message);
          }
        }
      );
    } catch (err) {
      status.textContent = err.message;
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
  el.querySelector('[data-form=password]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const r = await api.post('/me/password', { current: f.current?.value, password: f.password.value });
      f.reset();
      toast(r.revoked ? `Mot de passe changé. ${r.revoked} autre(s) session(s) déconnectée(s).` : 'Mot de passe enregistré.');
      if (!state.me.user.hasPassword) {
        state.me = await api.get('/auth/me');
        render(el);
      }
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
  $('[data-form=email]', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const r = await api.post('/me/email', { email: f.email.value, current: f.current?.value });
      state.me = r;
      toast(r.revoked ? `Adresse changée. ${r.revoked} autre(s) appareil(s) déconnecté(s).` : 'Adresse changée.');
      render(el);
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
  $('[data-form=link]', el)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!confirm('Reprendre ce compte ? Le compte actuel du portail y sera fondu.')) return;
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      state.me = await api.post('/me/link', { email: f.email.value, password: f.password.value });
      toast(`Compte repris : bon retour, ${state.me.user.name}.`);
      location.reload();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  });
  mountSessions($('[data-sessions]', el));
  el.querySelector('[data-form=delete]').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!confirm('Supprimer ton compte pour de bon ?')) return;
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api.del('/me', e.target.password ? { password: e.target.password.value } : { confirm: e.target.confirm.checked });
      location.hash = '#/';
      location.reload();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  });
  bindTastes($('#machines', el), async ({ platforms }) => {
    try {
      state.me = await api.patch('/me', { platforms });
    } catch (err) {
      toastError(err);
    }
  });
  $('[data-form=import]', el).addEventListener('submit', (e) => {
    e.preventDefault();
    runImport(e.target, $('[data-import]', el));
  });
  // Invité de la démonstration : les fonctions réservées aux comptes laissent place à l'invitation à en créer un.
  if (u.guest) {
    for (const s of el.querySelectorAll('#autres, #notifications, #connexion, #import, #steam-import, [data-engines]')) (s.closest('section') || s).remove();
    $('.h-page', el).insertAdjacentHTML(
      'afterend',
      `<section class="panel"><h2>Tu es en mode essai</h2>
        <p class="muted">Ce compte d'essai disparaît après ${u.guestTtlHours || 24} h sans visite. Avec un vrai compte, tu gardes tes avis, tes listes et tes recherches, et tu as accès à l'import de ta bibliothèque, au partage et au jeu à plusieurs.</p>
        <button type="button" class="btn btn-lamp" data-convert>Crée un compte pour garder ton profil</button></section>`
    );
  }
  const box = $('[data-engines]', el);
  if (box) {
    const { engines } = await api.get('/me/engines');
    await mountEngines(box, { base: '/me/engines', engines, onChange: async () => (state.me = await api.get('/auth/me')) });
  }
}

// ---------------------------------------------------------------- appareils connectés

async function mountSessions(box) {
  let sessions;
  try {
    ({ sessions } = await api.get('/me/sessions'));
  } catch (err) {
    box.removeAttribute('aria-busy');
    box.innerHTML = `<p class="muted small">${esc(err.message)}</p>`;
    return;
  }
  box.removeAttribute('aria-busy');
  const others = sessions.filter((s) => !s.current).length;
  box.innerHTML = `<ul class="sessions">${sessions
    .map(
      (s) => `<li data-id="${s.id}">
        <span class="sessions-icon" aria-hidden="true">${icon('screen')}</span>
        <span class="sessions-text"><b>${esc(s.device)}${s.current ? ' <em>cet appareil</em>' : ''}</b>
        <small>${s.portal ? 'Par le portail · ' : ''}actif ${esc(timeAgo(s.lastUsedAt))} · connecté le ${esc(shortDate(s.createdAt.replace(' ', 'T') + 'Z'))}</small></span>
        ${s.current ? '' : '<button type="button" class="link danger" data-out>Déconnecter</button>'}
      </li>`
    )
    .join('')}</ul>
    ${others > 1 ? `<button type="button" class="btn btn-ghost btn-sm" data-out-all>Déconnecter les ${others} autres appareils</button>` : ''}`;
  box.onclick = async (e) => {
      const one = e.target.closest('[data-out]');
      const all = e.target.closest('[data-out-all]');
      const btn = one || all;
      if (!btn) return;
      btn.disabled = true;
      try {
        if (one) await api.del(`/me/sessions/${one.closest('[data-id]').dataset.id}`);
        else await api.del('/me/sessions');
        toast(one ? 'Appareil déconnecté.' : 'Autres appareils déconnectés.');
      } catch (err) {
        toastError(err);
      }
      mountSessions(box);
  };
}

// ---------------------------------------------------------------- import

async function runImport(form, box) {
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true;
  box.hidden = false;
  box.innerHTML = '<p>Lecture du fichier…</p>';
  try {
    const file = form.file.files[0];
    if (file.size > 2_000_000) throw new Error('Fichier trop gros (2 Mo au plus) : découpe-le.');
    await api.stream('/me/import', { text: await file.text() }, (ev) => {
      if (ev.type === 'progress') {
        if (!$('progress', box)) box.innerHTML = `<p>${nf(ev.total)} jeu${ev.total > 1 ? 'x' : ''} à retrouver sur RAWG…</p><progress max="${ev.total}" value="0"></progress>`;
        $('progress', box).value = ev.done;
      } else if (ev.type === 'error') throw new ApiError(ev.status || 500, ev.message);
      else if (ev.type === 'done') {
        if (ev.me) state.me = ev.me;
        const n = ev.imported;
        const m = ev.missingCount;
        box.innerHTML = `<p class="ok-line">${n ? `${nf(n)} jeu${n > 1 ? 'x' : ''} importé${n > 1 ? 's' : ''}.` : 'Aucun jeu importé.'}</p>
          ${m ? `<details><summary>${nf(m)} jeu${m > 1 ? 'x' : ''} introuvable${m > 1 ? 's' : ''} sur RAWG</summary><p class="small muted">${ev.missing.map(esc).join(' · ')}${m > ev.missing.length ? ' …' : ''}</p></details>` : ''}
          <p><a class="link" href="#/liste/gouts">Voir mon profil de goût</a></p>`;
        form.reset();
      }
    });
  } catch (err) {
    box.innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
  } finally {
    btn.disabled = false;
  }
}
