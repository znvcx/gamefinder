// Comme derrière YunoHost : sous-dossier, code d'installation et connexion par le portail.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.mjs';

let app;
before(async () => {
  app = await startApp({ BASE_PATH: '/gamefinder', SETUP_CODE: 'CodeInstall42', SECURE_COOKIES: 'true', SSO_HEADER: 'ynh_user', SSO_EMAIL_HEADER: 'ynh_user_email', SSO_NAME_HEADER: 'ynh_user_fullname', SSO_ADMINS: 'camille' });
});
after(() => app.stop());

const portal = (user) => fetch(`${app.base}/api/auth/me`, { headers: { ynh_user: user, ynh_user_email: `${user}@exemple.org`, ynh_user_fullname: user } });

test('portail : compte créé à la première visite, administrateur désigné', async () => {
  const res = await portal('camille');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.role, 'admin');
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /Path=\/gamefinder/);
  assert.match(cookie, /Secure/);
  assert.notEqual((await (await portal('noa')).json()).user.role, 'admin');
});

test('sans en-tête du portail : personne n’est connecté', async () => {
  assert.equal((await fetch(`${app.base}/api/auth/me`)).status, 401);
});

test('l’interface n’utilise que des adresses relatives', async () => {
  const html = await (await fetch(`${app.base}/`)).text();
  assert.deepEqual(html.match(/(?:src|href)="\/(?!\/)[^"]*"/g), null);
});

test('rattachement au compte classique : prix cibles conservés pour les envies, ignorés si déjà joué', async () => {
  const classic = app.client();
  assert.equal((await classic.register('Ancien')).status, 201);
  // Jeu 1000 déjà joué sur l'ancien compte ; jeu 1001 inconnu de l'ancien compte.
  assert.equal((await classic.put('/marks/1000', { played: true })).status, 200);

  const ssoHeaders = { 'content-type': 'application/json', 'x-gamefinder': '1', ynh_user: 'alex', ynh_user_email: 'alex@exemple.org', ynh_user_fullname: 'Alex' };
  const sso = async (method, p, body) => {
    const res = await fetch(`${app.base}/api${p}`, { method, headers: ssoHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  assert.equal((await sso('PUT', '/marks/1000', { wishlist: true })).status, 200);
  assert.equal((await sso('PUT', '/me/targets/1000', { target: 12 })).status, 200);
  assert.equal((await sso('PUT', '/marks/1001', { wishlist: true })).status, 200);
  assert.equal((await sso('PUT', '/me/targets/1001', { target: 15 })).status, 200);

  const linked = await sso('POST', '/me/link', { email: 'ancien@test.fr', password: 'trois mots sans lien 42' });
  assert.equal(linked.status, 200);

  const targets = await sso('GET', '/me/targets');
  assert.equal(targets.status, 200);
  assert.deepEqual(targets.json.targets.map((t) => ({ gameId: t.gameId, target: t.target })), [{ gameId: 1001, target: 15 }]);
});
