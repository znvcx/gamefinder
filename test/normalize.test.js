// Normalisation et validation des réponses RAWG : images, cartes, fiches complètes, références et stockage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imagePath, card, ref, parseRef, details, stored } from '../src/rawg/normalize.js';

test('imagePath : extrait les chemins media valides et rejette les autres', () => {
  assert.equal(
    imagePath('https://media.rawg.io/media/games/456/456dea5e1c7e3cd07060c14e96612001.jpg'),
    'games/456/456dea5e1c7e3cd07060c14e96612001.jpg',
  );
  assert.equal(imagePath('/media/screenshots/abc/shot.PNG'), 'screenshots/abc/shot.PNG');
  assert.equal(imagePath('https://media.rawg.io/media/games/../secret.jpg'), null);
  assert.equal(imagePath('https://media.rawg.io/media/avatars/user.jpg'), null);
  assert.equal(imagePath('https://media.rawg.io/media/games/1/script.js'), null);
  assert.equal(imagePath(null), null);
  assert.equal(imagePath(''), null);
});

test('ref et parseRef : format g<id> borné à 9 chiffres', () => {
  assert.equal(ref({ id: 42 }), 'g42');
  assert.equal(parseRef('g42'), 42);
  assert.equal(parseRef('g123456789'), 123456789);
  for (const bad of ['g1234567890', '42', 'g-1', 'g', '', null, undefined]) {
    assert.equal(parseRef(bad), null, String(bad));
  }
});

test('card : transforme une réponse RAWG, filtre les tags et détecte le contenu adulte', () => {
  const tags = [
    { slug: 'roguelike', language: 'eng' },
    { slug: 'indie', language: null },
    { slug: 'russe', language: 'rus' },
    ...Array.from({ length: 35 }, (_, i) => ({ slug: `tag-${i}`, language: 'eng' })),
  ];
  const c = card({
    id: 101,
    name: 'Hades',
    released: '2020-09-17',
    tba: 0,
    background_image: 'https://media.rawg.io/media/games/101/cover.webp',
    genres: [{ slug: 'action' }, {}, { slug: 'indie' }],
    tags,
    platforms: [{ platform: { id: 4 } }, { platform: { id: 'bad' } }, {}],
    rating: 4.56,
    ratings_count: 1200,
    added: 5000,
    metacritic: 93,
    playtime: 24,
    esrb_rating: { slug: 'teen' },
  });

  assert.equal(c.id, 101);
  assert.equal(c.title, 'Hades');
  assert.equal(c.year, 2020);
  assert.equal(c.date, '2020-09-17');
  assert.equal(c.tba, false);
  assert.equal(c.image, 'games/101/cover.webp');
  assert.deepEqual(c.genres, ['action', 'indie']);
  assert.equal(c.tags.length, 30);
  assert.ok(!c.tags.includes('russe'));
  assert.deepEqual(c.platforms, [4]);
  assert.equal(c.vote, 4.6);
  assert.equal(c.adult, false);

  assert.equal(card({ id: 1, esrb_rating: { slug: 'adults-only' } }).adult, true);
  assert.equal(card({ id: 2, tags: [{ slug: 'nsfw', language: 'eng' }] }).adult, true);
  assert.equal(card({ id: 3, released: 'soon' }).year, null);
});

test('details et stored : nettoie le HTML, valide slug et website, tronque pour la base', () => {
  const full = details({
    id: 7,
    name: 'Celeste',
    description: '<p>Gravir la <b>montagne</b>&nbsp;&amp; respirer.</p><br><h3>Courage</h3><script>alert(1)</script>',
    developers: [1, 2, 3, 4, 5].map((i) => ({ id: i, name: `Dev ${i}` })),
    publishers: ['P1', 'P2', 'P3', 'P4'].map((name) => ({ name })),
    platforms: [{ platform: { id: 7, name: 'Nintendo Switch' } }],
    slug: 'celeste-2018',
    background_image_additional: 'https://media.rawg.io/media/screenshots/7/art.jpg',
    website: 'javascript:alert(1)',
    game_series_count: 2,
    stores: [{}, {}],
  });

  assert.equal(full.overview, 'Gravir la montagne & respirer.\n\nCourage\nalert(1)');
  assert.equal(full.developers.length, 4);
  assert.deepEqual(full.publishers, ['P1', 'P2', 'P3']);
  assert.deepEqual(full.platformNames, ['Nintendo Switch']);
  assert.equal(full.slug, 'celeste-2018');
  assert.equal(full.art, 'screenshots/7/art.jpg');
  assert.equal(full.website, null);
  assert.equal(full.seriesCount, 2);
  assert.equal(full.storeCount, 2);

  const longOverview = 'a'.repeat(5000);
  const longDetails = details({ id: 8, description_raw: longOverview, slug: 'bad/slug', website: 'https://celestegame.com' });
  assert.equal(longDetails.overview.length, 4000);
  assert.equal(longDetails.slug, null);
  assert.equal(longDetails.website, 'https://celestegame.com');

  const compact = stored(longDetails);
  assert.equal(compact.overview.length, 600);
  assert.equal('website' in compact, false);
  assert.equal('platformNames' in compact, false);
  assert.equal('art' in compact, false);
});
