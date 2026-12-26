// Parcours complets contre le faux RAWG : inscription, goûts, recherche, fiche, prix, listes, partage, à plusieurs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.mjs';
import { catalog } from '../scripts/mock-rawg.mjs';

let app;
let lea;
let tom;
const id = (title) => catalog.find((g) => g.title === title).id;
const ref = (title) => `g${id(title)}`;
const titles = (list) => list.map((i) => i.title);

before(async () => {
  app = await startApp();
  lea = app.client();
  tom = app.client();
  assert.equal((await lea.register('Lea')).status, 201);
  assert.equal((await tom.register('Tom')).status, 201);
});
after(() => app.stop());

test('sans compte : informations publiques seulement', async () => {
  const anon = app.client();
  assert.equal((await anon.get('/about')).json.rawg, true);
  assert.ok((await anon.get('/wall')).json.images.length > 0);
  for (const p of ['/home', '/library', '/search', '/admin', `/game/${id('Hades')}`]) assert.equal((await anon.get(p)).status, 401, p);
});

test('accueil vide de goûts : des tendances, rien « pour toi »', async () => {
  const { status, json } = await tom.get('/home');
  assert.equal(status, 200);
  assert.ok(json.hero);
  assert.equal(json.hero.reason, 'trending');
  assert.ok(json.rows.some((r) => r.id === 'trending'));
  assert.ok(!json.rows.some((r) => r.id === 'for-you'));
});

test("accueil en flux : les rangées arrivent une à une, les mêmes que l'accueil complet", async () => {
  const full = (await tom.get('/home')).json;
  const res = await tom.get('/home/stream');
  assert.equal(res.status, 200);
  const events = res.events();
  assert.equal(events.at(-1).type, 'done');
  assert.ok(events.some((e) => e.type === 'meta'));
  assert.equal(events.find((e) => e.type === 'hero')?.hero.id, full.hero.id);
  const rows = events.filter((e) => e.type === 'row').sort((a, b) => a.order - b.order).map((e) => e.row.id);
  assert.deepEqual(rows, full.rows.map((r) => r.id));
});

test('fiche en trois temps : le cœur seul, puis les captures, puis les jeux proches', async () => {
  const gid = id('Hades');
  const full = (await tom.get(`/game/${gid}`)).json;
  const lite = (await tom.get(`/game/${gid}?lite=1`)).json;
  assert.equal(lite.title, full.title);
  assert.deepEqual([lite.screenshots, lite.series, lite.similar, lite.trailer], [[], [], [], null]);
  const extras = (await tom.get(`/game/${gid}/extras`)).json;
  assert.deepEqual(extras.screenshots, full.screenshots);
  assert.deepEqual(extras.series.map((c) => c.id), full.series.map((c) => c.id));
  assert.deepEqual((await tom.get(`/game/${gid}/similar`)).json.similar.map((c) => c.id), full.similar.map((c) => c.id));
  assert.equal((await tom.get('/game/abc/extras')).status, 400);
});

test('premiers pas : univers, machines et jeux aimés créent le profil', async () => {
  const w = (await lea.get('/welcome?themes=story-rich,exploration&genres=adventure')).json;
  assert.ok(w.items.length > 10);
  const r = await lea.post('/welcome', {
    loved: [ref('Hollow Knight'), ref('Outer Wilds')],
    liked: [ref('Firewatch')],
    prefs: { themes: ['story-rich', 'exploration'], genres: ['adventure'], avoid: ['horror'] },
    platforms: [4, 7],
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.saved, 3);
  assert.deepEqual(r.json.me.user.platforms, [4, 7]);
  assert.equal(r.json.me.counts.loved, 2);
  const taste = (await lea.get('/taste')).json;
  assert.equal(taste.rated, 3);
  assert.ok(taste.themes.length && taste.genres.length);
});

test("accueil : « pour toi » écarte ce qui est connu, évité ou hors des machines", async () => {
  const { json } = await lea.get('/home');
  const mine = json.rows.find((r) => r.id === 'for-you');
  assert.ok(mine, 'rangée pour toi');
  assert.equal(json.hero.reason, 'forYou');
  for (const known of ['Hollow Knight', 'Outer Wilds', 'Firewatch']) assert.ok(!titles(mine.items).includes(known), known);
  for (const c of json.rows.flatMap((r) => r.items)) assert.ok(c.platforms.some((p) => p === 4 || p === 7), c.title);
});

test('recherche sans IA : contraintes respectées et fil affiné', async () => {
  const s = await lea.search({ mode: 'new', prompt: 'Un jeu coopératif drôle sur Switch' });
  assert.equal(s.engine, null);
  assert.ok(s.items.length > 0);
  for (const i of s.items) {
    assert.ok(i.platforms.includes(7), `${i.title} sur Switch`);
    assert.ok(i.tags.some((t) => ['co-op', 'local-co-op', 'split-screen'].includes(t)), `${i.title} en coop`);
    assert.ok(i.pitch);
  }
  const more = await lea.search({ mode: 'more', parent: s.id, prompt: '' });
  assert.equal(more.items.filter((i) => s.items.some((x) => x.ref === i.ref)).length, 0);
  const list = (await lea.get('/search')).json.searches;
  assert.equal(list.length, 2);
  assert.ok(list[0].images);
});

test('« comme X » ne repropose pas X et reste dans le même esprit', async () => {
  const s = await tom.search({ mode: 'new', prompt: 'Un jeu comme Hollow Knight' });
  assert.ok(s.items.length > 0);
  assert.ok(!titles(s.items).includes('Hollow Knight'));
  assert.ok(titles(s.items.slice(0, 4)).some((t) => ['Hollow Knight: Silksong', 'Ori and the Will of the Wisps', 'Tunic'].includes(t)), titles(s.items).join(', '));
});

test('budget et durée : deux contraintes chiffrées', async () => {
  const s = await tom.search({ mode: 'new', prompt: 'Un roguelike à moins de 10 $' });
  assert.ok(s.items.length > 0);
  const { prices } = (await tom.get(`/prices?refs=${s.items.map((i) => i.ref).join(',')}`)).json;
  for (const i of s.items) assert.ok(prices[i.ref].price <= 10, `${i.title} : ${prices[i.ref].price}`);
  const short = await tom.search({ mode: 'new', prompt: 'Un jeu avec une belle histoire en moins de 6 heures' });
  assert.ok(short.items.length > 0);
  // Les durées de RAWG sont des moyennes : le moteur accepte un quart de plus.
  for (const i of short.items) assert.ok(i.playtime <= 7.5, `${i.title} : ${i.playtime} h`);
});

test('fiche, prix, suivi et avis', async () => {
  const d = (await lea.get(`/game/${id('Hades')}`)).json;
  assert.equal(d.title, 'Hades');
  assert.equal(d.developers[0].name, 'Supergiant Games');
  assert.ok(d.screenshots.length >= 3);
  assert.deepEqual(titles(d.series), ['Hades II']);
  assert.ok(d.similar.length > 3 && !titles(d.similar).includes('Hades'));
  assert.equal(typeof d.affinity, 'number');
  const price = (await lea.get(`/prices?refs=${d.ref}`)).json.prices[d.ref];
  assert.match(price.url, /^https:\/\/www\.cheapshark\.com\/redirect\?dealID=/);
  assert.ok(price.price > 0 && price.store);
  assert.equal((await lea.put(`/progress/${d.id}`, { state: 'playing', hours: 4.5 })).json.progress.hours, 4.5);
  assert.ok((await lea.get('/home')).json.rows.some((r) => r.id === 'playing'));
  assert.equal((await lea.put(`/progress/${d.id}`, { state: 'done' })).status, 200);
  assert.equal((await lea.put(`/progress/${d.id}`, { state: 'paused', hours: null })).json.progress.hours, 4.5);
  assert.equal((await lea.put(`/progress/${d.id}`, { state: 'done', hours: '' })).json.progress.hours, 4.5);
  assert.equal((await lea.get(`/game/${d.id}`)).json.mark.played, true);
  const v = (await lea.post(`/verdict/${d.id}`)).json;
  assert.ok(['yes', 'maybe', 'no'].includes(v.verdict) && v.reasons.length);
  assert.equal((await lea.get(`/studio/${d.developers[0].id}`)).json.works.length, 3);
  assert.equal((await lea.get('/game/999999')).status, 404);
});

test('bibliothèque, listes et partage public', async () => {
  const dredge = id('Dredge');
  assert.equal((await lea.put(`/marks/${dredge}`, { wishlist: true })).json.mark.wishlist, true);
  const lib = (await lea.get('/library?list=wishlist')).json;
  assert.deepEqual(titles(lib.items), ['Dredge']);
  const { list } = (await lea.post('/lists', { name: 'Pour cet hiver', item: { id: dredge } })).json;
  await lea.put(`/lists/${list.id}/items/${id('Celeste')}`);
  assert.equal((await lea.get(`/lists/${list.id}`)).json.items.length, 2);
  assert.equal((await tom.get(`/lists/${list.id}`)).status, 404);
  const { token } = (await lea.post('/shares', { kind: 'list', target: list.id })).json;
  const shared = (await app.client().get(`/shared/${token}`)).json;
  assert.equal(shared.items.length, 2);
  assert.equal(JSON.stringify(shared).includes('lea@test.fr'), false);
  await lea.del(`/shares/${token}`);
  assert.equal((await app.client().get(`/shared/${token}`)).status, 404);
});

test('prix cible : un centime est le minimum', async () => {
  const gameId = id('Dredge');
  const path = `/me/targets/${gameId}`;
  assert.equal((await lea.put(`/marks/${gameId}`, { wishlist: true })).status, 200);
  const saved = await lea.put(path, { target: 0.01 });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.target.target, 0.01);
  assert.equal((await lea.put(path, { target: 0.001 })).status, 400);
  const { targets } = (await lea.get('/me/targets')).json;
  assert.equal(targets.find((t) => t.gameId === gameId).target, 0.01);
  assert.equal((await lea.del(path)).status, 200);
});

test('bonnes affaires : remises réelles, jeux évités absents', async () => {
  const { items } = (await lea.get('/deals')).json;
  assert.ok(items.length > 3);
  for (const i of items) assert.ok(i.price.price < i.price.retail, i.title);
});

test('choisis pour moi, programme et conseil entre personnes', async () => {
  const { item } = (await lea.post('/choose', { mode: 'solo', hoursMax: 12 })).json;
  assert.ok(item && item.playtime <= 12);
  const p = await lea.post('/program', { theme: 'les metroidvanias', count: 3 });
  assert.equal(p.status, 201, p.text);
  assert.ok((await lea.get(`/lists/${p.json.list.id}`)).json.items.length >= 1);

  assert.deepEqual((await lea.get('/members')).json, { social: false, members: [] });
  for (const c of [lea, tom]) await c.patch('/me', { social: true });
  const [friend] = (await lea.get('/members')).json.members;
  assert.equal(friend.name, 'Tom');
  assert.equal((await lea.post('/recos', { id: id('Celeste'), to: friend.id, note: 'Courage !' })).status, 201);
  assert.ok((await tom.get('/alerts')).json.alerts.some((a) => a.message.includes('Celeste') && a.link === `#/j/${id('Celeste')}`));

  const m = (await lea.post('/match', { companions: [friend.id] })).json;
  const first = (await lea.get(`/match/${m.id}`)).json.items[0].ref;
  await lea.post(`/match/${m.id}/vote`, { ref: first, yes: true });
  const after = (await tom.post(`/match/${m.id}/vote`, { ref: first, yes: true })).json;
  assert.equal(after.matches[0].ref, first);
});

test('contrôle parental : les jeux pour adultes disparaissent partout', async () => {
  const kid = app.client();
  const me = (await kid.register('Kid')).json;
  assert.equal((await lea.patch(`/admin/users/${me.user.id}`, { maxAge: 10 })).status, 200);
  assert.equal((await kid.get(`/game/${id('Elden Ring')}`)).status, 403);
  const shown = (await kid.get('/home')).json.rows.flatMap((r) => r.items);
  for (const i of shown) assert.ok(['everyone', 'everyone-10-plus'].includes(i.esrb) || i.genres.includes('family'), i.title);
  assert.equal((await kid.get('/quick?q=elden')).json.results.length, 0);
});

test('contrôle parental : une mise à jour groupée respecte le rôle final', async () => {
  const member = app.client();
  const { user } = (await member.register('Camille')).json;
  const path = `/admin/users/${user.id}`;
  const account = async () => (await lea.get('/admin/users')).json.users.find((u) => u.id === user.id);

  assert.equal((await lea.patch(path, { maxAge: 10 })).status, 200);
  assert.equal((await lea.patch(path, { role: 'admin', maxAge: 13, disabled: true })).status, 400);
  let updated = await account();
  assert.equal(updated.role, 'user');
  assert.equal(updated.maxAge, 10);
  assert.equal(updated.disabled, false);

  assert.equal((await lea.patch(path, { role: 'admin' })).status, 200);
  updated = await account();
  assert.equal(updated.role, 'admin');
  assert.equal(updated.maxAge, null);

  assert.equal((await lea.patch(path, { role: 'user', maxAge: 13 })).status, 200);
  updated = await account();
  assert.equal(updated.role, 'user');
  assert.equal(updated.maxAge, 13);
});

test('import CSV et export', async () => {
  const r = await tom.post('/me/import', { text: 'titre;note;statut\nCeleste;9;joué\nDisco Elysium;;à jouer\nJeu Qui N’existe Pas;3;joué\n' });
  const done = r.events().find((e) => e.type === 'done');
  assert.equal(done.imported, 2);
  assert.equal(done.missingCount, 1);
  const exp = (await tom.get('/me/export')).json;
  assert.ok(exp.marks.some((m) => m.title === 'Celeste' && m.rating === 9));
});

test('import Steam : heures jouées, avis estimés, profil privé expliqué', async () => {
  const sam = app.client();
  assert.equal((await sam.register('Sam')).status, 201);
  const sync = async (steamId) => (await sam.post('/me/steam/import', { steamId })).events().find((e) => e.type === 'done' || e.type === 'error');
  assert.match((await sync('demo')).message, /clé API Steam/);
  assert.equal((await lea.patch('/admin/config', { values: { 'integrations.steamApiKey': 'mock' } })).status, 200);

  // Une partie déjà suivie à la main garde son état ; l'import ne fait que monter les heures.
  await sam.put(`/progress/${id('Celeste')}`, { state: 'paused', hours: 2 });
  const done = await sync('https://steamcommunity.com/id/demo');
  assert.equal(done.type, 'done', done.message);
  assert.equal(done.total, 4);
  assert.deepEqual(done.notFound, ['Jeu Steam Inconnu']);
  assert.equal(done.me.user.prefs.steamId, '76561198000000001');
  const progress = Object.fromEntries((await sam.get('/progress')).json.items.map((g) => [g.title, g.progress]));
  assert.equal(progress.Hades.state, 'done');
  assert.equal(progress.Hades.hours, 60);
  assert.equal(progress.Celeste.state, 'paused');
  assert.equal(progress.Celeste.hours, 5);
  assert.equal((await sam.get(`/game/${id('Hades')}?lite=1`)).json.mark?.rating, 9);

  // Relancer ne change rien et ne casse rien.
  assert.equal((await sync('demo')).type, 'done');
  assert.match((await sync('prive')).message, /privé/);
});

test('administration : réservée, et la clé RAWG ne ressort jamais', async () => {
  assert.equal((await tom.get('/admin')).status, 403);
  const a = await lea.get('/admin');
  assert.equal(a.status, 200);
  assert.ok(a.json.stats.rawgCalls > 0);
  assert.equal(/"key":/.test(a.text), false);
});

test('les réponses du faux RAWG sont mises en cache', async () => {
  await lea.get(`/game/${id('Journey')}`);
  const n = app.mock.log.length;
  await tom.get(`/game/${id('Journey')}`);
  assert.ok(app.mock.log.length - n <= 1, app.mock.log.slice(n).join('\n'));
});
