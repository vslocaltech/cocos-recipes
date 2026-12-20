import { THEME_OPTIONS } from '../themes';
import { type AppData, type AppSettings, escapeHtml, hapticTap } from '../types';

export interface SettingsContext {
  data: AppData;
  onSaveSettings: (settings: AppSettings) => void;
  onSelectTheme: (themeId: string) => void;
  onExportBackup: () => void;
  onCopyBackup: () => void;
  onImportBackup: (json: string) => void;
  onPasteBackup: () => void;
  onResetSamples: () => void;
}

export function renderSettingsView(ctx: SettingsContext): string {
  const s = ctx.data.settings;
  const activeTheme = s.theme_id || 'pastel';

  const themesHtml = THEME_OPTIONS.map((t) => {
    const isActive = t.id === activeTheme;
    return `
      <button type="button" class="theme-card ${isActive ? 'active' : ''}" data-theme-pick="${escapeHtml(t.id)}">
        <div class="theme-card-top">
          <div class="theme-swatches" aria-hidden="true">
            <span class="theme-dot" style="background:${t.swatches[0]};"></span>
            <span class="theme-dot" style="background:${t.swatches[1]};"></span>
            <span class="theme-dot" style="background:${t.swatches[2]};"></span>
          </div>
          ${isActive ? `<span class="tag-pill tag-pink">✓</span>` : ''}
        </div>
        <div style="font-weight:800;font-size:13.5px;color:var(--choco-rich);line-height:1.2;">${escapeHtml(t.name)}</div>
      </button>
    `;
  }).join('');

  return `
    <section class="surface" style="display:flex;flex-direction:column;gap:9px;">
      <div class="section-head" style="margin-bottom:0;">
        <h2 class="section-title">Tema visual</h2>
        <span class="helper-text">5 paletas</span>
      </div>
      <div class="theme-grid">
        ${themesHtml}
      </div>
    </section>

    <section class="surface" style="display:flex;flex-direction:column;gap:10px;">
      <h2 class="section-title">Tu cocina y calculadora</h2>

      <div class="grid-2">
        <div class="field">
          <label>Nombre</label>
          <input class="input" id="st-brand" value="${escapeHtml(s.brand_name || 'coco´s recipes')}" placeholder="coco´s recipes" />
        </div>
        <div class="field">
          <label>Subtítulo</label>
          <input class="input" id="st-sub" value="${escapeHtml(s.brand_subtitle ?? 'tus recetas y costos ♡')}" placeholder="tus recetas ♡" />
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Tu hora (${escapeHtml(s.currency_symbol)})</label>
          <input class="input tabular" id="st-hour" type="number" min="0" step="500" value="${s.hourly_labor_rate}" />
        </div>
        <div class="field">
          <label>Redondear precios</label>
          <select class="select" id="st-round">
            <option value="0" ${s.round_to === 0 ? 'selected' : ''}>Sin redondeo</option>
            <option value="100" ${s.round_to === 100 ? 'selected' : ''}>De a $100</option>
            <option value="500" ${s.round_to === 500 ? 'selected' : ''}>De a $500</option>
            <option value="1000" ${s.round_to === 1000 ? 'selected' : ''}>De a $1.000</option>
          </select>
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Extra luz/gas (%)</label>
          <input class="input tabular" id="st-over" type="number" min="0" max="100" step="1" value="${s.default_overhead_percent}" />
        </div>
        <div class="field">
          <label>Ganancia base (%)</label>
          <input class="input tabular" id="st-pval" type="number" min="15" max="85" step="1" value="${Math.round(s.default_pricing_value)}" />
        </div>
      </div>

      <button type="button" class="btn btn-pink" id="st-save">✓ Guardar preferencias</button>
    </section>

    <section class="surface" style="display:flex;flex-direction:column;gap:9px;">
      <div class="section-head" style="margin-bottom:0;">
        <h2 class="section-title">Copia de seguridad</h2>
        <button type="button" class="btn btn-danger btn-sm" style="min-height:30px;padding:3px 10px;font-size:11.5px;" id="st-reset">Reiniciar ejemplos</button>
      </div>
      <p class="helper-text">Mandate tu copia por WhatsApp o guardala como archivo por si cambiás de celular.</p>
      <div class="grid-2">
        <button type="button" class="btn btn-gold btn-sm" id="st-export">📤 Compartir / Archivo</button>
        <button type="button" class="btn btn-soft btn-sm" id="st-copy-backup">📋 Copiar texto</button>
      </div>
      <div class="grid-2">
        <label class="btn btn-soft btn-sm" style="cursor:pointer;">
          📥 Desde archivo
          <input type="file" id="st-import-file" accept=".json,application/json" style="display:none;" />
        </label>
        <button type="button" class="btn btn-soft btn-sm" id="st-paste-backup">📋 Pegar copia</button>
      </div>
    </section>

    <div style="text-align:center;font-size:11.5px;color:var(--choco-light);padding:2px 0 6px;">
      ${escapeHtml(s.brand_name || 'coco´s recipes')} · hecho con amor ♡
    </div>
  `;
}

export function bindSettingsEvents(container: HTMLElement, ctx: SettingsContext): void {
  const s = ctx.data.settings;

  container.querySelectorAll<HTMLButtonElement>('[data-theme-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hapticTap();
      const themeId = btn.dataset.themePick || 'pastel';
      ctx.onSelectTheme(themeId);
    });
  });

  container.querySelector('#st-save')?.addEventListener('click', () => {
    hapticTap();
    const brandName = container.querySelector<HTMLInputElement>('#st-brand')?.value.trim() || 'coco´s recipes';
    const brandSub = container.querySelector<HTMLInputElement>('#st-sub')?.value.trim() ?? '';
    const next: AppSettings = {
      currency_symbol: s.currency_symbol || '$',
      hourly_labor_rate: Math.max(0, Number(container.querySelector<HTMLInputElement>('#st-hour')?.value) || 0),
      default_overhead_percent: Math.max(0, Number(container.querySelector<HTMLInputElement>('#st-over')?.value) || 0),
      round_to: Math.max(0, Number(container.querySelector<HTMLSelectElement>('#st-round')?.value) || 0),
      default_pricing_mode: 'margin_percent',
      default_pricing_value: Math.min(85, Math.max(15, Number(container.querySelector<HTMLInputElement>('#st-pval')?.value) || 55)),
      theme_id: s.theme_id || 'pastel',
      brand_name: brandName,
      brand_subtitle: brandSub
    };
    ctx.onSaveSettings(next);
  });

  container.querySelector('#st-export')?.addEventListener('click', () => {
    hapticTap();
    ctx.onExportBackup();
  });

  container.querySelector('#st-copy-backup')?.addEventListener('click', () => {
    hapticTap();
    ctx.onCopyBackup();
  });

  container.querySelector('#st-paste-backup')?.addEventListener('click', () => {
    hapticTap();
    ctx.onPasteBackup();
  });

  container.querySelector('#st-import-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const text = await file.text();
    ctx.onImportBackup(text);
  });

  container.querySelector('#st-reset')?.addEventListener('click', () => {
    hapticTap();
    ctx.onResetSamples();
  });
}
