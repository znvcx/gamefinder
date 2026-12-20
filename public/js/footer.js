// Pied de page commun : présentation, liens, mentions RAWG et CheapShark et numéro de version.
import { state } from './state.js';
import { cfg, safeUrl } from './config.js';
import { esc, wordmark } from './ui.js';

const out = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;

export function footer() {
  const name = cfg('instanceName') || state.me?.instance.name || state.about?.name || 'GameFinder';
  const tagline = cfg('content.tagline');
  const notice = cfg('content.footerNotice');
  const showLinks = cfg('features.enableFooterLinks') !== false;
  const repo = safeUrl(cfg('integrations.repoUrl'));
  const support = safeUrl(cfg('integrations.supportUrl'));
  const version = state.about?.version;
  return `<footer class="foot">
    ${notice ? `<p class="foot-notice">${esc(notice)}</p>` : ''}
    <div class="foot-top">
      <div class="foot-brand">
        <a class="brand" href="#/">${wordmark(name)}</a>
        <p>${esc(tagline)}</p>
      </div>
      <nav class="foot-nav" aria-label="Pied de page">
        <div>
          <h2>Découvrir</h2>
          <ul>
            <li><a href="#/a-propos">À propos</a></li>
            <li><a href="#/changelog">Change Logs</a></li>
            ${support ? `<li>${out(support, 'Support / Contact')}</li>` : ''}
          </ul>
        </div>
        ${showLinks && repo ? `<div>
          <h2>Participer</h2>
          <ul>
            <li>${out(repo, 'Code source')}</li>
            <li>${out(`${repo}/issues/new?template=bug.yml`, 'Signaler un problème')}</li>
            <li>${out(`${repo}/issues/new?template=idea.yml`, 'Proposer une idée')}</li>
          </ul>
        </div>` : ''}
      </nav>
    </div>
    <div class="foot-bottom">
      <p>Jeux, images et notes : <a href="https://rawg.io" target="_blank" rel="noopener">RAWG</a>. Prix : <a href="https://www.cheapshark.com" target="_blank" rel="noopener">CheapShark</a>.</p>
      ${version ? `<a class="foot-version" href="#/changelog" aria-label="Version ${esc(version)}, voir les Change Logs">v${esc(version)}</a>` : ''}
    </div>
  </footer>`;
}
