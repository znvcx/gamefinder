// Référencement : en-tête rendu côté serveur, robots.txt, plan du site, vraies 404 et pages jamais indexées.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.mjs';

let app;
let admin;
const page = async (p) => {
  const res = await fetch(`${app.base}${p}`, { redirect: 'manual' });
  return { status: res.status, headers: res.headers, text: await res.text() };
};
const meta = (html, attr, name) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`).exec(html)?.[1];

before(async () => {
  app = await startApp();
  admin = app.client();
  assert.equal((await admin.register('Admin')).status, 201);
});
after(() => app.stop());

test("l'accueil porte titre, description, adresse canonique, aperçus et données structurées", async () => {
  const { status, text } = await page('/');
  assert.equal(status, 200);
  assert.match(text, /<title>GameFinder<\/title>/);
  assert.match(meta(text, 'name', 'description'), /GameFinder dresse ton profil/);
  assert.match(meta(text, 'name', 'robots'), /^index, follow/);
  assert.match(text, new RegExp(`<link rel="canonical" href="${app.base}/">`));
  assert.equal(meta(text, 'property', 'og:url'), `${app.base}/`);
  assert.equal(meta(text, 'property', 'og:image'), `${app.base}/icons/icon-512.png`);
  const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(text)[1]);
  assert.equal(ld['@type'], 'WebApplication');
  assert.equal(ld.name, 'GameFinder');
  // Une seule balise de chaque, et un contenu lisible sans JavaScript.
  assert.equal(text.match(/<title>/g).length, 1);
  assert.equal(text.match(/apple-mobile-web-app-title/g).length, 1);
  assert.match(text, /<noscript>[\s\S]*<h1>GameFinder<\/h1>[\s\S]*\/a-propos/);
});

test('« À propos » et les Change Logs ont leur propre adresse ; le reste est une vraie 404', async () => {
  const about = await page('/a-propos');
  assert.equal(about.status, 200);
  assert.match(about.text, /<title>À propos de GameFinder<\/title>/);
  assert.match(about.text, new RegExp(`<link rel="canonical" href="${app.base}/a-propos">`));
  assert.equal((await page('/changelog')).status, 200);
  assert.equal((await page('/a-propos/')).status, 301);
  assert.equal((await page('/index.html')).status, 301);

  const missing = await page('/nimporte/quoi');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('x-robots-tag'), 'noindex');
  assert.match(meta(missing.text, 'name', 'robots'), /noindex/);
  assert.doesNotMatch(missing.text, /rel="canonical"/);
  // L'application se charge quand même.
  assert.match(missing.text, /js\/app\.js/);
});

test('robots.txt et plan du site', async () => {
  const robots = await page('/robots.txt');
  assert.match(robots.text, /Disallow: \/api\//);
  assert.match(robots.text, /Disallow: \/s\//);
  assert.match(robots.text, new RegExp(`Sitemap: ${app.base}/sitemap.xml`));
  const map = await page('/sitemap.xml');
  assert.match(map.headers.get('content-type'), /xml/);
  for (const p of ['/', '/a-propos', '/changelog']) assert.match(map.text, new RegExp(`<loc>${app.base}${p}</loc>`));
  assert.match(map.text, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});

test("l'API et les partages ne sont jamais indexés", async () => {
  const res = await fetch(`${app.base}/api/about`, { headers: { 'x-gamefinder': '1' } });
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  await admin.get('/game/1004?lite=1');
  const share = await admin.post('/shares', { kind: 'game', target: 'g1004' });
  assert.ok(share.json?.token, share.text);
  const preview = await page(`/s/${share.json.token}`);
  assert.equal(preview.headers.get('x-robots-tag'), 'noindex');
  assert.match(preview.text, /<meta name="robots" content="noindex">/);
});

test("l'administration règle description, adresse, image, validations et indexation", async () => {
  const bad = await admin.patch('/admin/config', { values: { 'seo.googleVerification': '<meta name="x">' } });
  assert.equal(bad.status, 400);
  const ok = await admin.patch('/admin/config', {
    values: {
      'seo.description': 'Des jeux pour toi, au bon prix. <script>',
      'seo.publicUrl': 'https://jeux.exemple.fr',
      'seo.shareImage': 'https://jeux.exemple.fr/apercu.png',
      'seo.googleVerification': 'abc_DEF-123',
    },
  });
  assert.equal(ok.status, 200, ok.text);
  const { text } = await page('/');
  assert.match(text, /<link rel="canonical" href="https:\/\/jeux\.exemple\.fr\/">/);
  assert.equal(meta(text, 'property', 'og:image'), 'https://jeux.exemple.fr/apercu.png');
  assert.equal(meta(text, 'name', 'twitter:card'), 'summary_large_image');
  assert.equal(meta(text, 'name', 'google-site-verification'), 'abc_DEF-123');
  assert.equal(meta(text, 'name', 'description'), 'Des jeux pour toi, au bon prix. &lt;script&gt;');
  assert.match((await page('/robots.txt')).text, /Sitemap: https:\/\/jeux\.exemple\.fr\/sitemap\.xml/);

  assert.equal((await admin.patch('/admin/config', { values: { 'seo.allowIndexing': false } })).status, 200);
  const hidden = await page('/');
  assert.match(meta(hidden.text, 'name', 'robots'), /noindex/);
  assert.equal(hidden.headers.get('x-robots-tag'), 'noindex');
  assert.doesNotMatch(hidden.text, /application\/ld\+json/);
  assert.equal((await page('/robots.txt')).text, 'User-agent: *\nDisallow: /\n');
  assert.equal((await page('/sitemap.xml')).status, 404);
});
