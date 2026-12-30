// Le moteur de suggestion sans réseau : compréhension de la phrase et recoupement de la réponse de l'IA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heuristicIntent, sanitizeIntent, intentChips } from '../src/reco/intent.js';
import { sanitizePicks, expandPlatforms } from '../src/reco/rank.js';
import { sanitizePrefs, editionKey, tasteScore, groupScore, quality, favourites } from '../src/reco/taste.js';

test('phrase en français : genres, machines, modes, durée, budget', () => {
  const a = heuristicIntent('Un roguelike coopératif sur Switch à moins de 15 €');
  assert.ok(a.themes.includes('roguelike'));
  assert.ok(a.modes.includes('coop'));
  assert.deepEqual(a.platforms, [7]);
  assert.equal(a.priceMax, 15);
  assert.equal(heuristicIntent('un jeu court avec une belle histoire').hoursMax, 12);
  assert.ok(heuristicIntent("quelque chose de calme, sans horreur").excludeThemes.includes('horror'));
});

test('plan de l’IA : valeurs inconnues écartées', () => {
  const i = sanitizeIntent({ genres: ['adventure', 'romcom'], themes: ['detective', '<script>'], hoursMax: 99999, modes: ['coop', 'vr'], candidates: 'non' });
  assert.deepEqual(i.genres, ['adventure']);
  assert.deepEqual(i.themes, ['detective']);
  assert.ok(i.hoursMax === null || i.hoursMax <= 500);
  assert.deepEqual(i.modes, ['coop']);
  assert.deepEqual(i.candidates, []);
});

test('sélection de l’IA : réponse vide ou malformée sans plantage', () => {
  const byRef = new Map([['g1', {}]]);
  for (const raw of [null, {}, { picks: 'x' }, { picks: [null, { ref: 'g2' }] }]) assert.deepEqual(sanitizePicks(raw, byRef).picks, []);
  assert.equal(sanitizePicks({ picks: [{ ref: 'g1', score: 400 }] }, byRef).picks[0].score, 100);
});

test('préférences de goût : normalisation, exclusions et champs pratiques', () => {
  const prefs = sanitizePrefs({
    genres: ['indie', 'horror', 'inconnu'],
    themes: ['roguelite', 'roguelike', 'horror', 'fantasy', 'nope'],
    avoid: ['horror', 'inconnu'],
    currency: 'chf',
    practical: { languages: ['FR', 'en-US-extra'], controller: 1, deck: 0 },
    steamId: '76561198000000001',
    steamName: '  Alex  ',
    shareShowName: true,
  });
  assert.deepEqual(prefs.genres, ['indie']);
  assert.deepEqual(prefs.themes, ['roguelike', 'fantasy']);
  assert.deepEqual(prefs.avoid, ['horror']);
  assert.equal(prefs.currency, 'CHF');
  assert.deepEqual(prefs.practical, { languages: ['fr', 'en-us'], controller: true, deck: false });
  assert.equal(prefs.steamId, '76561198000000001');
  assert.equal(prefs.steamName, 'Alex');
  assert.equal(prefs.shareShowName, true);

  const bad = sanitizePrefs({ currency: 'GBP', steamId: '12345', steamName: '   ' });
  assert.equal(bad.currency, undefined);
  assert.equal(bad.steamId, undefined);
  assert.equal(bad.steamName, undefined);
});

test('clé d’édition : regroupe les éditions d’un même jeu', () => {
  assert.equal(editionKey('Hades™: Complete Edition'), editionKey('Hades'));
  assert.equal(editionKey('The Witcher 3: Wild Hunt - Game of the Year Edition'), editionKey('The Witcher 3: Wild Hunt'));
  assert.equal(editionKey("Death Stranding Director's Cut"), editionKey('Death Stranding'));
});

test('score de goût, score de groupe, qualité et favoris', () => {
  const makeProfile = (genres, themes, { rated = 2, studios = [], decades = [] } = {}) => ({
    rated,
    lists: { wishlist: [] },
    prefs: { genres: [], themes: [] },
    affinity: {
      genres: new Map(genres),
      themes: new Map(themes),
      studios: new Map(studios),
      decades: new Map(decades),
    },
    raw: {
      genres: new Map(genres),
      themes: new Map(themes),
      studios: new Map(studios),
      decades: new Map(decades),
    },
  });

  const sparse = makeProfile([['indie', 1]], [], { rated: 1 });
  assert.equal(tasteScore({ genres: ['indie'], tags: ['roguelike'] }, sparse), 0);

  const p1 = makeProfile([['indie', 1], ['shooter', -1]], [['roguelike', 1], ['fantasy', 1]], { studios: [[10, 0.8]], decades: [[2020, 0.5]] });
  const loved = { genres: ['indie'], tags: ['roguelike', 'fantasy'], developers: [{ id: 10 }], year: 2021 };
  const mixed = { genres: ['indie', 'shooter'], tags: ['roguelike'], developers: [], year: 2021 };
  assert.ok(tasteScore(loved, p1) > 0.6);
  assert.ok(tasteScore(mixed, p1) < tasteScore(loved, p1));

  const p2 = makeProfile([['indie', -1]], [['roguelike', -1]]);
  const solo = groupScore(loved, p1);
  const withCompanion = groupScore(loved, { ...p1, companions: [p2] });
  assert.ok(withCompanion < solo);

  assert.equal(quality({ vote: 5, votes: 0, metacritic: null }), 0);
  assert.ok(quality({ vote: 4.5, votes: 500, metacritic: 90 }) > quality({ vote: 4.5, votes: 5, metacritic: null }));

  const fav = favourites(makeProfile([['indie', 5], ['strategy', 3], ['puzzle', 2], ['action', 1]], [['roguelike', 4], ['tag-inconnu', 10], ['fantasy', 2]]));
  assert.deepEqual(fav.genres, ['strategy', 'puzzle']);
  assert.deepEqual(fav.themes, ['roguelike', 'fantasy']);
});

test('rétrocompatibilité des machines : PS5 et Xbox Series incluent la génération précédente', () => {
  assert.deepEqual(expandPlatforms([187]), [187, 18]);
  assert.deepEqual(expandPlatforms([186]), [186, 1]);
  assert.deepEqual(expandPlatforms([7]), [7]);
});

test('étiquette de budget : adapte le symbole à la devise demandée', () => {
  const intent = sanitizeIntent({ priceMax: 20 });
  assert.equal(intentChips(intent, 'EUR').find((c) => c.kind === 'price')?.label, 'Moins de 20 € sur PC');
  assert.equal(intentChips(intent, 'CHF').find((c) => c.kind === 'price')?.label, 'Moins de 20 CHF sur PC');
  assert.equal(intentChips(intent, 'USD').find((c) => c.kind === 'price')?.label, 'Moins de 20 $ sur PC');
  assert.equal(intentChips(sanitizeIntent({ priceMax: 0 }), 'EUR').find((c) => c.kind === 'price')?.label, 'Gratuit');
});
