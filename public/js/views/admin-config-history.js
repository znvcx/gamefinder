// Modale d'historique et de retour arrière du panneau de configuration.
import { api } from '../api.js';
import { esc, toast, toastError } from '../ui.js';
import { modal } from '../components.js';
import { formatValue } from './admin-config-fields.js';

const ACTION_LABELS = {
  update: 'Mise à jour',
  reset_section: 'Réinitialisation de section',
  reset_all: 'Réinitialisation globale',
  import: 'Import JSON',
  rollback: 'Retour arrière',
};

export function showHistoryModal({ audit, fieldByKey, onApplied }) {
  const body = audit.length
    ? `<div class="cfg-audit-list">${audit
        .map(
          (a) => `<article class="cfg-audit-item">
          <div class="cfg-audit-top">
            <div>
              <b>${esc(ACTION_LABELS[a.action] || a.action)}</b> · <span class="muted small">${esc(a.author)}</span>
              <p class="small muted">${esc(a.summary)}</p>
            </div>
            <div class="cfg-audit-right">
              <small class="muted">${esc(a.createdAt)}</small>
              ${a.action !== 'rollback' ? `<button type="button" class="btn btn-ghost btn-sm" data-rollback="${a.id}">Revenir avant</button>` : ''}
            </div>
          </div>
          <ul class="cfg-audit-diff">
            ${(a.diff || []).map((d) => `<li><code>${esc(d.key)}</code> : <span>${esc(formatValue(fieldByKey.get(d.key), d.from))}</span> → <b>${esc(formatValue(fieldByKey.get(d.key), d.to))}</b></li>`).join('')}
          </ul>
        </article>`
        )
        .join('')}</div>`
    : '<p class="muted small">Aucune modification enregistrée pour le moment.</p>';
  const dlg = modal('Historique des modifications', body);
  dlg.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-rollback]');
    if (!btn) return;
    const id = btn.dataset.rollback;
    if (!confirm('Revenir aux valeurs enregistrées juste avant cette modification ?')) return;
    btn.disabled = true;
    try {
      const res = await api.post(`/admin/config/rollback/${id}`);
      toast('Configuration restaurée.', { kind: 'ok' });
      dlg.close();
      onApplied(res);
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  });
}
