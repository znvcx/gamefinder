// Mode démonstration : comptes invités jetables, plafonds, interdits, passage à un vrai compte et nettoyage.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from './helpers.mjs';
import { catalog } from '../scripts/mock-rawg.mjs';

let app;
let admin;
const hades = catalog.find((g) => g.title === 'Hades').id;
const setDemo = async (values) => {
  const r = await admin.patch('/admin/config', { values });
  assert.equal(r.status, 200, r.text);
};

before(async () => {
  app = await startApp();
  admin = app.client();
  assert.equal((await admin.register('Admin')).status, 201);
});
after(() => app.stop());

test('démonstration fermée par défaut : aucun compte invité', async () => {
  const visitor = app.client();
  assert.equal((await visitor.get('/about')).json.demo, false);
  assert.equal((await visitor.post('/auth/guest')).status, 403);
});

test('un invité arrive sans e-mail, cherche sans IA et ne touche pas aux fonctions réservées', async () => {
  await setDemo({ 'behavior.demoMode': true, 'demo.guestsPerIp': 50 });
  const guest = app.client();
  assert.equal((await guest.get('/about')).json.demo, true);
  const r = await guest.post('/auth/guest');
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.user.guest, true);
  assert.equal(r.json.user.guestTtlHours, 24);
  assert.equal(r.json.ai.available, false);
  assert.equal(r.json.ai.reason, 'demo');
  // Rejouer le bouton ne crée pas un deuxième compte.
  assert.equal((await guest.post('/auth/guest')).json.user.id, r.json.user.id);

  // Des recommandations tout de suite, et la recherche simple marche.
  assert.equal((await guest.get('/home')).status, 200);
  const search = await guest.search({ prompt: 'Un roguelike nerveux' });
  assert.ok(search.items.length > 0);
  assert.equal((await guest.put(`/marks/${hades}`, { rating: 9 })).status, 200);

  for (const [method, p, body] of [
    ['GET', '/admin'],
    ['POST', '/shares', { kind: 'game', target: `g${hades}` }],
    ['POST', '/me/import', { text: 'titre\nCeleste\n' }],
    ['POST', '/me/steam/import', { steamId: 'demo' }],
    ['GET', '/me/engines'],
    ['GET', '/me/mail'],
    ['POST', '/me/password', { current: 'x', password: 'y' }],
    ['POST', '/recos', {}],
    ['POST', '/match', {}],
    ['PATCH', '/me', { social: true }],
  ]) {
    const res = await guest.call(method, p, body);
    assert.equal(res.status, 403, `${method} ${p}`);
  }
  // Les invités n'apparaissent pas parmi les comptes de l'administration.
  const users = (await admin.get('/admin/users')).json.users;
  assert.equal(users.some((u) => u.email.endsWith('@demo.invalid')), false);
  assert.ok((await admin.get('/admin')).json.stats.guests >= 1);
});

test("l'invité garde son essai en créant son compte", async () => {
  const guest = app.client();
  await guest.post('/auth/guest');
  await guest.put(`/marks/${hades}`, { rating: 10 });
  assert.equal((await guest.post('/auth/guest/convert', { name: 'Zoé', email: 'pas-une-adresse', password: 'trois mots sans lien 42' })).status, 400);
  assert.equal((await guest.post('/auth/guest/convert', { name: 'Zoé', email: 'admin@test.fr', password: 'trois mots sans lien 42' })).status, 409);
  const r = await guest.post('/auth/guest/convert', { name: 'Zoé', email: 'zoe@test.fr', password: 'trois mots sans lien 42' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.user.guest, false);
  assert.equal(r.json.user.email, 'zoe@test.fr');
  assert.equal((await guest.get(`/game/${hades}?lite=1`)).json.mark.rating, 10);
  // Les fonctions réservées s'ouvrent, et la connexion classique marche.
  assert.equal((await guest.post('/shares', { kind: 'game', target: `g${hades}` })).status, 201);
  assert.equal((await guest.post('/auth/guest/convert', { name: 'Zoé', email: 'zoe2@test.fr', password: 'trois mots sans lien 42' })).status, 400);
  assert.equal((await app.client().post('/auth/login', { email: 'zoe@test.fr', password: 'trois mots sans lien 42' })).status, 200);
});

test('plafonds : par adresse IP, puis pour toute la journée', async () => {
  await setDemo({ 'demo.guestsPerIp': 1 });
  // Le compteur par adresse a déjà servi plus haut : la limite basse est tout de suite atteinte.
  const r = await app.client().post('/auth/guest');
  assert.equal(r.status, 429);
  assert.match(r.json.error, /plusieurs essais/);

  await setDemo({ 'demo.guestsPerIp': 100, 'demo.maxGuestsPerDay': 1 });
  const full = await app.client().post('/auth/guest');
  assert.equal(full.status, 429);
  assert.match(full.json.error, /complète/);
});

test('les recherches des invités sont plafonnées par adresse IP', async () => {
  await setDemo({ 'demo.maxGuestsPerDay': 1000, 'demo.searchesPerHour': 1 });
  const guest = app.client();
  assert.equal((await guest.post('/auth/guest')).status, 201);
  // Une recherche a déjà été faite depuis cette adresse par un invité : la suivante est refusée.
  const res = await guest.post('/search', { prompt: 'Un jeu calme' });
  assert.equal(res.status, 429);
  assert.match(res.json.error, /démonstration/);
});

test('nettoyage : les invités inactifs ou sans session disparaissent avec leurs données', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamefinder-demo-'));
  process.env.DATA_DIR = dir;
  const { q, now, uuid } = await import('../src/db/index.js');
  const { purgeGuests } = await import('../src/services/demo.js');
  const { enginesFor } = await import('../src/services/engines.js');
  const add = (guest, lastSeen, session) => {
    const id = Number(q.run("INSERT INTO users (uuid, email, name, password_hash, guest, last_seen_at) VALUES (?, ?, 'X', '', ?, ?)", uuid(), `${uuid()}@t.fr`, guest, lastSeen).lastInsertRowid);
    if (session) q.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', uuid(), id, now(3600_000));
    q.run('INSERT INTO marks (user_id, game_id, played, rating) VALUES (?, 1, 1, 8)', id);
    return id;
  };
  const fresh = add(1, now(), true);
  const idle = add(1, now(-30 * 3600_000), true);
  const noSession = add(1, now(), false);
  const member = add(0, now(-90 * 86_400_000), false);
  assert.equal(purgeGuests(), 2);
  const left = q.all('SELECT id FROM users').map((u) => u.id);
  assert.deepEqual(left.sort(), [fresh, member].sort());
  assert.equal(q.one('SELECT COUNT(*) AS n FROM marks WHERE user_id IN (?, ?)', idle, noSession).n, 0);

  // Sans IA pour les invités : aucun moteur, quel que soit le reste.
  assert.equal(enginesFor({ id: fresh, guest: 1, role: 'user' }).reason, 'demo');
  // Même si l'IA invité est activée avec un quota à 0, le motif reste 'demo' (pas 'quota' sans limite affichable).
  const { setSetting } = await import('../src/services/settings.js');
  setSetting('demo.allowAi', true);
  setSetting('demo.guestQuota', 0);
  assert.equal(enginesFor({ id: fresh, guest: 1, role: 'user' }).reason, 'demo');
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  } catch {}
});

test('toute route modifiante protégée est classée « invité autorisé » ou « refusé »', async () => {
  const routesDir = path.resolve(import.meta.dirname, '..', 'src', 'routes');
  // Routes modifiantes volontairement ouvertes aux invités de démonstration (avec leur préfixe monté dans server.js).
  const GUEST_ALLOWED = new Set([
    'POST /search',
    'DELETE /search/:id',
    'DELETE /search',
    'POST /lists',
    'PATCH /lists/:id',
    'DELETE /lists/:id',
    'PUT /lists/:id/items/:game',
    'DELETE /lists/:id/items/:game',
    'PATCH /me',
    'DELETE /me',
    'DELETE /me/sessions/:id',
    'DELETE /me/sessions',
    'PUT /me/targets/:gameId',
    'DELETE /me/targets/:gameId',
    'POST /me/onboarding-event',
    'PUT /progress/:id',
    'DELETE /progress/:id',
    'POST /alerts/read',
    'POST /choose',
    'POST /verdict/:id',
    'POST /program',
    'POST /game/:id/translate',
    'PUT /marks/:id',
    'POST /welcome',
  ]);
  const MOUNT_PREFIX = {
    'admin.js': '/admin',
    'shares.js': '/shares',
    'me.js': '/me',
    'lists.js': '/lists',
    'search.js': '/search',
    'play.js': '',
    'catalog.js': '',
  };
  const foundDenied = [];
  const unclassified = [];
  for (const [file, prefix] of Object.entries(MOUNT_PREFIX)) {
    const src = fs.readFileSync(path.join(routesDir, file), 'utf8');
    const wholeDenied = /router\.use\(\s*denyGuests\s*\)/.test(src);
    const deniedPrefixes = [...src.matchAll(/router\.use\(\s*\[([^\]]+)\]\s*,\s*denyGuests\s*\)/g)]
      .flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
    for (const m of src.matchAll(/^router\.(post|put|patch|delete)\(\s*'([^']+)'/gm)) {
      const method = m[1].toUpperCase();
      const sub = m[2];
      const full = `${prefix}${sub === '/' ? '' : sub}` || '/';
      const isDenied = wholeDenied || deniedPrefixes.some((p) => sub === p || sub.startsWith(`${p}/`));
      if (isDenied) {
        foundDenied.push(`${method} ${full}`);
      } else if (!GUEST_ALLOWED.has(`${method} ${full}`)) {
        unclassified.push(`${method} ${full} (${file})`);
      }
    }
  }
  assert.ok(foundDenied.length > 0, 'des routes refusées aux invités doivent être déclarées sur les routeurs');
  assert.deepEqual(unclassified, [], `routes modifiantes non classées pour les invités : ${unclassified.join(', ')}`);
});
