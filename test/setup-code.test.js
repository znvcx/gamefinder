// Le premier compte n'est administrateur qu'avec le code d'installation, s'il y en a un.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.mjs';

test('code d’installation', async () => {
  const app = await startApp({ SETUP_CODE: 'CodeInstall42', ALLOW_REGISTRATION: 'false' });
  try {
    const body = { email: 'a@test.fr', name: 'Alix', password: 'trois mots sans lien 42' };
    assert.ok((await app.client().post('/auth/register', { ...body, setupCode: 'faux' })).status >= 400);
    const r = await app.client().post('/auth/register', { ...body, setupCode: 'CodeInstall42' });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.user.role, 'admin');
  } finally {
    await app.stop();
  }
});
