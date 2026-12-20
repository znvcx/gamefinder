// Choisir ses univers et ses machines : mêmes pastilles à l'arrivée, dans le profil de goût et les réglages.
import { esc, $$ } from './ui.js';
import { GENRES, THEMES, PLATFORMS } from './vocab.js';

const PICKS = Object.entries(THEMES).filter(([, t]) => t.pick);
const GROUPS = [...new Set(PICKS.map(([, t]) => t.group))];
const HIDDEN_GENRES = new Set(['indie', 'casual', 'educational']);

/** État d'une pastille : aimé, évité ou neutre. Un toucher passe au suivant. */
const NEXT = { '': 'like', like: 'avoid', avoid: '' };
const SAY = { '': '', like: ', aimé', avoid: ', évité' };

const chip = (kind, key, label, state) =>
  `<button type="button" class="chip pref" data-pref="${kind}" data-key="${esc(key)}" data-state="${state}" aria-label="${esc(label + SAY[state])}">${esc(label)}</button>`;

const stateOf = (prefs, kind, key) => (prefs.avoid.includes(key) ? 'avoid' : prefs[kind].includes(key) ? 'like' : '');

export function prefsPicker(prefs) {
  const block = (title, inner) => `<div class="pref-group" role="group" aria-label="${esc(title)}"><h3 class="h-small">${esc(title)}</h3><p class="prefs">${inner}</p></div>`;
  return (
    block('Genres', Object.entries(GENRES).filter(([k]) => !HIDDEN_GENRES.has(k) || stateOf(prefs, 'genres', k)).map(([k, g]) => chip('genres', k, g.label, stateOf(prefs, 'genres', k))).join('')) +
    GROUPS.map((g) => block(g, PICKS.filter(([, t]) => t.group === g).map(([k, t]) => chip('themes', k, t.label, stateOf(prefs, 'themes', k))).join(''))).join('')
  );
}

export const platformPicker = (selected) =>
  `<p class="prefs" role="group" aria-label="Tes machines">${PLATFORMS.map((p) => `<button type="button" class="chip pref" data-platform="${p.id}" data-state="${selected.includes(p.id) ? 'like' : ''}" aria-pressed="${selected.includes(p.id)}">${esc(p.name)}</button>`).join('')}</p>`;

/** Branche les pastilles d'un bloc. onChange reçoit { prefs, platforms } après chaque toucher. */
export function bindTastes(root, onChange = () => {}) {
  root.addEventListener('click', (e) => {
    const p = e.target.closest('[data-pref]');
    const m = e.target.closest('[data-platform]');
    if (p) {
      const state = NEXT[p.dataset.state];
      p.dataset.state = state;
      p.setAttribute('aria-label', p.textContent + SAY[state]);
    } else if (m) {
      const on = m.dataset.state !== 'like';
      m.dataset.state = on ? 'like' : '';
      m.setAttribute('aria-pressed', String(on));
    } else return;
    onChange(readTastes(root));
  });
}

export function readTastes(root) {
  const keys = (sel) => $$(sel, root).map((b) => b.dataset.key);
  return {
    prefs: {
      genres: keys('[data-pref=genres][data-state=like]'),
      themes: keys('[data-pref=themes][data-state=like]'),
      avoid: keys('[data-pref][data-state=avoid]'),
    },
    platforms: $$('[data-platform][data-state=like]', root).map((b) => Number(b.dataset.platform)),
  };
}
