import path from 'node:path';
import { readFileSync } from 'node:fs';
import express from 'express';
import { config, imageOrigin } from './config.js';
import { db, q } from './db/index.js';
import { loadUser, requireAuth, requireAdmin, requireHeader, startAuthCleanup, stopAuthCleanup } from './lib/auth.js';
import { startCacheCleanup, stopCacheCleanup } from './lib/cached.js';
import { router as authRoutes } from './routes/auth.js';
import { startTelemetry } from './services/telemetry.js';
import { adminExists } from './services/users.js';
import { router as catalogRoutes } from './routes/catalog.js';
import { router as searchRoutes } from './routes/search.js';
import { router as meRoutes } from './routes/me.js';
import { router as adminRoutes } from './routes/admin.js';
import { router as listRoutes } from './routes/lists.js';
import { router as shareRoutes, publicRouter as sharedRoutes, sharePreviewHandler } from './routes/shares.js';
import { router as playRoutes } from './routes/play.js';
import { getSetting, rawgStatus, publicConfig, publicDefaults, getConfigVersion } from './services/settings.js';
import { trending } from './rawg/api.js';
import { mailPublicRouter, mailMeRouter, startMailScheduler, stopMailScheduler } from './services/mail-notify.js';
import { refreshAlerts } from './services/alerts.js';
import { PAGES, renderShell, robotsTxt, sitemapXml, indexingAllowed } from './services/seo.js';
import { demoEnabled, denyGuests, startGuestCleanup, stopGuestCleanup } from './services/demo.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    `img-src 'self' data: ${imageOrigin}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "script-src 'self'",
    "connect-src 'self'",
    // Vidéos des fiches RAWG (extraits hébergés par Steam), chargées seulement au clic.
    `media-src https://*.steamstatic.com https://*.akamaihd.net ${imageOrigin}`,
    "frame-src 'none'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};
app.use((req, res, next) => {
  res.set(SECURITY_HEADERS);
  if (config.secureCookies || req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

const api = express.Router();
// L'import d'un historique envoie des fichiers entiers : lui seul a droit à un corps plus gros,
// lu seulement une fois la session et l'en-tête vérifiés (plus bas).
const jsonSmall = express.json({ limit: '64kb' });
const jsonLarge = express.json({ limit: '12mb' });
const objectBody = (req, _res, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {};
  next();
};
api.use((req, res, next) => (req.path === '/me/import' ? next() : jsonSmall(req, res, next)));
api.use((_req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  next();
});
api.use(objectBody);
api.use(loadUser);
api.use(requireHeader);

/** Ce que l'interface doit savoir avant même la connexion. */
api.get('/about', (_req, res) => {
  const noAdmin = !adminExists();
  res.json({
    version: pkg.version,
    name: getSetting('instanceName'),
    registration: getSetting('registrationMode') !== 'closed',
    // Inscription possible, mais l'IA demandera une clé personnelle.
    ownKeys: getSetting('registrationMode') === 'own_keys',
    // Pas encore d'administrateur : le formulaire d'inscription propose le code d'installation.
    setup: noAdmin ? { codeRequired: !!config.setupCode, firstUser: !q.one('SELECT 1 FROM users LIMIT 1') } : null,
    rawg: rawgStatus().configured,
    demo: demoEnabled(),
    images: config.images,
    configVersion: getConfigVersion(),
    config: publicConfig(),
  });
});

/** Mur d'images de l'écran de connexion (sorties du moment, en cache). */
api.get('/wall', async (_req, res) => {
  if (!rawgStatus().configured) return res.json({ images: [] });
  const list = await trending().catch(() => []);
  res.json({ images: list.map((c) => c.image).filter(Boolean).slice(0, 24) });
});

api.use('/auth', authRoutes);
// Pages partagées : lisibles sans compte.
api.use('/shared', sharedRoutes);
// Liens des e-mails (confirmation, désinscription) : ouverts sans connexion.
api.use('/mail', mailPublicRouter);
api.use(requireAuth);
// Les invités de la démonstration sont refusés au niveau de chaque routeur (admin, shares, me, play),
// et ici pour mailMeRouter (module partagé entre « Finder »).
api.use('/me/import', jsonLarge, objectBody);
api.use('/search', searchRoutes);
api.use('/me/mail', denyGuests, mailMeRouter);
api.use('/me', meRoutes);
api.use('/lists', listRoutes);
api.use('/shares', shareRoutes);
api.use('/admin', requireAdmin, adminRoutes);
api.use('/', playRoutes);
api.use('/', catalogRoutes);
api.use((_req, _res, next) => next(Object.assign(new Error('Route inconnue.'), { status: 404 })));
const BODY_ERRORS = {
  'entity.parse.failed': 'Requête mal formée (JSON invalide).',
  'entity.too.large': 'Requête trop volumineuse.',
  'encoding.unsupported': 'Encodage de la requête non pris en charge.',
};
api.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500 && !err.status) console.error('[api]', err);
  res.status(status).json({ error: status >= 500 && !err.status ? 'Erreur interne du serveur.' : BODY_ERRORS[err.type] || err.message });
});
app.use('/api', api);

// Polices auto-hébergées (aucune requête vers un service tiers).
const FONTS = {
  'display.woff2': 'node_modules/@fontsource-variable/handjet/files/handjet-latin-elsh-normal.woff2',
  'display-ext.woff2': 'node_modules/@fontsource-variable/handjet/files/handjet-latin-ext-elsh-normal.woff2',
  'text.woff2': 'node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2',
  'text-ext.woff2': 'node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-ext-wght-normal.woff2',
  'text-italic.woff2': 'node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-italic.woff2',
};
app.get('/fonts/:file', (req, res) => {
  const rel = FONTS[req.params.file];
  if (!rel) return res.status(404).end();
  res.sendFile(path.join(config.root, rel), { headers: { 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Type': 'font/woff2' } });
});

app.get(['/sw.js', '/manifest.webmanifest'], (_req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  next();
});
// Référencement : l'accueil et les pages publiques reçoivent leur en-tête (titre, description, aperçus) côté serveur.
const sendShell = (req, res, pagePath, status = 200) =>
  res
    .status(status)
    .set({ 'Cache-Control': 'no-cache', 'Content-Type': 'text/html; charset=utf-8', ...(status === 200 && indexingAllowed() ? {} : { 'X-Robots-Tag': 'noindex' }) })
    .send(renderShell(req, pagePath, { indexable: status === 200 && indexingAllowed() }));
app.get('/robots.txt', (req, res) => res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(robotsTxt(req)));
app.get('/sitemap.xml', (req, res) => {
  if (!indexingAllowed()) return res.status(404).type('text/plain').send('Pas de plan du site : cette instance ne demande pas à être indexée.');
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(sitemapXml(req));
});
app.get('/index.html', (_req, res) => res.redirect(301, './'));
const basePath = config.basePath === '/' ? '' : config.basePath;
for (const pagePath of Object.keys(PAGES))
  app.get(pagePath, (req, res) => {
    // « /a-propos/ » casserait les chemins relatifs des feuilles de style : une seule adresse par page.
    if (pagePath !== '/' && req.path.endsWith('/')) return res.redirect(301, `${basePath}${pagePath}`);
    sendShell(req, res, pagePath);
  });

app.get('/js/config-defaults.js', (_req, res) => {
  res
    .type('application/javascript; charset=utf-8')
    .set('Cache-Control', 'no-cache')
    .send(`// Généré depuis src/services/config-schema.js.\nexport const CLIENT_DEFAULTS = ${JSON.stringify(publicDefaults(), null, 2)};\n`);
});

app.use(
  express.static(config.publicDir, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, file) => {
      if (/\.(js|css|html|json)$/.test(file)) res.set('Cache-Control', 'no-cache');
    },
  })
);
app.get('/s/:token', loadUser, sharePreviewHandler);
// Toute autre adresse : l'application se charge quand même, mais les robots apprennent que la page n'existe pas.
app.get('/{*splat}', (req, res) => sendShell(req, res, '/', 404));

// Gestionnaire d'erreurs global pour les routes hors /api.
app.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500 && !err.status) console.error('[serveur]', err);
  if (res.headersSent) return;
  res
    .status(status)
    .set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
    .type('html')
    .send('<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Erreur</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1>Une erreur est survenue</h1><p>La page demandée n’a pas pu s’afficher.</p></body></html>');
});

const server = app.listen(config.port, config.host, () => {
  console.log(`\n  GameFinder tourne sur http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}\n`);
  if (!rawgStatus().configured) console.log("  La base de jeux n'est pas branchée : saisis une clé RAWG dans l'administration (ou RAWG_API_KEY).");
  if (!adminExists()) console.log(config.setupCode ? "  Crée le premier compte avec le code d'installation pour devenir administrateur." : '  Le premier compte créé deviendra administrateur.');
});

// Tâches périodiques en arrière-plan (arrêtées proprement lors de shutdown()).
startAuthCleanup();
startCacheCleanup();
// Envois d'e-mails et recherche des alertes en arrière-plan (seulement pour qui a demandé les e-mails).
startMailScheduler({ refresh: refreshAlerts });
// Comptes invités de la démonstration arrivés au bout de leur durée de vie.
startGuestCleanup();

// Statistiques communes : une fois par semaine, seulement si l'administrateur a dit oui.
startTelemetry();

let stopping = false;
function shutdown(signal, code = 0) {
  if (stopping) return;
  stopping = true;
  console.log(`[serveur] ${signal} reçu : arrêt.`);
  stopAuthCleanup();
  stopCacheCleanup();
  stopMailScheduler();
  stopGuestCleanup();
  server.close();
  setTimeout(() => {
    db.close();
    process.exit(code);
  }, 500).unref();
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => shutdown(signal));
// Restauration d'une sauvegarde : arrêt avec un code non nul, pour que le superviseur (systemd) relance le service.
process.on('gf:restart', () => shutdown('restauration', 75));
