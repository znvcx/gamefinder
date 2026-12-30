// Rendu et validation des champs du panneau de configuration d'administration.
import { esc, icon } from '../ui.js';

export const REDACTED = '__REDACTED__';
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_URL_RE = /^https?:\/\//i;

export function formatValue(def, val) {
  if (def?.secret) {
    if (val && typeof val === 'object') return val.configured ? `Configuré (${val.hint || '••••'})` : 'Non configuré';
    return val === REDACTED ? '•••• (masqué)' : val ? 'Configuré (masqué)' : 'Vide';
  }
  if (typeof val === 'boolean') return val ? 'Activé' : 'Désactivé';
  if (Array.isArray(val)) return val.length ? val.join(', ') : '(vide)';
  if (val === '' || val === null || val === undefined) return '(vide)';
  if (def?.type === 'select' && def.options) {
    const found = def.options.find(([k]) => k === String(val));
    if (found) return found[1];
  }
  return def?.unit ? `${val} ${def.unit}` : String(val);
}

/** Texte court avec **gras** et `code`, sans autre balise : tout le reste est échappé. */
const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');

/** Mode d'emploi d'un domaine (étapes, liens, bouton d'essai), décrit dans le schéma. */
export function renderGuide(dom) {
  const g = dom.guide;
  if (!g) return '';
  return `<div class="cfg-guide" data-guide="${esc(dom.id)}">
    <h4>${esc(g.title)}</h4>
    <ol>${g.steps.map((t) => `<li>${inline(t)}</li>`).join('')}</ol>
    ${g.links?.length ? `<p class="cfg-guide-links">${g.links.map((l) => `<a class="link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join(' · ')}</p>` : ''}
    ${g.note ? `<p class="muted small">${icon('lock')} ${esc(g.note)}</p>` : ''}
    ${g.action ? `<div class="cfg-guide-action"><button type="button" class="btn btn-ghost btn-sm" data-guide-action="${esc(dom.id)}">${esc(g.action.label)}</button><p class="small" data-guide-result="${esc(dom.id)}" role="status" aria-live="polite"></p></div>` : ''}
  </div>`;
}

export function validateField(def, raw) {
  switch (def.type) {
    case 'boolean':
      return typeof raw === 'boolean' ? null : 'Valeur booléenne attendue.';
    case 'color':
      return COLOR_RE.test(String(raw || '').trim()) ? null : 'Format hexadécimal attendu (#rrggbb).';
    case 'number':
    case 'range': {
      const n = Number(raw);
      const min = def.min ?? -Infinity;
      const max = def.allowInputMax ?? def.max ?? Infinity;
      if (raw === '' || !Number.isFinite(n)) return 'Nombre attendu.';
      if (n < min || n > max) return `Doit être entre ${min} et ${max}.`;
      return null;
    }
    case 'text':
    case 'textarea': {
      const v = String(raw || '').trim();
      if (def.required && !v) return 'Ce champ ne peut pas être vide.';
      if (v && def.pattern && !new RegExp(def.pattern).test(def.lowercase ? v.toLowerCase() : v)) return def.patternError || 'Format invalide.';
      return null;
    }
    case 'url': {
      const s = String(raw || '').trim();
      if (!s) return null;
      return SAFE_URL_RE.test(s) ? null : 'URL invalide (http:// ou https://).';
    }
    default:
      return null;
  }
}

export function renderControl(def, { draft, saved, secretEdits }) {
  const id = `cfg-${def.key.replace(/[^a-z0-9]/gi, '-')}`;
  const val = draft[def.key];

  if (def.type === 'boolean') {
    return `<label class="cfg-switch" for="${id}">
      <input id="${id}" type="checkbox" data-key="${esc(def.key)}" ${val ? 'checked' : ''}>
      <span class="cfg-switch-track" aria-hidden="true"></span>
      <span class="cfg-switch-label">${val ? 'Activé' : 'Désactivé'}</span>
    </label>`;
  }

  if (def.type === 'color') {
    const hex = COLOR_RE.test(String(val || '')) ? val : def.default;
    return `<div class="cfg-color">
      <input id="${id}" type="color" data-key="${esc(def.key)}" value="${esc(hex)}" aria-label="${esc(def.label)}">
      <input type="text" class="cfg-color-hex" data-key-hex="${esc(def.key)}" value="${esc(val)}" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Code hexadécimal de ${esc(def.label)}">
    </div>`;
  }

  if (def.type === 'range') {
    const min = def.min ?? 0;
    const max = def.max ?? 100;
    const step = def.step ?? 1;
    const clamped = Math.max(min, Math.min(max, Number(val) || 0));
    return `<div class="cfg-range">
      <input id="${id}" type="range" data-key="${esc(def.key)}" min="${min}" max="${max}" step="${step}" value="${clamped}">
      <div class="cfg-range-num">
        <input type="number" data-key-num="${esc(def.key)}" min="${min}" max="${def.allowInputMax ?? max}" step="${step}" value="${esc(val)}" aria-label="Valeur numérique de ${esc(def.label)}">
        ${def.unit ? `<span class="muted small">${esc(def.unit)}</span>` : ''}
      </div>
    </div>`;
  }

  if (def.type === 'number') {
    return `<div class="cfg-num">
      <input id="${id}" type="number" data-key="${esc(def.key)}" min="${def.min ?? 0}" max="${def.max ?? 100000}" step="${def.step ?? 1}" value="${esc(val)}">
      ${def.unit ? `<span class="muted small">${esc(def.unit)}</span>` : ''}
    </div>`;
  }

  if (def.type === 'select') {
    return `<select id="${id}" data-key="${esc(def.key)}">
      ${(def.options || []).map(([k, l]) => `<option value="${esc(k)}" ${String(val) === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}
    </select>`;
  }

  if (def.type === 'textarea') {
    return `<textarea id="${id}" rows="2" data-key="${esc(def.key)}" maxlength="${def.maxLength ?? 500}">${esc(val)}</textarea>`;
  }

  if (def.type === 'url') {
    return `<input id="${id}" type="url" data-key="${esc(def.key)}" maxlength="${def.maxLength ?? 300}" value="${esc(val)}" placeholder="https://…" spellcheck="false" autocomplete="off">`;
  }

  if (def.type === 'secret') {
    const info = saved[def.key] || { configured: false, hint: null };
    const pending = secretEdits.has(def.key);
    return `<div class="cfg-secret">
      <input id="${id}" type="password" data-key-secret="${esc(def.key)}" maxlength="${def.maxLength ?? 256}" placeholder="${info.configured ? `Configuré (${esc(info.hint || '••••')}) — saisir pour remplacer` : 'Aucun secret enregistré'}" autocomplete="new-password" spellcheck="false" value="${pending ? esc(secretEdits.get(def.key)) : ''}">
      ${info.configured ? `<button type="button" class="btn btn-ghost btn-sm" data-clear-secret="${esc(def.key)}">Effacer</button>` : ''}
    </div>`;
  }

  if (def.type === 'list') {
    const items = Array.isArray(val) ? val : [];
    return `<div class="cfg-list" data-list="${esc(def.key)}">
      <div class="cfg-list-chips">
        ${items.length ? items.map((it, i) => `<span class="cfg-chip">${esc(it)}<button type="button" data-list-rm="${esc(def.key)}" data-idx="${i}" aria-label="Retirer ${esc(it)}">×</button></span>`).join('') : '<span class="muted small">Aucun élément (valeurs par défaut utilisées).</span>'}
      </div>
      <div class="cfg-list-add">
        <input id="${id}" type="text" maxlength="${def.itemMaxLength ?? 60}" placeholder="Ajouter un élément…" data-list-input="${esc(def.key)}">
        <button type="button" class="btn btn-ghost btn-sm" data-list-add="${esc(def.key)}">${icon('plus')}<span>Ajouter</span></button>
      </div>
    </div>`;
  }

  return `<input id="${id}" type="text" data-key="${esc(def.key)}" maxlength="${def.maxLength ?? 500}" value="${esc(val)}" ${def.placeholder ? `placeholder="${esc(def.placeholder)}"` : ''} ${def.required ? 'required' : ''} spellcheck="false">`;
}

export function renderField(def, { draft, saved, secretEdits, dirty, modified, err }) {
  const defText = def.secret ? 'Vide (non configuré)' : formatValue(def, def.default);
  const id = `cfg-${def.key.replace(/[^a-z0-9]/gi, '-')}`;
  return `<div class="cfg-row${dirty ? ' is-dirty' : ''}${err ? ' is-error' : ''}" data-row="${esc(def.key)}">
    <div class="cfg-meta">
      <div class="cfg-label-line">
        <label class="cfg-label" for="${id}">${esc(def.label)}</label>
        <span class="cfg-tip" tabindex="0" title="${esc(def.description)}" aria-label="${esc(def.description)}">?</span>
        ${dirty ? '<span class="cfg-badge cfg-badge-draft">Brouillon</span>' : modified ? '<span class="cfg-badge">Personnalisé</span>' : ''}
        ${def.secret ? `<span class="cfg-badge cfg-badge-sec">${icon('lock')} Secret</span>` : ''}
      </div>
      <p class="cfg-desc">${esc(def.description)}</p>
      ${def.help ? `<p class="cfg-help">${icon('info')}<span>${esc(def.help)}</span></p>` : ''}
      <p class="cfg-default">Par défaut : <code>${esc(defText)}</code></p>
    </div>
    <div class="cfg-control">
      ${renderControl(def, { draft, saved, secretEdits })}
      ${err ? `<p class="cfg-err" role="alert">${esc(err)}</p>` : ''}
    </div>
  </div>`;
}
