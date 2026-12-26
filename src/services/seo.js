// Référencement : en-tête HTML rendu côté serveur (titre, description, adresse canonique, aperçus de liens,
// données structurées), robots.txt et plan du site. L'interface reste une application à ancres (#/…) :
// les seules pages indexables sont l'accueil, « À propos » et les Change Logs, chacune avec sa vraie adresse.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { getSetting } from './settings.js';

export const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const INDEX = readFileSync(path.join(config.publicDir, 'index.html'), 'utf8');
const BASE = config.basePath === '/' ? '' : config.basePath;

/** Pages publiques à adresse réelle : chemin → route de l'interface, titre et description. */
export const PAGES = {
  '/': { hash: '', title: (name) => name, description: () => getSetting('seo.description') },
  '/a-propos': {
    hash: '#/a-propos',
    title: (name) => `À propos de ${name}`,
    description: (name) => `Comment ${name} choisit des jeux pour toi, d'où viennent les données et ce que deviennent les tiennes.`,
  },
  '/changelog': {
    hash: '#/changelog',
    title: (name) => `Change Logs · ${name}`,
    description: (name) => `Les nouveautés et les corrections de ${name}, version après version.`,
  },
};

export const indexingAllowed = () => getSetting('seo.allowIndexing') !== false;
const instanceName = () => String(getSetting('instanceName') || 'GameFinder');

/** Adresse publique sans barre finale : réglage SEO, sinon celle des e-mails, sinon celle de la requête. */
export function siteUrl(req) {
  const set = String(getSetting('seo.publicUrl') || getSetting('mail.publicUrl') || '').replace(/\/+$/, '');
  if (set) return set;
  return `${req.protocol}://${req.get('host')}${BASE}`;
}

/** Bloc de données structurées : le JSON ne doit jamais pouvoir fermer la balise <script>. */
const jsonLd = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

function headFor(req, pagePath, { indexable }) {
  const page = PAGES[pagePath] || PAGES['/'];
  const name = instanceName();
  const site = siteUrl(req);
  const url = `${site}${pagePath === '/' ? '/' : pagePath}`;
  const title = page.title(name);
  const description = page.description(name);
  const image = String(getSetting('seo.shareImage') || '') || `${site}/icons/icon-512.png`;
  const google = String(getSetting('seo.googleVerification') || '');
  const bing = String(getSetting('seo.bingVerification') || '');
  const tags = [
    `<title>${escHtml(title)}</title>`,
    `<meta name="description" content="${escHtml(description)}">`,
    `<meta name="robots" content="${indexable ? 'index, follow, max-image-preview:large' : 'noindex, nofollow'}">`,
    indexable ? `<link rel="canonical" href="${escHtml(url)}">` : '',
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${escHtml(name)}">`,
    `<meta property="og:locale" content="fr_FR">`,
    `<meta property="og:title" content="${escHtml(title)}">`,
    `<meta property="og:description" content="${escHtml(description)}">`,
    `<meta property="og:url" content="${escHtml(url)}">`,
    `<meta property="og:image" content="${escHtml(image)}">`,
    `<meta name="twitter:card" content="${getSetting('seo.shareImage') ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escHtml(title)}">`,
    `<meta name="twitter:description" content="${escHtml(description)}">`,
    `<meta name="twitter:image" content="${escHtml(image)}">`,
    `<meta name="application-name" content="${escHtml(name)}">`,
    `<meta name="apple-mobile-web-app-title" content="${escHtml(name)}">`,
    google ? `<meta name="google-site-verification" content="${escHtml(google)}">` : '',
    bing ? `<meta name="msvalidate.01" content="${escHtml(bing)}">` : '',
  ];
  if (indexable && pagePath === '/') {
    tags.push(
      jsonLd({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name,
        url,
        description,
        applicationCategory: 'GameApplication',
        operatingSystem: 'Web',
        inLanguage: 'fr',
        softwareVersion: pkg.version,
        image,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      })
    );
  }
  return tags.filter(Boolean).join('\n  ');
}

/** Ce que lit un robot qui n'exécute pas JavaScript (et la personne qui l'a désactivé). */
function noscriptFor(req, name) {
  const site = siteUrl(req);
  return `<noscript>
    <main class="noscript">
      <h1>${escHtml(name)}</h1>
      <p>${escHtml(getSetting('seo.description'))}</p>
      <ul>
        <li>Dis quels jeux et quels univers tu aimes, ou décris simplement l'envie du moment.</li>
        <li>Reçois des jeux qui existent vraiment, avec la raison de chaque choix.</li>
        <li>Compare leur prix dans les boutiques PC et reçois une alerte quand il baisse.</li>
        <li>Suis tes parties, tes listes et trouve à quoi jouer à plusieurs.</li>
      </ul>
      <p><a href="${escHtml(site)}/a-propos">À propos</a> · <a href="${escHtml(site)}/changelog">Change Logs</a></p>
      <p>${escHtml(name)} a besoin de JavaScript pour fonctionner.</p>
    </main>
  </noscript>`;
}

/** La coquille de l'application, avec l'en-tête de la page demandée. */
export function renderShell(req, pagePath, { indexable = indexingAllowed() } = {}) {
  const name = instanceName();
  return INDEX.replace(/<meta name="apple-mobile-web-app-title"[^>]*>\n?\s*/, '')
    .replace(/<title>[\s\S]*?<meta name="description"[^>]*>/, () => headFor(req, pagePath, { indexable }))
    .replace(/<noscript>[\s\S]*?<\/noscript>/, () => noscriptFor(req, name));
}

export function robotsTxt(req) {
  if (!indexingAllowed()) return 'User-agent: *\nDisallow: /\n';
  const prefix = BASE || '';
  return [
    'User-agent: *',
    `Allow: ${prefix}/`,
    `Disallow: ${prefix}/api/`,
    `Disallow: ${prefix}/s/`,
    '',
    `Sitemap: ${siteUrl(req)}/sitemap.xml`,
    '',
  ].join('\n');
}

const CHANGELOG_PATH = path.join(config.publicDir, 'changelog.json');
let cachedChange = { mtimeMs: -1, size: -1, date: '' };

/** Date de la dernière entrée des Change Logs : la dernière fois que le site a changé. */
function lastChange() {
  try {
    const { mtimeMs, size } = statSync(CHANGELOG_PATH);
    if (mtimeMs === cachedChange.mtimeMs && size === cachedChange.size) return cachedChange.date;
    const date = JSON.parse(readFileSync(CHANGELOG_PATH, 'utf8'))[0]?.date;
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
    cachedChange = { mtimeMs, size, date: valid };
    return valid;
  } catch {
    cachedChange = { mtimeMs: -1, size: -1, date: '' };
    return '';
  }
}

export function sitemapXml(req, lastmod = lastChange()) {
  const site = siteUrl(req);
  const urls = Object.keys(PAGES).map(
    (p) => `  <url><loc>${escHtml(`${site}${p}`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}<changefreq>${p === '/changelog' ? 'weekly' : 'monthly'}</changefreq><priority>${p === '/' ? '1.0' : '0.6'}</priority></url>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
