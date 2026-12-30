// Import et export JSON du panneau de configuration d'administration.
import { api } from '../api.js';
import { esc, $, toast, toastError } from '../ui.js';
import { modal } from '../components.js';
import { REDACTED } from './admin-config-fields.js';

export async function doExport() {
  try {
    const res = await fetch('api/admin/config/export', {
      credentials: 'same-origin',
      headers: { 'x-gamefinder': '1' },
    });
    if (!res.ok) throw new Error('Export impossible.');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `gamefinder-config-${new Date().toISOString().slice(0, 10)}.json`,
    });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast('Configuration exportée (secrets masqués).', { kind: 'ok' });
  } catch (err) {
    toastError(err);
  }
}

export function showImportModal({ onApplied }) {
  const dlg = modal(
    'Importer une configuration JSON',
    `<div class="stack">
      <p class="muted small">Le fichier est validé avant toute modification. Les secrets masqués (<code>${REDACTED}</code>) et les clés inconnues sont ignorés automatiquement.</p>
      <label class="field"><span>Fichier JSON</span><input type="file" accept=".json,application/json" data-imp-file></label>
      <label class="field"><span>Ou colle le contenu JSON</span><textarea rows="5" data-imp-text placeholder='{"values": { ... }}'></textarea></label>
      <div data-imp-report></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-imp-check>Valider</button>
        <button type="button" class="btn btn-lamp" data-imp-apply disabled>Importer et publier</button>
      </div>
    </div>`
  );
  let parsedPayload = null;
  const fileInput = $('[data-imp-file]', dlg);
  const textInput = $('[data-imp-text]', dlg);
  const reportBox = $('[data-imp-report]', dlg);
  const applyBtn = $('[data-imp-apply]', dlg);

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    textInput.value = await f.text();
    applyBtn.disabled = true;
    reportBox.innerHTML = '';
  });

  const validate = async () => {
    applyBtn.disabled = true;
    let raw;
    try {
      raw = JSON.parse(textInput.value);
    } catch {
      reportBox.innerHTML = '<p class="warn-line">JSON invalide : vérifie la syntaxe du fichier.</p>';
      return;
    }
    try {
      const res = await api.post('/admin/config/import', { payload: raw, dryRun: true });
      if (!res.ok) {
        reportBox.innerHTML = `<div class="warn-line"><b>Erreurs de validation :</b><ul>${res.errors.map((e) => `<li><code>${esc(e.key)}</code> : ${esc(e.error)}</li>`).join('')}</ul></div>`;
        return;
      }
      parsedPayload = raw;
      reportBox.innerHTML = `<p class="ok-line">Validation réussie : <b>${res.changes.length}</b> changement(s) prêt(s) à appliquer${res.ignored.length ? `, ${res.ignored.length} clé(s) ignorée(s) (masquées ou inconnues)` : ''}.</p>`;
      applyBtn.disabled = res.changes.length === 0;
    } catch (err) {
      reportBox.innerHTML = `<p class="warn-line">${esc(err.message)}</p>`;
    }
  };

  $('[data-imp-check]', dlg).addEventListener('click', validate);
  applyBtn.addEventListener('click', async () => {
    if (!parsedPayload) return;
    applyBtn.disabled = true;
    try {
      const res = await api.post('/admin/config/import', { payload: parsedPayload, dryRun: false });
      toast(`${res.updated} paramètre(s) importé(s).`, { kind: 'ok' });
      dlg.close();
      onApplied(res);
    } catch (err) {
      toastError(err);
      applyBtn.disabled = false;
    }
  });
}
