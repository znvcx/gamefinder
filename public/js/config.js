// Application à chaud de la configuration publique côté client (sans rechargement ni recompilation).
// Contient les valeurs de secours par défaut si la configuration distante est absente.
import { state } from './state.js';

export const CLIENT_DEFAULTS = {
  instanceName: 'GameFinder',
  'theme.accentColor': '#ff8360',
  'theme.accentDeepColor': '#e2603c',
  'theme.backgroundColor': '#131b33',
  'theme.ambientOpacity': 0.34,
  'theme.posterWidth': 232,
  'theme.reducedMotion': false,
  'content.tagline': 'Dis ce que tu aimes, on trouve le prochain.',
  'content.homeTitleSuffix': 'à quoi on joue ?',
  'content.searchPlaceholder': 'Un jeu d’exploration calme, avec une belle histoire, à finir en une dizaine d’heures…',
  'content.footerNotice': '',
  'content.shareFooter': 'Trouvé avec GameFinder',
  'content.moodSuggestions': [],
  registrationMode: 'open',
  userKeys: true,
  'features.enablePlay': true,
  'features.enablePrices': true,
  'features.enableAmbientArt': true,
  'features.enableFooterLinks': true,
  'features.enableUpcoming': true,
  'features.enableSteamInfo': true,
  'features.enableSteamImport': true,
  'features.enableShareImages': true,
  'features.shareShowNameByDefault': false,
  defaultLanguage: 'fr-FR',
  'prices.currency': 'EUR',
  'prices.provider': 'cheapshark',
  'behavior.minPromptLength': 2,
  'behavior.maxPromptLength': 600,
  'behavior.upcomingWindowDays': 180,
  'behavior.showRejected': true,
  'behavior.requireOnboarding': false,
  'behavior.profileNudgeThreshold': 5,
  'behavior.maintenanceMode': false,
  'behavior.demoMode': false,
  'behavior.maintenanceMessage': 'Une maintenance est en cours. Quelques fonctionnalités peuvent être ralenties.',
  'integrations.repoUrl': 'https://github.com/znvcx/gamefinder',
  'integrations.supportUrl': '',
  'performance.quickSearchDebounce': 220,
};

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_URL_RE = /^https?:\/\//i;

export function cfg(key) {
  const src = state.previewConfig || state.config || {};
  return src[key] !== undefined ? src[key] : CLIENT_DEFAULTS[key];
}

export function safeUrl(url, fallback = '') {
  const s = String(url || '').trim();
  return SAFE_URL_RE.test(s) ? s : fallback;
}

export function setRuntimeConfig(publicCfg, version) {
  if (publicCfg && typeof publicCfg === 'object') {
    state.config = { ...CLIENT_DEFAULTS, ...publicCfg };
  } else if (!state.config) {
    state.config = { ...CLIENT_DEFAULTS };
  }
  if (version !== undefined) state.configVersion = version;
  if (!state.previewConfig) applyRuntimeConfig(state.config);
}

export function setPreviewConfig(draftOverride) {
  if (!draftOverride) {
    state.previewConfig = null;
    applyRuntimeConfig(state.config || CLIENT_DEFAULTS);
    document.documentElement.removeAttribute('data-config-preview');
  } else {
    state.previewConfig = { ...CLIENT_DEFAULTS, ...(state.config || {}), ...draftOverride };
    applyRuntimeConfig(state.previewConfig);
    document.documentElement.setAttribute('data-config-preview', '1');
  }
  window.dispatchEvent(new CustomEvent('gf:config', { detail: state.previewConfig || state.config }));
}

export function applyRuntimeConfig(c = state.previewConfig || state.config || CLIENT_DEFAULTS) {
  const root = document.documentElement;
  const accent = COLOR_RE.test(String(c['theme.accentColor'] || '')) ? c['theme.accentColor'] : CLIENT_DEFAULTS['theme.accentColor'];
  const accentDeep = COLOR_RE.test(String(c['theme.accentDeepColor'] || '')) ? c['theme.accentDeepColor'] : CLIENT_DEFAULTS['theme.accentDeepColor'];
  const bg = COLOR_RE.test(String(c['theme.backgroundColor'] || '')) ? c['theme.backgroundColor'] : CLIENT_DEFAULTS['theme.backgroundColor'];
  const ambientOpacity = Number.isFinite(Number(c['theme.ambientOpacity'])) ? Math.max(0, Math.min(0.6, Number(c['theme.ambientOpacity']))) : 0.34;
  const posterWidth = Number.isFinite(Number(c['theme.posterWidth'])) ? Math.max(160, Math.min(340, Number(c['theme.posterWidth']))) : 232;
  const reducedMotion = !!c['theme.reducedMotion'];
  const ambientEnabled = c['features.enableAmbientArt'] !== false;

  root.style.setProperty('--lamp', accent);
  root.style.setProperty('--lamp-deep', accentDeep);
  root.style.setProperty('--night', bg);
  root.style.setProperty('--ambient-opacity', ambientEnabled ? String(ambientOpacity) : '0');
  // Largeur choisie par l'administration ; la feuille de style la réduit sur petit écran.
  root.style.setProperty('--pw-base', `${posterWidth}px`);
  root.classList.toggle('cfg-reduced-motion', reducedMotion);
  root.classList.toggle('cfg-no-ambient', !ambientEnabled);
  root.classList.toggle('cfg-hide-play', c['features.enablePlay'] === false);
  root.classList.toggle('cfg-hide-prices', c['features.enablePrices'] === false);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', bg);

  const name = c.instanceName || CLIENT_DEFAULTS.instanceName;
  document.title = name;

  // Mise à jour en direct du bandeau de maintenance
  let banner = document.getElementById('cfg-maintenance-banner');
  if (c['behavior.maintenanceMode']) {
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'cfg-maintenance-banner';
      banner.className = 'cfg-maintenance-banner';
      banner.setAttribute('role', 'status');
      document.body.prepend(banner);
    }
    banner.textContent = c['behavior.maintenanceMessage'] || CLIENT_DEFAULTS['behavior.maintenanceMessage'];
  } else {
    banner?.remove();
  }
}
