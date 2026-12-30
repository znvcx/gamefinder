// Note sur 10 : validation, listes dérivées, premiers pas, import d'anciens exports et conversion d'une base 0.1.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startApp } from './helpers.mjs';
import { catalog } from '../scripts/mock-rawg.mjs';
import { ratingFrom, readFile } from '../src/services/import.js';

const id = (title) => catalog.find((g) => g.title === title).id;
let app;
let me;
before(async () => {
  app = await startApp();
  me = app.client();
  await me.register('Ines');
});
after(() => app?.stop());

test('seules les notes entières de 1 à 10 sont acceptées', async () => {
  for (const bad of [0, 11, 2.5, '8', -1]) assert.equal((await me.put(`/marks/${id('Hades')}`, { rating: bad })).status, 400, String(bad));
  const ok = await me.put(`/marks/${id('Hades')}`, { rating: 8 });
  assert.deepEqual(ok.json.mark, { played: true, rating: 8, wishlist: false, hidden: false });
  assert.equal((await me.put(`/marks/${id('Hades')}`, { rating: null })).json.mark.rating, null);
});

test('les listes suivent la note : 9-10, 6-8, 4 et moins ; 5 reste neutre', async () => {
  const notes = { Celeste: 10, Journey: 9, Firewatch: 7, Bastion: 6, Unpacking: 5, Cuphead: 4, 'Loop Hero': 1 };
  for (const [t, r] of Object.entries(notes)) await me.put(`/marks/${id(t)}`, { rating: r });
  const titles = async (list) => (await me.get(`/library?list=${list}`)).json.items.map((i) => i.title).sort();
  assert.deepEqual(await titles('loved'), ['Celeste', 'Journey']);
  assert.deepEqual(await titles('liked'), ['Bastion', 'Firewatch']);
  assert.deepEqual(await titles('disliked'), ['Cuphead', 'Loop Hero']);
  assert.equal((await me.get('/taste')).json.rated, 7);
  assert.equal((await me.get('/auth/me')).json.counts.loved, 2);
  // Un jeu noté bas n'est plus proposé.
  const home = (await me.get('/home')).json.rows.flatMap((r) => r.items).map((i) => i.title);
  assert.ok(!home.includes('Loop Hero'));
});

test('premiers pas : une note par jeu', async () => {
  const kim = app.client();
  await kim.register('Kim');
  const r = await kim.post('/welcome', { rated: [{ ref: `g${id('Tunic')}`, rating: 8 }, { ref: `g${id('Dredge')}`, rating: 42 }], prefs: { themes: [], genres: [], avoid: [] }, platforms: [] });
  assert.equal(r.json.saved, 1);
  assert.equal((await kim.get(`/game/${id('Tunic')}`)).json.mark.rating, 8);
});

test('import : échelles quelconques, et exports de la première version traduits', async () => {
  assert.deepEqual([ratingFrom('4,5', 5), ratingFrom('17', 20), ratingFrom('83', 100), ratingFrom('0.2', 5)], [9, 9, 8, 1]);
  const old = JSON.stringify({ marks: [{ gameId: id('Portal 2'), title: 'Portal 2', rating: 2 }, { gameId: id('Overcooked! 2'), title: 'Overcooked! 2', rating: -1 }] });
  const done = (await me.post('/me/import', { text: old })).events().find((e) => e.type === 'done');
  assert.equal(done.imported, 2);
  assert.equal((await me.get(`/game/${id('Portal 2')}`)).json.mark.rating, 9);
  assert.equal((await me.get(`/game/${id('Overcooked! 2')}`)).json.mark.rating, 3);
  const exp = (await me.get('/me/export')).json;
  assert.equal(exp.ratingScale, 10);
});

test('import : un fichier mal formé ou démesuré est refusé avec un message clair', () => {
  assert.throws(() => readFile({ text: '{"marks":[null]}' }), { status: 400 });
  assert.throws(() => readFile({ text: `titre,note\n${'Hades,4\n'.repeat(200_000)}` }), { status: 400 });
});

test('une base de la version 0.1 est convertie au démarrage',async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamefinder-v1-'));
  try {
    const first = await startApp({ DATA_DIR: dir });
    await first.client().register('Lou');
    await first.stop();
    // Retour à la table de la 0.1 : trois valeurs possibles.
    const db = new DatabaseSync(path.join(dir, 'gamefinder.db'));
    db.exec(`DROP TABLE marks; CREATE TABLE marks (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id INTEGER NOT NULL, played INTEGER NOT NULL DEFAULT 0,
      rating INTEGER CHECK (rating IN (-1, 1, 2)), wishlist INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, game_id));
      INSERT INTO marks (user_id, game_id, played, rating) VALUES (1, 1, 1, 2), (1, 2, 1, 1), (1, 3, 1, -1), (1, 4, 1, NULL); PRAGMA user_version = 0;`);
    db.close();
    const again = await startApp({ DATA_DIR: dir });
    await again.stop();
    const check = new DatabaseSync(path.join(dir, 'gamefinder.db'));
    assert.deepEqual(check.prepare('SELECT game_id, rating FROM marks ORDER BY game_id').all().map((r) => [r.game_id, r.rating]), [[1, 9], [2, 7], [3, 3], [4, null]]);
    assert.match(check.prepare("SELECT sql FROM sqlite_master WHERE name = 'marks'").get().sql, /BETWEEN 1 AND 10/);
    assert.ok(check.prepare("SELECT 1 FROM sqlite_master WHERE name = 'marks_user'").get());
    check.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
