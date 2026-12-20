import { type AppData, type AppSettings, escapeHtml, hapticTap } from '../types';

export interface SettingsContext {
  data: AppData;
  onSaveSettings: (settings: AppSettings) => void;
  onExportBackup: () => void;
  onImportBackup: (json: string) => void;
  onResetSamples: () => void;
}

export function renderSettingsView(ctx: SettingsContext): string {
  const s = ctx.data.settings;
  return `
    <section class="surface" style="display:flex;flex-direction:column;gap:12px;">
      <div>
        <h2 class="section-title">Tus preferencias</h2>
        <p class="helper-text">Estos valores se usan solos cada vez que creás una receta nueva.</p>
      </div>

      <div class="field">
        <label>¿Cuánto querés cobrar por hora de tu trabajo? (${escapeHtml(s.currency_symbol)})</label>
        <input class="input tabular" id="st-hour" type="number" min="0" step="500" value="${s.hourly_labor_rate}" />
      </div>

      <div class="field">
        <label>Redondear precios sugeridos</label>
        <select class="select" id="st-round">
          <option value="0" ${s.round_to === 0 ? 'selected' : ''}>Sin redondeo</option>
          <option value="100" ${s.round_to === 100 ? 'selected' : ''}>De a $100 (ej. $1.200)</option>
          <option value="500" ${s.round_to === 500 ? 'selected' : ''}>De a $500 (ej. $1.500)</option>
          <option value="1000" ${s.round_to === 1000 ? 'selected' : ''}>De a $1.000 (ej. $2.000)</option>
        </select>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Extra luz/gas base (%)</label>
          <input class="input tabular" id="st-over" type="number" min="0" max="100" step="1" value="${s.default_overhead_percent}" />
        </div>
        <div class="field">
          <label>Ganancia base (%)</label>
          <input class="input tabular" id="st-pval" type="number" min="15" max="85" step="1" value="${Math.round(s.default_pricing_value)}" />
        </div>
      </div>

      <button type="button" class="btn btn-pink" id="st-save">✓ Guardar preferencias</button>
    </section>

    <section class="surface" style="display:flex;flex-direction:column;gap:10px;">
      <div>
        <h2 class="section-title">Guardar o pasar tus recetas</h2>
        <p class="helper-text">Guardá una copia por si cambiás de celular.</p>
      </div>
      <button type="button" class="btn btn-gold" id="st-export">📤 Guardar copia de mis recetas</button>
      <label class="btn btn-soft" style="cursor:pointer;">
        📥 Recuperar desde una copia
        <input type="file" id="st-import-file" accept=".json,application/json" style="display:none;" />
      </label>
    </section>

    <section class="surface" style="display:flex;flex-direction:column;gap:8px;">
      <strong style="font-size:14.5px;">Reiniciar ejemplos</strong>
      <p class="helper-text">Vuelve a cargar las recetas y precios de muestra.</p>
      <button type="button" class="btn btn-danger btn-sm" id="st-reset" style="align-self:flex-start;">Restaurar ejemplos</button>
    </section>

    <div style="text-align:center;font-size:12px;color:var(--choco-light);padding:4px 0 8px;">
      coco´s recipes · hecho con amor ♡
    </div>
  `;
}

export function bindSettingsEvents(container: HTMLElement, ctx: SettingsContext): void {
  const s = ctx.data.settings;
  container.querySelector('#st-save')?.addEventListener('click', () => {
    hapticTap();
    const next: AppSettings = {
      currency_symbol: s.currency_symbol || '$',
      hourly_labor_rate: Math.max(0, Number(container.querySelector<HTMLInputElement>('#st-hour')?.value) || 0),
      default_overhead_percent: Math.max(0, Number(container.querySelector<HTMLInputElement>('#st-over')?.value) || 0),
      round_to: Math.max(0, Number(container.querySelector<HTMLSelectElement>('#st-round')?.value) || 0),
      default_pricing_mode: 'margin_percent',
      default_pricing_value: Math.min(85, Math.max(15, Number(container.querySelector<HTMLInputElement>('#st-pval')?.value) || 55))
    };
    ctx.onSaveSettings(next);
  });

  container.querySelector('#st-export')?.addEventListener('click', () => {
    hapticTap();
    ctx.onExportBackup();
  });

  container.querySelector('#st-import-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const text = await file.text();
    ctx.onImportBackup(text);
  });

  container.querySelector('#st-reset')?.addEventListener('click', () => {
    if (window.confirm('¿Restaurar los precios y recetas de ejemplo? Se reemplazarán tus datos actuales.')) {
      ctx.onResetSamples();
    }
  });
}
