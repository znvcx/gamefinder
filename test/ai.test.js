// Recherche avec un moteur IA (faux serveur compatible OpenAI) : le plan est suivi, les titres inventés
// et les références inconnues sont écartés, une panne rend la main au mode simple.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startApp } from './helpers.mjs';
import { catalog } from '../scripts/mock-rawg.mjs';

const ref = (title) => `g${catalog.find((g) => g.title === title).id}`;
const seen = [];
let broken = false;
let ai;
let app;
let me;

const plan = {
  summary: 'Des enquêtes à mener seul.', genres: ['adventure'], excludeGenres: [], themes: ['detective'], excludeThemes: ['horror'], modes: [], platforms: [],
  yearFrom: null, yearTo: null, hoursMax: null, hoursMin: null, priceMax: null, minRating: null, popularity: 'any', studios: [], similarTo: [], mood: 'curious', plot: 'solve a mystery', avoid: '', includePlayed: false,
  candidates: [{ title: 'Return of the Obra Dinn', year: 2018 }, { title: 'The Case That Never Existed', year: 2021 }, { title: 'Dredge', year: 2023 }],
};

before(async () => {
  ai = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    res.setHeader('content-type', 'application/json');
    if (!req.url.endsWith('/chat/completions')) return res.end(JSON.stringify({ data: [{ id: 'demo' }] }));
    if (broken) return res.writeHead(500).end('{"error":{"message":"panne"}}');
    const payload = JSON.parse(body);
    const [system, user] = payload.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((x) => x.text).join('')));
    seen.push({ system, user });
    const ranking = system.includes('final curator');
    const answer = ranking
      ? { intro: 'Trois enquêtes pour toi', picks: [{ ref: 'g999999', score: 99, hook: 'Inventé', pitch: 'Ce jeu n’existe pas.' }, { ref: ref('Return of the Obra Dinn'), score: 96, hook: 'Soixante destins à élucider', pitch: 'Tu reconstitues chaque mort — à la loupe.' }, { ref: ref('Return of the Obra Dinn'), score: 90, hook: 'Doublon', pitch: 'Doublon.' }, { ref: ref('Disco Elysium'), score: 88, hook: 'Un enquêteur en miettes', pitch: 'Tu interroges la ville et ta propre tête.' }], followups: ['Plus court'] }
      : plan;
    const content = '```json\n' + JSON.stringify(answer) + '\n```';
    if (payload.stream) {
      res.setHeader('content-type', 'text/event-stream');
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 50 } }));
  });
  await new Promise((r) => ai.listen(0, '127.0.0.1', r));
  app = await startApp({ PRICES_URL: '' });
  me = app.client();
  await me.register('Nora');
  await me.post('/welcome', { loved: [ref('Outer Wilds')], liked: [], prefs: { themes: ['detective'], genres: [], avoid: ['horror'] }, platforms: [4] });
  const r = await me.post('/admin/engines', { provider: 'openai_compatible', label: 'Démo', model: 'demo', baseUrl: `http://127.0.0.1:${ai.address().port}/v1`, apiKey: 'cle-secrete' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.text.includes('cle-secrete'), false);
});
after(async () => {
  await app?.stop();
  ai.close();
});

test('deux appels, et seuls des jeux réels arrivent à l’écran', async () => {
  const s = await me.search({ mode: 'new', prompt: 'Une enquête à résoudre seul' });
  assert.ok(s.engine, 'un moteur a servi');
  assert.equal(seen.length, 2);
  assert.deepEqual(s.items.map((i) => i.title), ['Return of the Obra Dinn', 'Disco Elysium']);
  assert.equal(s.items[0].pitch, 'Tu reconstitues chaque mort, à la loupe.');
  const candidates = seen[1].user.split('Candidates:')[1];
  assert.ok(candidates.includes('Return of the Obra Dinn'));
  assert.ok(!candidates.includes('Never Existed'), 'titre inventé');
  assert.ok(!candidates.includes('Dredge'), 'thème évité');
  assert.ok(!candidates.includes('Outer Wilds'), 'déjà connu');
});

test('le profil part au moteur, jamais l’adresse ni le nom', () => {
  const all = seen.map((s) => s.system + s.user).join('\n');
  assert.ok(all.includes('Outer Wilds'));
  assert.ok(!all.includes('nora@test.fr') && !all.includes('Nora'));
});

test('moteur en panne : le mode simple répond', async () => {
  broken = true;
  const s = await me.search({ mode: 'new', prompt: 'Un jeu de réflexion avec une enquête' });
  assert.equal(s.engine, null);
  assert.ok(s.items.length > 0);
});
