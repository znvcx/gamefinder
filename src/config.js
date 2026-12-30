import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
fs.mkdirSync(dataDir, { recursive: true });

/**
 * Secret qui chiffre les clés API (IA et RAWG). Il vit à part de la base : une copie du dossier
 * de données ne doit pas livrer à la fois les clés chiffrées et de quoi les lire.
 * Ordre : APP_SECRET, puis le fichier SECRET_FILE (par défaut .secret à la racine), généré au besoin.
 */
function loadSecret() {
  if (process.env.APP_SECRET) {
    if (process.env.APP_SECRET.length < 32) console.warn('[config] APP_SECRET est court : utilise au moins 32 caractères aléatoires (openssl rand -hex 32).');
    return process.env.APP_SECRET;
  }
  const file = path.resolve(root, process.env.SECRET_FILE || '.secret');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    console.log(`[config] Secret de chiffrement généré dans ${file}. Sauvegarde-le à part de la base.`);
  }
  const secret = fs.readFileSync(file, 'utf8').trim();
  // Fichier vide (écriture interrompue, montage raté) : la clé dérivée serait la même partout, donc connue de tous.
  if (!secret) throw new Error(`[config] Le fichier de secret ${file} est vide. Restaure-le depuis ta sauvegarde, ou supprime-le pour en générer un neuf (les clés API seront à ressaisir).`);
  return secret;
}

const int = (v, d) => (Number.isFinite(Number.parseInt(v, 10)) ? Number.parseInt(v, 10) : d);
const bool = (v, d) => (v === undefined || v === '' ? d : ['true', '1', 'yes', 'on'].includes(String(v).toLowerCase()));

export const config = {
  root,
  dataDir,
  publicDir: path.join(root, 'public'),
  dbPath: path.join(dataDir, 'gamefinder.db'),
  host: process.env.HOST || '127.0.0.1',
  port: int(process.env.PORT, 3200),
  secret: loadSecret(),
  secureCookies: bool(process.env.SECURE_COOKIES, false),
  // Valeur de départ : l'administration de l'application peut ensuite ouvrir ou fermer les inscriptions.
  allowRegistration: bool(process.env.ALLOW_REGISTRATION, true),
  allowPrivateUrls: bool(process.env.ALLOW_PRIVATE_URLS, false),
  // Valeur de départ du mode démonstration (bouton « Essayer sans compte »), modifiable ensuite dans l'administration.
  demoMode: bool(process.env.DEMO_MODE, false),
  // Proxys dont l'en-tête X-Forwarded-For est cru (adresse réelle des visiteurs, pour les limites par IP).
  // Par défaut la machine elle-même ; dans un conteneur, « uniquelocal » couvre le réseau Docker.
  trustProxy: process.env.TRUST_PROXY || 'loopback',
  // Catalogue public d'où viennent les tarifs des modèles (vide : jamais appelé, la grille intégrée sert seule).
  pricesUrl: process.env.PRICES_URL ?? 'https://openrouter.ai/api/v1/models',
  // Statistiques communes (instances et comptes), envoyées seulement si l'administrateur dit oui. Vide : la question n'est pas posée.
  telemetryUrl: process.env.TELEMETRY_URL ?? 'https://ping.zrx.one/',
  // Code à saisir pour devenir administrateur en créant le premier compte (généré par le paquet YunoHost).
  setupCode: process.env.SETUP_CODE || '',
  // Chemin public de l'application derrière le proxy (ex. /gamefinder). Sert à limiter le cookie de session.
  basePath: '/' + (process.env.BASE_PATH || '').replace(/^\/+|\/+$/g, ''),
  // Clé RAWG fournie par l'environnement (sinon, saisie dans l'administration).
  rawgKey: process.env.RAWG_API_KEY || '',
  // Adresses des bases externes : modifiables pour les tests et la démonstration (npm run mock).
  rawgBase: (process.env.RAWG_BASE_URL || 'https://api.rawg.io/api').replace(/\/+$/, ''),
  images: (process.env.RAWG_IMAGE_BASE || 'https://media.rawg.io/media').replace(/\/+$/, ''),
  sharkBase: (process.env.CHEAPSHARK_BASE_URL || 'https://www.cheapshark.com/api/1.0').replace(/\/+$/, ''),
  fxBase: (process.env.FX_BASE_URL || 'https://api.frankfurter.app').replace(/\/+$/, ''),
  itadBase: (process.env.ITAD_BASE_URL || 'https://api.isthereanydeal.com').replace(/\/+$/, ''),
  steamStoreBase: (process.env.STEAM_STORE_BASE_URL || 'https://store.steampowered.com').replace(/\/+$/, ''),
  steamApiBase: (process.env.STEAM_API_BASE_URL || 'https://api.steampowered.com').replace(/\/+$/, ''),
  // Mailgun : vide = adresses officielles selon la région choisie dans l'administration (la variable ne sert qu'aux tests).
  mailgunBase: (process.env.MAILGUN_BASE_URL || '').replace(/\/+$/, ''),
  userAgent: 'GameFinder/0.1 (self-hosted)',
  // Connexion par le portail (SSO) : en-tête posé par le proxy d'authentification (YunoHost : ynh_user).
  // Lu seulement sur les requêtes venues de la machine elle-même (le proxy local). Vide = désactivé.
  sso: {
    header: (process.env.SSO_HEADER || '').toLowerCase(),
    emailHeader: (process.env.SSO_EMAIL_HEADER || '').toLowerCase(),
    nameHeader: (process.env.SSO_NAME_HEADER || '').toLowerCase(),
    // Identifiants du portail qui deviennent administrateurs de GameFinder à leur première visite.
    admins: (process.env.SSO_ADMINS || '').split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean),
    // Adresse du portail, proposée à la place de « Se déconnecter » aux comptes venus du portail.
    portal: /^https?:\/\//.test(process.env.SSO_PORTAL_URL || '') ? process.env.SSO_PORTAL_URL : '',
  },
};

/** Origine des images (pour la politique de sécurité du contenu). */
export const imageOrigin = (() => {
  try {
    return new URL(config.images).origin;
  } catch {
    return 'https://media.rawg.io';
  }
})();
