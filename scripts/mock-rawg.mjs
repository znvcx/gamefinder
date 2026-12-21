// Faux RAWG et faux CheapShark pour les essais et les tests : mêmes adresses, mêmes formes de réponse,
// un petit catalogue d'exemple et des images dessinées à la volée. Aucune requête ne sort de la machine.
import http from 'node:http';
import { GAMES, RECENT } from './mock-data.mjs';

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const slug = (s) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const MODES = { 'co-op': 1, multiplayer: 1, 'split-screen': 1 };
const PLATFORM_NAMES = { 4: 'PC', 187: 'PlayStation 5', 18: 'PlayStation 4', 186: 'Xbox Series S/X', 1: 'Xbox One', 7: 'Nintendo Switch', 5: 'macOS', 6: 'Linux', 3: 'iOS', 21: 'Android', 14: 'Xbox 360', 16: 'PlayStation 3', 10: 'Wii U' };

const studios = new Map();
const studioId = (name) => {
  if (!studios.has(name)) studios.set(name, 500 + studios.size);
  return studios.get(name);
};

export const catalog = [...GAMES, ...RECENT.map(([title, d, ...rest]) => [title, day(d), ...rest])].map(([title, released, genres, tags, platforms, press, hours, added, esrb, studio], i) => ({
  id: 1000 + i,
  title,
  released,
  genres,
  tags: [...tags.split(' '), 'singleplayer', ...(Object.keys(MODES).some((m) => tags.includes(m)) ? ['multiplayer'] : [])],
  platforms: [...new Set(platforms)],
  press,
  hours,
  added,
  esrb,
  studio: { id: studioId(studio), name: studio },
}));
const byId = new Map(catalog.map((g) => [g.id, g]));

const entry = (s) => ({ id: s.length, slug: s, name: s, language: 'eng' });
const listItem = (g, base) => ({
  id: g.id,
  slug: slug(g.title),
  name: g.title,
  released: g.released,
  tba: false,
  background_image: `${base}/media/games/${g.id}/cover.svg`,
  rating: g.press ? Math.round((g.press / 20) * 10) / 10 : 0,
  ratings_count: Math.round(g.added / 4),
  added: g.added,
  metacritic: g.press,
  playtime: g.hours,
  genres: g.genres.map(entry),
  tags: g.tags.map(entry),
  platforms: g.platforms.map((id) => ({ platform: { id, name: PLATFORM_NAMES[id] || String(id), slug: String(id) } })),
  esrb_rating: g.esrb ? { id: 1, name: g.esrb, slug: g.esrb } : null,
});

const series = (g) => catalog.filter((o) => o.id !== g.id && (o.title.startsWith(g.title.replace(/ (?:II|2)$|:.*$/, '')) || g.title.startsWith(o.title)));

const detail = (g, base) => ({
  ...listItem(g, base),
  description_raw: `${g.title} is a sample entry of the demo catalogue. This text stands in for the presentation that RAWG provides in English.\nExplore its world at your own pace, meet its characters and find out what makes it special. The real description appears once a RAWG key is configured.`,
  developers: [g.studio],
  publishers: [{ id: 1, name: g.studio.name }],
  background_image_additional: `${base}/media/screenshots/${g.id}/1.svg`,
  website: '',
  game_series_count: series(g).length,
  stores: [{ id: 1 }],
});

function query(p) {
  const list = (k) => (p.get(k) || '').split(',').filter(Boolean);
  let out = catalog;
  const some = (wanted, have) => !wanted.length || wanted.some((w) => have.includes(w));
  out = out.filter((g) => some(list('genres'), g.genres) && some(list('tags'), g.tags) && some(list('platforms').map(Number), g.platforms) && some(list('developers').map(Number), [g.studio.id]));
  const [from, to] = list('dates');
  if (from) out = out.filter((g) => g.released >= from && g.released <= to);
  const [lo, hi] = list('metacritic').map(Number);
  if (lo) out = out.filter((g) => g.press >= lo && g.press <= hi);
  const s = slug(p.get('search') || '');
  if (s) out = out.filter((g) => s.split('-').every((w) => slug(g.title).includes(w))).sort((a, b) => a.title.length - b.title.length);
  else {
    const [, desc, key] = /^(-?)(\w+)$/.exec(p.get('ordering') || '-added') || [];
    const val = (g) => ({ added: g.added, rating: g.press || 0, metacritic: g.press || 0, released: Date.parse(g.released) })[key] ?? g.added;
    out = [...out].sort((a, b) => (desc ? val(b) - val(a) : val(a) - val(b)));
  }
  return out;
}

// ---------------------------------------------------------------- images

/** Un paysage géométrique propre à chaque jeu : relief, astre et ciel tirés de son identifiant. */
function scene(id, shot = 0) {
  let x = (id * 7919 + shot * 104729) % 2147483647;
  const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  const hue = Math.floor(rnd() * 360);
  const c = (dh, s, l) => `hsl(${(hue + dh) % 360} ${s}% ${l}%)`;
  const ridge = (base, amp) => {
    let d = `M0 720V${base}`;
    for (let i = 0; i <= 16; i++) d += `L${i * 80} ${Math.round(base + (rnd() - 0.5) * amp)}`;
    return `${d}V720z`;
  };
  const stars = Array.from({ length: 40 }, () => `<circle cx="${Math.round(rnd() * 1280)}" cy="${Math.round(rnd() * 340)}" r="${(rnd() * 2 + 0.6).toFixed(1)}"/>`).join('');
  const r = Math.round(60 + rnd() * 110);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${c(0, 48, 16)}"/><stop offset=".65" stop-color="${c(35, 62, 46)}"/><stop offset="1" stop-color="${c(60, 78, 68)}"/></linearGradient></defs><path fill="url(#s)" d="M0 0h1280v720H0z"/><g fill="#fff" opacity=".55">${stars}</g><circle cx="${Math.round(250 + rnd() * 800)}" cy="${Math.round(190 + rnd() * 150)}" r="${r}" fill="${c(60, 90, 82)}"/><path d="${ridge(430, 170)}" fill="${c(18, 42, 38)}"/><path d="${ridge(520, 150)}" fill="${c(8, 46, 25)}"/><path d="${ridge(620, 100)}" fill="${c(0, 52, 13)}"/></svg>`;
}

// ---------------------------------------------------------------- CheapShark

const pc = catalog.filter((g) => g.platforms.includes(4) && g.released <= day(0));
const deal = (g) => {
  const retail = [9.99, 14.99, 19.99, 24.99, 39.99, 59.99][g.id % 6];
  const savings = g.id % 4 === 0 ? 0 : [75, 50, 33][g.id % 3];
  return { retail, savings, price: Math.round(retail * (100 - savings)) / 100 };
};
const offer = (g, store, extra = 0) => {
  const d = deal(g);
  return { storeID: String(store), dealID: `demo${g.id}${store}`, price: (d.price + extra).toFixed(2), retailPrice: d.retail.toFixed(2), savings: String(Math.max(0, 100 - ((d.price + extra) / d.retail) * 100)) };
};

function shark(path, p) {
  if (path === '/stores') return [[1, 'Steam'], [7, 'GOG'], [11, 'Humble Store'], [25, 'Epic Games Store']].map(([storeID, storeName]) => ({ storeID: String(storeID), storeName, isActive: 1 }));
  if (path === '/deals')
    return pc
      .filter((g) => deal(g).savings && g.press >= 72)
      .map((g) => ({ title: g.title, dealID: `demo${g.id}1`, storeID: '1', gameID: String(g.id), salePrice: deal(g).price.toFixed(2), normalPrice: deal(g).retail.toFixed(2), savings: String(deal(g).savings), steamRatingCount: String(g.added * 10), metacriticScore: String(g.press) }));
  if (path === '/games' && p.get('ids'))
    return Object.fromEntries(
      p.get('ids').split(',').map((id) => byId.get(Number(id))).filter(Boolean).map((g) => [g.id, { info: { title: g.title }, cheapestPriceEver: { price: (deal(g).price * (g.id % 2 ? 1 : 0.7)).toFixed(2), date: 1 }, deals: [offer(g, 1), offer(g, 7, 0.5), offer(g, 11, 2)] }])
    );
  if (path === '/games') {
    const t = slug(p.get('title') || '');
    return t ? pc.filter((g) => slug(g.title).includes(t)).slice(0, 12).map((g) => ({ gameID: String(g.id), external: g.title, cheapest: deal(g).price.toFixed(2) })) : [];
  }
  return null;
}

// ---------------------------------------------------------------- API Web Steam

// Un seul joueur public (« demo ») et un profil privé (« prive »).
const STEAM_PLAYER = '76561198000000001';
const STEAM_PRIVATE = '76561198000000002';
const STEAM_LIBRARY = [
  [1145360, 'Hades', 3600],
  [504230, 'Celeste', 300],
  [413150, 'Stardew Valley', 0],
  [999001, 'Jeu Steam Inconnu', 120],
];

function steamApi(path, p) {
  if (p.get('key') !== 'mock') return [403, {}];
  if (path === '/ISteamUser/ResolveVanityURL/v1/') {
    const ids = { demo: STEAM_PLAYER, prive: STEAM_PRIVATE };
    const id = ids[p.get('vanityurl')];
    return [200, { response: id ? { success: 1, steamid: id } : { success: 42, message: 'No match' } }];
  }
  if (path === '/IPlayerService/GetOwnedGames/v1/') {
    if (p.get('steamid') !== STEAM_PLAYER) return [200, { response: {} }];
    return [200, { response: { game_count: STEAM_LIBRARY.length, games: STEAM_LIBRARY.map(([appid, name, playtime_forever]) => ({ appid, name, playtime_forever })) } }];
  }
  return [404, {}];
}

// ---------------------------------------------------------------- serveur

export function startMock(port = 0, host = '127.0.0.1') {
  const log = [];
  const server = http.createServer((req, res) => {
    const base = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${server.address().port}`;
    const url = new URL(req.url, base);
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const image = /^\/media\/(?:[\w/]+\/-\/|crop\/\d+\/\d+\/)?(games|screenshots)\/(\d+)\/(\w+)\.svg$/.exec(url.pathname);
    if (image) {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' });
      return res.end(scene(Number(image[2]), image[1] === 'games' ? 0 : Number(image[3]) || 1));
    }
    log.push(url.pathname + url.search.replace(/[?&]key=[^&]*/, ''));
    if (url.pathname.startsWith('/shark')) {
      const body = shark(url.pathname.slice(6), url.searchParams);
      return body ? send(200, body) : send(404, {});
    }
    if (url.pathname.startsWith('/steamapi/')) return send(...steamApi(url.pathname.slice(9), url.searchParams));
    const p = url.searchParams;
    if (p.get('key') !== 'mock') return send(401, { error: 'The API key is not found' });
    if (url.pathname === '/genres') return send(200, { count: 0, results: [] });
    if (url.pathname === '/games') {
      const all = query(p);
      const size = Math.min(40, Number(p.get('page_size')) || 20);
      const page = Number(p.get('page')) || 1;
      if (page > 1 && (page - 1) * size >= all.length) return send(404, { detail: 'Invalid page.' });
      return send(200, { count: all.length, next: page * size < all.length ? 'next' : null, results: all.slice((page - 1) * size, page * size).map((g) => listItem(g, base)) });
    }
    const dev = /^\/developers\/(\d+)$/.exec(url.pathname);
    if (dev) {
      const works = catalog.filter((g) => g.studio.id === Number(dev[1]));
      return works.length ? send(200, { ...works[0].studio, games_count: works.length, image_background: `${base}/media/games/${works[0].id}/cover.svg` }) : send(404, { detail: 'Not found.' });
    }
    const m = /^\/games\/(\d+)(?:\/([\w-]+))?$/.exec(url.pathname);
    const g = m && byId.get(Number(m[1]));
    if (!g) return send(404, { detail: 'Not found.' });
    if (!m[2]) return send(200, detail(g, base));
    if (m[2] === 'screenshots') return send(200, { results: [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, image: `${base}/media/screenshots/${g.id}/${n}.svg` })) });
    if (m[2] === 'game-series') return send(200, { results: series(g).map((o) => listItem(o, base)) });
    return send(200, { results: [] });
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const base = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${server.address().port}`;
      resolve({
        base,
        log,
        close: () => server.close(),
        env: { RAWG_API_KEY: 'mock', RAWG_BASE_URL: base, RAWG_IMAGE_BASE: `${base}/media`, CHEAPSHARK_BASE_URL: `${base}/shark`, STEAM_API_BASE_URL: `${base}/steamapi` },
      });
    });
  });
}
