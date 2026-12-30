import test from 'node:test';
import assert from 'node:assert/strict';
import { money, convert, currencyForLanguage, convertPriceObj } from '../src/services/currency.js';
import { changes } from '../src/services/alerts.js';
import { limitHits } from '../src/services/limits.js';
import { parseLanguages, steamInfoByAppId } from '../src/services/steaminfo.js';
import { config } from '../src/config.js';
import { parseSteamInput } from '../src/services/steamimport.js';
import { sanitizeIntent, heuristicIntent, intentChips } from '../src/reco/intent.js';
import { rejectReason, PROTECTED_REASONS, REJECT_LABELS } from '../src/reco/rank.js';
import { sharePreviewHandler } from '../src/routes/shares.js';
import { q } from '../src/db/index.js';

test('devises : formatage EUR, CHF, USD et conversion', () => {
  assert.equal(money(0, 'EUR'), 'Gratuit');
  assert.equal(money(9.2, 'EUR'), '9,20\u00a0€');
  assert.equal(money(8.8, 'CHF'), '8,80\u00a0CHF');
  assert.equal(money(10, 'USD'), '10,00\u00a0$');
  assert.equal(money(9.2, 'EUR', { approx: true }), '≈\u00a09,20\u00a0€');
  assert.equal(money(8.8, 'CHF', { approx: true }), '≈\u00a08,80\u00a0CHF');

  assert.equal(currencyForLanguage('fr-CH'), 'CHF');
  assert.equal(currencyForLanguage('de-CH'), 'CHF');
  assert.equal(currencyForLanguage('fr-FR'), 'EUR');
  assert.equal(currencyForLanguage('en-US'), 'USD');

  const rates = { USD: 1, EUR: 0.9, CHF: 0.85 };
  assert.equal(convert(10, 'USD', 'EUR', rates), 9);
  assert.equal(convert(10, 'USD', 'CHF', rates), 8.5);
  assert.equal(convert(10, 'EUR', 'EUR', rates), 10);

  const p = convertPriceObj({ price: 10, retail: 20, low: 5, currency: 'USD', deals: [{ price: 10, retail: 20 }] }, 'CHF', rates);
  assert.equal(p.currency, 'CHF');
  assert.equal(p.sourceCurrency, 'USD');
  assert.equal(p.converted, true);
  assert.equal(p.price, 8.5);
  assert.equal(p.retail, 17);
  assert.equal(p.low, 4.25);
});

test('limites : un mot saisi avec un trait d’union reconnaît l’étiquette', () => {
  const game = { tags: ['sci-fi'], genres: [] };
  assert.deepEqual(limitHits(game, { keys: [], words: ['sci-fi'] }), ['sci-fi']);
  assert.deepEqual(limitHits(game, { keys: [], words: ['sci fi'] }), ['sci fi']);
});

test('alertes : pas de fausse alerte lors d’un changement de devise, prix cible et réarmement', () => {
  const game = { id: 1, title: 'Hades' };
  // Changement de devise USD -> EUR : pas d'alerte de baisse même si 9.2 < 10
  const dropOnCurrency = changes(
    game,
    { released: true, price: 10, retail: 20, low: 5, currency: 'USD' },
    { released: true, price: 9.2, retail: 18.4, low: 4.6, currency: 'EUR', converted: true, store: 'Steam' }
  );
  assert.equal(dropOnCurrency.length, 0);

  // prev.price null ne plante pas
  const fromNull = changes(
    game,
    { released: true, price: null, retail: 20, low: 5, currency: 'EUR' },
    { released: true, price: 10, retail: 20, low: 5, currency: 'EUR', store: 'Steam' }
  );
  assert.equal(fromNull.length, 0);

  // Prix cible atteint -> alerte + disarm
  const hit = changes(
    game,
    { released: true, price: 20, retail: 25, low: 10, currency: 'CHF' },
    { released: true, price: 12, retail: 25, low: 10, currency: 'CHF', store: 'Steam' },
    { target: 15, only_low: 0, armed: 1 }
  );
  assert.ok(hit.some((a) => a.key === 'target:g1:12' && a.disarm === true && a.message.includes('CHF')));

  // Déjà désarmé et toujours sous la cible -> aucune nouvelle alerte
  const stillUnder = changes(
    game,
    { released: true, price: 12, retail: 25, low: 10, currency: 'CHF' },
    { released: true, price: 11, retail: 25, low: 10, currency: 'CHF', store: 'Steam' },
    { target: 15, only_low: 0, armed: 0 }
  );
  assert.equal(stillUnder.filter((a) => a.key?.startsWith('target:')).length, 0);

  // Remonté au-dessus de la cible -> réarmement
  const above = changes(
    game,
    { released: true, price: 11, retail: 25, low: 10, currency: 'CHF' },
    { released: true, price: 18, retail: 25, low: 10, currency: 'CHF', store: 'Steam' },
    { target: 15, only_low: 0, armed: 0 }
  );
  assert.ok(above.some((a) => a.rearm === true));
});

test('steaminfo : analyse des langues avec français (voix, interface, sous-titres)', () => {
  const parsed = parseLanguages('Anglais<strong>*</strong>, Français<strong>*</strong>, Allemand<br><strong>*</strong>Langues avec support audio complet');
  assert.equal(parsed.french.interface, true);
  assert.equal(parsed.french.audio, true);
  assert.equal(parsed.french.subtitles, true);
  assert.ok(parsed.codes.includes('fr'));
  assert.ok(parsed.codes.includes('en'));

  const subOnly = parseLanguages('Anglais, Français');
  assert.equal(subOnly.french.interface, true);
  assert.equal(subOnly.french.audio, false);
});

test('steamimport : analyse des identifiants Steam', () => {
  assert.deepEqual(parseSteamInput('76561198000000000'), { steamId: '76561198000000000', vanity: null });
  assert.deepEqual(parseSteamInput('https://steamcommunity.com/profiles/76561198000000000/'), { steamId: '76561198000000000', vanity: null });
  assert.deepEqual(parseSteamInput('https://steamcommunity.com/id/mon-pseudo'), { steamId: null, vanity: 'mon-pseudo' });
  assert.deepEqual(parseSteamInput('mon_pseudo'), { steamId: null, vanity: 'mon_pseudo' });
  assert.equal(parseSteamInput(''), null);
});

test('filtres pratiques : intention, chips et motifs de rejet', () => {
  const h = heuristicIntent('Un jeu en français à la manette sur Steam Deck');
  assert.deepEqual(h.languages, ['fr']);
  assert.equal(h.controller, true);
  assert.equal(h.deck, true);
  const chips = intentChips(h).map((c) => c.label);
  assert.ok(chips.includes('En français'));
  assert.ok(chips.includes('À la manette'));
  assert.ok(chips.includes('Steam Deck'));

  const clean = sanitizeIntent({ languages: ['fr', 'INVALID', 'en'], controller: true, deck: 'yes' });
  assert.deepEqual(clean.languages, ['fr', 'en']);
  assert.equal(clean.controller, true);
  assert.equal(clean.deck, false);

  const profile = { disliked: new Set(), played: new Set(), playedTitles: new Set() };
  const base = { ref: 'g1', title: 'Test', date: '2020-01-01', year: 2020, genres: [], tags: [], platforms: [4], image: 'games/a.jpg' };
  // Données Steam inconnues : jamais rejeté
  assert.equal(rejectReason(base, h, profile), null);
  // Données Steam incompatibles : rejeté
  assert.equal(rejectReason({ ...base, steam: { languageCodes: ['en'], controller: 'full', deck: 'verified' } }, h, profile), 'language');
  assert.equal(rejectReason({ ...base, steam: { languageCodes: ['fr'], controller: 'none', deck: 'verified' } }, h, profile), 'controller');
  assert.equal(rejectReason({ ...base, steam: { languageCodes: ['fr'], controller: 'full', deck: 'unsupported' } }, h, profile), 'deck');
  // Non-strict : jamais rejeté
  assert.equal(rejectReason({ ...base, steam: { languageCodes: ['en'], controller: 'none', deck: 'unsupported' } }, h, profile, { strictPractical: false }), null);

  assert.ok(PROTECTED_REASONS.has('adult') && PROTECTED_REASONS.has('age') && PROTECTED_REASONS.has('limits'));
  assert.equal(REJECT_LABELS.played, 'déjà joué');
});

test('partage : aperçu Open Graph échappe le HTML et refuse un lien révoqué', () => {
  const makeRes = () => {
    const r = { statusCode: 200, headers: {}, body: '' };
    r.set = (k, v) => { r.headers[k] = v; return r; };
    r.status = (c) => { r.statusCode = c; return r; };
    r.type = () => r;
    r.send = (b) => { r.body = String(b); return r; };
    return r;
  };

  // Lien inconnu / révoqué -> 404
  const r404 = makeRes();
  sharePreviewHandler({ params: { token: 'inexistant123' }, user: null }, r404);
  assert.equal(r404.statusCode, 404);

  // Titre piégé avec balise script -> échappé
  q.run("INSERT OR IGNORE INTO users (id, uuid, email, name, password_hash) VALUES (9991, '00000000-0000-0000-0000-000000009991', 'share-test@example.com', 'Alice', 'x')");
  q.run("INSERT OR REPLACE INTO lists (id, uuid, user_id, name) VALUES (9991, '00000000-0000-0000-0000-000000009992', 9991, '<script>alert(1)</script>Top')");
  q.run("INSERT OR REPLACE INTO shares (token, user_id, kind, target) VALUES ('testtokensecure123', 9991, 'list', '00000000-0000-0000-0000-000000009992')");
  const rOk = makeRes();
  sharePreviewHandler({ params: { token: 'testtokensecure123' }, user: null }, rOk);
  assert.equal(rOk.statusCode, 200);
  assert.ok(!rOk.body.includes('<script>'));
  assert.ok(rOk.body.includes('&lt;script&gt;'));
  assert.ok(rOk.body.includes('og:title'));
  // Nettoyage
  q.run('DELETE FROM users WHERE id = 9991');
});

test('steaminfo : une panne Steam ne met pas null en cache et conserve la copie périmée', async () => {
  const prevBase = config.steamStoreBase;
  const prevFetch = globalThis.fetch;
  const appId = '9999991';
  const key = `steam:info:${appId}?`;
  q.run('DELETE FROM cache WHERE key = ?', key);
  config.steamStoreBase = 'http://steam.invalid';
  globalThis.fetch = async () => new Response('unavailable', { status: 503 });
  try {
    assert.equal(await steamInfoByAppId(appId), null);
    assert.equal(q.one('SELECT value FROM cache WHERE key = ?', key), undefined);

    const stale = { appId: Number(appId), source: 'Steam' };
    q.run('INSERT INTO cache (key, value, expires_at) VALUES (?, ?, ?)', key, JSON.stringify(stale), Date.now() - 10_000);
    assert.deepEqual(await steamInfoByAppId(appId), stale);
    assert.equal(JSON.parse(q.one('SELECT value FROM cache WHERE key = ?', key).value).appId, Number(appId));
  } finally {
    config.steamStoreBase = prevBase;
    globalThis.fetch = prevFetch;
    q.run('DELETE FROM cache WHERE key = ?', key);
  }
});
