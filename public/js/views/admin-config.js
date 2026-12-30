// Panneau de configuration dynamique en temps réel pour l'administration.
// Rendu guidé par le schéma typé envoyé par /api/admin/config.
import { api } from '../api.js';
import { state } from '../state.js';
import { setRuntimeConfig, setPreviewConfig } from '../config.js';
import { esc, $, $$, icon, toast, toastError } from '../ui.js';
import { modal } from '../components.js';
import { REDACTED, COLOR_RE, formatValue, renderGuide, validateField, renderField } from './admin-config-fields.js';
import { showHistoryModal } from './admin-config-history.js';
import { doExport, showImportModal } from './admin-config-io.js';

const deepClone = (v) => JSON.parse(JSON.stringify(v));
const equalVal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function mountConfigPanel(container, { onSaved } = {}) {
  container.innerHTML = '<p class="muted small">Chargement de la configuration…</p>';
  let payload;
  try {
    payload = await api.get('/admin/config');
  } catch (err) {
    container.innerHTML = `<p class="warn-line">${esc(err.message)}</p>`;
    return () => {};
  }

  let schema = payload.schema;
  let saved = deepClone(payload.values);
  let draft = deepClone(payload.values);
  let secretEdits = new Map(); // key → new plaintext string (never pre-filled)
  let audit = payload.audit || [];
  let rawg = payload.rawg || { configured: false, fromEnv: false, hint: null };
  let activeDomain = 'all';
  let search = '';
  let onlyModified = false;
  let previewOn = false;
  let expandedDomains = new Set(schema.domains.map((d) => d.id));

  const fieldByKey = new Map(schema.fields.map((f) => [f.key, f]));

  const isDirty = (def) => (def.secret ? secretEdits.has(def.key) : !equalVal(draft[def.key], saved[def.key]));
  const isNonDefault = (def) => (def.secret ? !!saved[def.key]?.configured : !equalVal(saved[def.key], def.default));

  const applyServerState = (res, { syncName = false } = {}) => {
    saved = deepClone(res.values);
    draft = deepClone(res.values);
    secretEdits.clear();
    audit = res.audit || audit;
    payload.version = res.version;
    previewOn = false;
    setPreviewConfig(null);
    setRuntimeConfig(res.publicConfig, res.version);
    if (syncName && state.about) state.about.name = saved.instanceName;
    onSaved?.(res);
    render();
  };

  const dirtyList = () => {
    const out = [];
    for (const def of schema.fields) {
      if (!isDirty(def)) continue;
      if (def.secret) out.push({ def, from: saved[def.key], to: secretEdits.get(def.key) ? REDACTED : '' });
      else out.push({ def, from: saved[def.key], to: draft[def.key] });
    }
    return out;
  };

  const validationErrors = () => {
    const errs = new Map();
    for (const def of schema.fields) {
      if (def.secret) continue;
      const err = validateField(def, draft[def.key]);
      if (err) errs.set(def.key, err);
    }
    return errs;
  };

  const syncPreview = () => {
    if (!previewOn) return setPreviewConfig(null);
    const pub = {};
    for (const def of schema.fields) {
      if (def.public && !def.secret) pub[def.key] = draft[def.key];
    }
    setPreviewConfig(pub);
  };

  const patchFromDirty = () => {
    const patch = {};
    for (const item of dirtyList()) {
      patch[item.def.key] = item.def.secret ? secretEdits.get(item.def.key) : draft[item.def.key];
    }
    return patch;
  };

  function filteredFields() {
    const q = search.trim().toLowerCase();
    return schema.fields.filter((def) => {
      if (activeDomain !== 'all' && def.domain !== activeDomain) return false;
      if (onlyModified && !isDirty(def) && !isNonDefault(def)) return false;
      if (!q) return true;
      const dom = schema.domains.find((d) => d.id === def.domain);
      return (
        def.label.toLowerCase().includes(q) ||
        def.key.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        (dom?.label || '').toLowerCase().includes(q)
      );
    });
  }

  function updateStatusBar() {
    const dirty = dirtyList();
    const errs = validationErrors();
    const bar = $('[data-cfg-bar]', container);
    if (!bar) return;
    bar.hidden = dirty.length === 0 && !previewOn;
    const countEl = $('[data-dirty-count]', bar);
    if (countEl) {
      countEl.textContent = dirty.length
        ? `${dirty.length} modification${dirty.length > 1 ? 's' : ''} non enregistrée${dirty.length > 1 ? 's' : ''}`
        : 'Aperçu actif (aucune modification en attente)';
    }
    const saveBtn = $('[data-cfg-save]', bar);
    if (saveBtn) saveBtn.disabled = dirty.length === 0 || errs.size > 0;
    const diffBtn = $('[data-cfg-diff]', bar);
    if (diffBtn) diffBtn.disabled = dirty.length === 0;
  }

  function render() {
    const errs = validationErrors();
    const list = filteredFields();
    const dirty = dirtyList();
    const grouped = new Map();
    for (const dom of schema.domains) {
      const items = list.filter((f) => f.domain === dom.id);
      if (items.length) grouped.set(dom.id, { dom, items });
    }

    container.innerHTML = `<div class="cfg-panel">
      <div class="cfg-toolbar">
        <div class="cfg-search-wrap">
          ${icon('search')}
          <input type="search" class="cfg-search" data-cfg-search placeholder="Rechercher un paramètre (couleur, quota, cache, texte…)" value="${esc(search)}" aria-label="Rechercher un paramètre">
        </div>
        <div class="cfg-toolbar-actions">
          <label class="cfg-filter-pill">
            <input type="checkbox" data-cfg-only-mod ${onlyModified ? 'checked' : ''}>
            <span>Modifiés uniquement</span>
          </label>
          <label class="cfg-filter-pill cfg-preview-pill${previewOn ? ' on' : ''}">
            <input type="checkbox" data-cfg-preview ${previewOn ? 'checked' : ''}>
            <span>${icon('eye')} Prévisualiser</span>
          </label>
        </div>
      </div>

      <div class="cfg-domain-tabs" role="tablist" aria-label="Domaines de configuration">
        <button type="button" role="tab" class="cfg-tab${activeDomain === 'all' ? ' on' : ''}" data-domain="all" aria-selected="${activeDomain === 'all'}">Tout (${schema.fields.length})</button>
        ${schema.domains.map((dom) => {
          const domDirty = schema.fields.filter((f) => f.domain === dom.id && isDirty(f)).length;
          return `<button type="button" role="tab" class="cfg-tab${activeDomain === dom.id ? ' on' : ''}" data-domain="${dom.id}" aria-selected="${activeDomain === dom.id}">
            ${esc(dom.label)}${domDirty ? ` <span class="cfg-dot">${domDirty}</span>` : ''}
          </button>`;
        }).join('')}
      </div>

      <div class="cfg-quick-bar">
        <div class="cfg-quick-left">
          <button type="button" class="link small" data-cfg-expand>Tout déplier</button>
          <span class="muted small">·</span>
          <button type="button" class="link small" data-cfg-collapse>Tout replier</button>
          <span class="muted small">·</span>
          <span class="muted small">Version de config : <b>v${payload.version}</b></span>
        </div>
        <div class="cfg-quick-right">
          <button type="button" class="btn btn-ghost btn-sm" data-cfg-export>${icon('download')}<span>Exporter JSON</span></button>
          <button type="button" class="btn btn-ghost btn-sm" data-cfg-import>${icon('upload')}<span>Importer JSON</span></button>
          <button type="button" class="btn btn-ghost btn-sm" data-cfg-history>${icon('history')}<span>Historique (${audit.length})</span></button>
          <button type="button" class="btn btn-ghost btn-sm danger" data-cfg-reset="all">${icon('refresh')}<span>Tout réinitialiser</span></button>
        </div>
      </div>

      <div class="cfg-sections">
        ${grouped.size === 0 ? '<p class="muted cfg-empty">Aucun paramètre ne correspond à ta recherche.</p>' : ''}
        ${[...grouped.values()].map(({ dom, items }) => {
          const isOpen = activeDomain !== 'all' || search.trim() !== '' || expandedDomains.has(dom.id);
          return `<details class="cfg-section" data-section="${dom.id}" ${isOpen ? 'open' : ''}>
            <summary class="cfg-section-head">
              <div>
                <h3>${esc(dom.label)}</h3>
                <p class="muted small">${esc(dom.description)}</p>
              </div>
              <div class="cfg-section-meta">
                <span class="muted small">${items.length} réglage${items.length > 1 ? 's' : ''}</span>
                <button type="button" class="link small" data-cfg-reset="${dom.id}">Réinitialiser la section</button>
              </div>
            </summary>
            <div class="cfg-section-body">
              ${dom.id === 'integrations' ? `<div class="cfg-readonly-note">
                ${icon('lock')}
                <span>Clé API RAWG : ${rawg.configured ? `<b>configurée</b> (${esc(rawg.hint || '••••')}${rawg.fromEnv ? ', via environnement' : ', chiffrée en base'})` : '<b>non configurée</b>'}. Gérée dans l’onglet « Base & IA ».</span>
              </div>` : ''}
              ${renderGuide(dom)}
              ${items.map((def) => renderField(def, { draft, saved, secretEdits, dirty: isDirty(def), modified: isNonDefault(def), err: errs.get(def.key) })).join('')}
            </div>
          </details>`;
        }).join('')}
      </div>

      <div class="cfg-sticky-bar" data-cfg-bar ${dirty.length === 0 && !previewOn ? 'hidden' : ''}>
        <div class="cfg-bar-info">
          <span class="cfg-bar-dot"></span>
          <span data-dirty-count>${dirty.length ? `${dirty.length} modification${dirty.length > 1 ? 's' : ''} non enregistrée${dirty.length > 1 ? 's' : ''}` : 'Aperçu actif (aucune modification en attente)'}</span>
        </div>
        <div class="cfg-bar-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-cfg-discard>Annuler</button>
          <button type="button" class="btn btn-ghost btn-sm" data-cfg-diff ${dirty.length === 0 ? 'disabled' : ''}>Avant / Après</button>
          <button type="button" class="btn btn-lamp btn-sm" data-cfg-save ${dirty.length === 0 || errs.size > 0 ? 'disabled' : ''}>Enregistrer / Publier</button>
        </div>
      </div>
    </div>`;

    bindEvents();
  }

  function refreshRow(key) {
    const def = fieldByKey.get(key);
    if (!def) return;
    const row = $(`[data-row="${CSS.escape(key)}"]`, container);
    if (row) {
      const errs = validationErrors();
      const dirty = isDirty(def);
      const err = errs.get(key);
      row.classList.toggle('is-dirty', dirty);
      row.classList.toggle('is-error', !!err);
      const errEl = $('.cfg-err', row);
      if (err) {
        if (errEl) errEl.textContent = err;
        else {
          const p = document.createElement('p');
          p.className = 'cfg-err';
          p.setAttribute('role', 'alert');
          p.textContent = err;
          $('.cfg-control', row)?.append(p);
        }
      } else {
        errEl?.remove();
      }
      const badgeWrap = $('.cfg-label-line', row);
      const oldBadge = badgeWrap?.querySelector('.cfg-badge:not(.cfg-badge-sec)');
      if (dirty) {
        if (oldBadge) {
          oldBadge.textContent = 'Brouillon';
          oldBadge.className = 'cfg-badge cfg-badge-draft';
        } else if (badgeWrap) {
          badgeWrap.insertAdjacentHTML('beforeend', '<span class="cfg-badge cfg-badge-draft">Brouillon</span>');
        }
      } else if (isNonDefault(def)) {
        if (oldBadge) {
          oldBadge.textContent = 'Personnalisé';
          oldBadge.className = 'cfg-badge';
        } else if (badgeWrap) {
          badgeWrap.insertAdjacentHTML('beforeend', '<span class="cfg-badge">Personnalisé</span>');
        }
      } else {
        oldBadge?.remove();
      }
    }
    syncPreview();
    updateStatusBar();
  }

  async function saveChanges() {
    const dirty = dirtyList();
    if (!dirty.length) return;
    if (validationErrors().size) {
      toast('Corrige les valeurs invalides avant de publier.', { kind: 'error' });
      return;
    }
    const saveBtn = $('[data-cfg-save]', container);
    if (saveBtn) saveBtn.disabled = true;
    try {
      const res = await api.patch('/admin/config', { values: patchFromDirty() });
      toast(`${res.updated} paramètre${res.updated > 1 ? 's' : ''} publié${res.updated > 1 ? 's' : ''} en temps réel.`, { kind: 'ok' });
      applyServerState(res, { syncName: true });
    } catch (err) {
      toastError(err);
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function showDiffModal() {
    const dirty = dirtyList();
    if (!dirty.length) return;
    const rows = dirty
      .map(
        ({ def, from, to }) => `<tr>
        <td><b>${esc(def.label)}</b><small>${esc(def.key)}</small></td>
        <td><code>${esc(formatValue(def, from))}</code></td>
        <td><code>${esc(formatValue(def, to))}</code></td>
      </tr>`
      )
      .join('');
    const dlg = modal(
      'Aperçu Avant / Après',
      `<p class="muted small">Vérifie les modifications avant de les publier sur l’application.</p>
      <table class="users cfg-diff-table"><thead><tr><th>Paramètre</th><th>Actuel</th><th>Nouveau</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="form-actions"><button type="button" class="btn btn-lamp" data-confirm-publish>Enregistrer / Publier</button></div>`
    );
    $('[data-confirm-publish]', dlg).addEventListener('click', async () => {
      dlg.close();
      await saveChanges();
    });
  }

  async function resetDomain(domain) {
    const label = domain === 'all' ? 'tous les paramètres de l’application' : `la section « ${schema.domains.find((d) => d.id === domain)?.label || domain} »`;
    const dlg = modal(
      'Restaurer les valeurs par défaut',
      `<p>Veux-tu vraiment réinitialiser ${esc(label)} aux valeurs d’origine ? Les clés secrètes ne sont pas effacées.</p>
      <div class="form-actions"><button type="button" class="btn btn-danger" data-confirm-reset>Restaurer par défaut</button></div>`
    );
    $('[data-confirm-reset]', dlg).addEventListener('click', async () => {
      dlg.close();
      try {
        const res = await api.post('/admin/config/reset', { domain });
        toast('Valeurs par défaut restaurées.', { kind: 'ok' });
        applyServerState(res);
      } catch (err) {
        toastError(err);
      }
    });
  }

  function bindEvents() {
    for (const btn of $$('[data-guide-action]', container)) {
      btn.addEventListener('click', async () => {
        const dom = schema.domains.find((d) => d.id === btn.dataset.guideAction);
        const action = dom?.guide?.action;
        const out = $(`[data-guide-result="${dom.id}"]`, container);
        const prefix = action.needsSaved;
        const pending = prefix && schema.fields.some((f) => f.key.startsWith(prefix) && isDirty(f));
        if (pending) {
          out.className = 'small warn-line';
          out.textContent = 'Enregistre d’abord tes modifications (barre du bas) : l’essai utilise la configuration enregistrée.';
          return;
        }
        btn.disabled = true;
        out.className = 'small muted';
        out.textContent = 'Envoi en cours…';
        try {
          const res = await api.post(action.endpoint, {});
          out.className = 'small ok-line';
          out.textContent = `Message envoyé à ${res.to}. Vérifie ta boîte de réception (et les indésirables).${res.enabled === false ? ' Attention : « Envoyer des e-mails » est encore désactivé.' : ''}${res.publicUrl === false ? ' Pour les notifications, renseigne aussi l’adresse publique de l’application.' : ''}`;
        } catch (err) {
          out.className = 'small warn-line';
          out.textContent = err.message;
        } finally {
          btn.disabled = false;
        }
      });
    }

    $('[data-cfg-search]', container)?.addEventListener('input', (e) => {
      search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const input = $('[data-cfg-search]', container);
      if (input) {
        input.focus();
        input.setSelectionRange(pos, pos);
      }
    });

    $('[data-cfg-only-mod]', container)?.addEventListener('change', (e) => {
      onlyModified = e.target.checked;
      render();
    });

    $('[data-cfg-preview]', container)?.addEventListener('change', (e) => {
      previewOn = e.target.checked;
      syncPreview();
      e.target.closest('.cfg-preview-pill')?.classList.toggle('on', previewOn);
      updateStatusBar();
      if (previewOn) toast('Mode prévisualisation actif : tes brouillons s’appliquent uniquement à ton écran.');
    });

    for (const tab of $$('[data-domain]', container)) {
      tab.addEventListener('click', () => {
        activeDomain = tab.dataset.domain;
        render();
      });
    }

    $('[data-cfg-expand]', container)?.addEventListener('click', () => {
      expandedDomains = new Set(schema.domains.map((d) => d.id));
      render();
    });
    $('[data-cfg-collapse]', container)?.addEventListener('click', () => {
      expandedDomains.clear();
      render();
    });

    for (const btn of $$('[data-cfg-reset]', container)) {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        resetDomain(btn.dataset.cfgReset);
      });
    }

    for (const det of $$('.cfg-section', container)) {
      det.addEventListener('toggle', () => {
        if (det.open) expandedDomains.add(det.dataset.section);
        else expandedDomains.delete(det.dataset.section);
      });
    }

    $('[data-cfg-export]', container)?.addEventListener('click', doExport);
    $('[data-cfg-import]', container)?.addEventListener('click', () => showImportModal({ onApplied: applyServerState }));
    $('[data-cfg-history]', container)?.addEventListener('click', () => showHistoryModal({ audit, fieldByKey, onApplied: applyServerState }));
    $('[data-cfg-save]', container)?.addEventListener('click', saveChanges);
    $('[data-cfg-diff]', container)?.addEventListener('click', showDiffModal);
    $('[data-cfg-discard]', container)?.addEventListener('click', () => {
      draft = deepClone(saved);
      secretEdits.clear();
      previewOn = false;
      setPreviewConfig(null);
      render();
      toast('Modifications annulées.');
    });

    for (const el of $$('[data-key]', container)) {
      const key = el.dataset.key;
      const def = fieldByKey.get(key);
      if (!def) continue;
      const event = def.type === 'boolean' || def.type === 'select' ? 'change' : 'input';
      el.addEventListener(event, () => {
        if (def.type === 'boolean') {
          draft[key] = el.checked;
          const lbl = el.closest('.cfg-switch')?.querySelector('.cfg-switch-label');
          if (lbl) lbl.textContent = el.checked ? 'Activé' : 'Désactivé';
        } else if (def.type === 'range') {
          draft[key] = Number(el.value);
          const num = $(`[data-key-num="${CSS.escape(key)}"]`, container);
          if (num) num.value = String(el.value);
        } else if (def.type === 'number') {
          draft[key] = el.value === '' ? '' : Number(el.value);
        } else if (def.type === 'color') {
          draft[key] = el.value;
          const hex = $(`[data-key-hex="${CSS.escape(key)}"]`, container);
          if (hex) hex.value = el.value;
        } else {
          draft[key] = el.value;
        }
        refreshRow(key);
      });
    }

    for (const el of $$('[data-key-hex]', container)) {
      const key = el.dataset.keyHex;
      el.addEventListener('input', () => {
        draft[key] = el.value;
        if (COLOR_RE.test(el.value)) {
          const picker = $(`[data-key="${CSS.escape(key)}"]`, container);
          if (picker) picker.value = el.value;
        }
        refreshRow(key);
      });
    }

    for (const el of $$('[data-key-num]', container)) {
      const key = el.dataset.keyNum;
      el.addEventListener('input', () => {
        draft[key] = el.value === '' ? '' : Number(el.value);
        const range = $(`[data-key="${CSS.escape(key)}"]`, container);
        if (range && el.value !== '' && Number.isFinite(Number(el.value))) range.value = String(el.value);
        refreshRow(key);
      });
    }

    for (const el of $$('[data-key-secret]', container)) {
      const key = el.dataset.keySecret;
      el.addEventListener('input', () => {
        if (el.value === '') secretEdits.delete(key);
        else secretEdits.set(key, el.value);
        refreshRow(key);
      });
    }

    for (const btn of $$('[data-clear-secret]', container)) {
      btn.addEventListener('click', () => {
        const key = btn.dataset.clearSecret;
        secretEdits.set(key, '');
        refreshRow(key);
        toast('Le secret sera effacé à l’enregistrement.');
      });
    }

    for (const btn of $$('[data-list-add]', container)) {
      const key = btn.dataset.listAdd;
      const addItem = () => {
        const input = $(`[data-list-input="${CSS.escape(key)}"]`, container);
        const v = (input?.value || '').trim();
        if (!v) return;
        const arr = Array.isArray(draft[key]) ? [...draft[key]] : [];
        if (!arr.some((x) => x.toLowerCase() === v.toLowerCase())) arr.push(v);
        draft[key] = arr;
        render();
        $(`[data-list-input="${CSS.escape(key)}"]`, container)?.focus();
      };
      btn.addEventListener('click', addItem);
      $(`[data-list-input="${CSS.escape(key)}"]`, container)?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addItem();
        }
      });
    }

    for (const btn of $$('[data-list-rm]', container)) {
      btn.addEventListener('click', () => {
        const key = btn.dataset.listRm;
        const idx = Number(btn.dataset.idx);
        const arr = Array.isArray(draft[key]) ? [...draft[key]] : [];
        arr.splice(idx, 1);
        draft[key] = arr;
        render();
      });
    }
  }

  render();
  return () => {
    setPreviewConfig(null);
  };
}
