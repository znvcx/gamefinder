// Alertes de prix, de la lecture des prix à la notification : franchissement d'un prix cible, réarmement et promotions qui reviennent.
import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gamefinder-alerts-'));
process.env.APP_SECRET = 'test-secret-assez-long-pour-ne-pas-avertir-du-tout';
process.env.RAWG_API_KEY = 'mock';
process.env.RAWG_BASE_URL = 'http://rawg.invalid';
process.env.CHEAPSHARK_BASE_URL = 'http://shark.invalid';
process.env.FX_BASE_URL = 'http://fx.invalid';

const GAME = 7;
let price = 20;
// Faux services : une seule fiche et une seule offre, au prix du moment.
mock.method(globalThis, 'fetch', async (input) => {
  const url = new URL(String(input));
  if (url.hostname === 'fx.invalid') return Response.json({ date: '2030-01-01', rates: { EUR: 0.9, CHF: 0.85 } });
  if (url.hostname === 'rawg.invalid' && url.pathname === `/games/${GAME}`) {
    return Response.json({ id: GAME, slug: 'hades', name: 'Hades', released: '2020-09-17', genres: [], tags: [], platforms: [{ platform: { id: 4, name: 'PC', slug: 'pc' } }] });
  }
  if (url.hostname === 'shark.invalid') {
    if (url.pathname === '/stores') return Response.json([{ storeID: '1', storeName: 'Steam' }]);
    if (url.searchParams.has('ids')) {
      return Response.json({ 70: { cheapestPriceEver: { price: '5.00' }, deals: [{ storeID: '1', dealID: 'offre', price: price.toFixed(2), retailPrice: '25.00', savings: '0' }] } });
    }
    return Response.json([{ gameID: '70', external: 'Hades' }]);
  }
  return new Response('{}', { status: 404 });
});

const { q, db } = await import('../src/db/index.js');
const { refreshAlerts } = await import('../src/services/alerts.js');

after(() => {
  mock.timers.reset();
  mock.restoreAll();
  db.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const HOUR = 3600_000;
mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-01-01T08:00:00Z') });

function follower(name, target = null) {
  const id = Number(q.run('INSERT INTO users (uuid, email, name, password_hash, prefs) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID(), `${name}@test.fr`, name, 'x', JSON.stringify({ currency: 'USD' })).lastInsertRowid);
  q.run('INSERT INTO marks (user_id, game_id, wishlist) VALUES (?, ?, 1)', id, GAME);
  if (target) q.run("INSERT INTO price_targets (user_id, game_id, target, currency, only_low, armed, created_at) VALUES (?, ?, ?, 'USD', 0, 1, '2030-01-01')", id, GAME, target);
  return q.one('SELECT * FROM users WHERE id = ?', id);
}
/** Laisse passer du temps, puis relève le prix demandé. */
async function visit(user, newPrice, hours = 24) {
  mock.timers.setTime(Date.now() + hours * HOUR);
  price = newPrice;
  await refreshAlerts(user);
}
const count = (user, prefix) => q.one('SELECT COUNT(*) AS n FROM alerts WHERE user_id = ? AND key LIKE ?', user.id, `${prefix}%`).n;
const armed = (user) => q.one('SELECT armed FROM price_targets WHERE user_id = ?', user.id).armed;

test('prix cible : une alerte par franchissement, même si la promotion revient au même prix', async () => {
  const user = follower('cible', 15);
  await visit(user, 20);
  assert.equal(count(user, ''), 0, 'premier relevé : rien à annoncer');

  await visit(user, 12);
  assert.equal(count(user, 'target:'), 1);
  assert.equal(armed(user), 0);
  await visit(user, 12);
  assert.equal(count(user, 'target:'), 1, 'toujours sous la cible : pas de répétition');

  await visit(user, 20);
  assert.equal(armed(user), 1, 'remonté au-dessus : la cible est réarmée');
  await visit(user, 12);
  assert.equal(count(user, 'target:'), 2, 'nouvelle promotion au même prix : nouvelle alerte');
  assert.equal(armed(user), 0);
});

test('baisse de prix : une promotion qui revient est annoncée, un prix stable ne l’est pas', async () => {
  const user = follower('baisse');
  for (const [p, expected] of [[20, 0], [12, 1], [12, 1], [20, 1], [12, 2]]) {
    await visit(user, p);
    assert.equal(count(user, 'price:'), expected, `prix relevé : ${p}`);
  }
});

test('un prix qui oscille dans la même journée n’est annoncé qu’une fois', async () => {
  const user = follower('oscille', 15);
  // Un relevé toutes les six heures à partir de minuit (UTC) : les quatre tombent le même jour.
  mock.timers.setTime(Date.parse('2030-02-28T18:00:00Z'));
  for (const p of [20, 12, 20]) await visit(user, p, 6);
  assert.equal(armed(user), 1);
  await visit(user, 12, 6);
  assert.equal(armed(user), 0);
  assert.equal(new Date().toISOString().slice(0, 10), '2030-03-01');
  assert.equal(count(user, 'target:'), 1);
  assert.equal(count(user, 'price:'), 1);
});

test('une alerte du jour enregistrée sans date, avant la mise à jour, n’est pas répétée', async () => {
  const user = follower('ancienne', 15);
  mock.timers.setTime(Date.parse('2030-04-01T00:00:00Z'));
  for (const kind of ['target', 'price']) {
    q.run("INSERT INTO alerts (user_id, key, message, link, created_at) VALUES (?, ?, 'x', '#/j/7', '2030-04-01 00:00:00')", user.id, `${kind}:g${GAME}:12`);
  }
  await visit(user, 20, 6);
  await visit(user, 12, 6);
  assert.equal(armed(user), 0);
  assert.equal(count(user, 'target:'), 1);
  assert.equal(count(user, 'price:'), 1);

  // Un autre jour, la promotion qui revient est bien annoncée.
  await visit(user, 20);
  await visit(user, 12);
  assert.equal(count(user, 'target:'), 2);
  assert.equal(count(user, 'price:'), 2);
});
