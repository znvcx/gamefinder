// Le moteur de suggestion sans réseau : compréhension de la phrase et recoupement de la réponse de l'IA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heuristicIntent, sanitizeIntent } from '../src/reco/intent.js';
import { sanitizePicks } from '../src/reco/rank.js';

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
