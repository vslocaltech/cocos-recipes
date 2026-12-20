import {
  type AppData,
  type IngredientSource,
  type PantryItem,
  type Recipe,
  type RecipeCostBreakdown,
  type RecipeIngredient,
  type Unit,
  UNIT_META,
  UNIT_OPTIONS,
  escapeHtml,
  formatCurrency,
  formatQuantity,
  hapticTap,
  todayIso,
  uid,
  unitLabel
} from '../types';

export type RecipeSubTab = 'ingredients' | 'pricing' | 'steps';

export interface RecipeDetailContext {
  data: AppData;
  recipe: Recipe;
  subTab: RecipeSubTab;
  scaleFactor: number;
  breakdown: RecipeCostBreakdown;
  onBack: () => void;
  onChangeSubTab: (tab: RecipeSubTab) => void;
  onChangeScale: (scale: number) => void;
  onAutoSaveRecipe: (recipe: Recipe) => void;
  onUpdatePantryItem: (item: PantryItem, affectedCount: number) => void;
  onOpenCookingMode: () => void;
  onScheduleAsOrder: () => void;
  onCopySummary: () => void;
  onEditDetails: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onShowSheet: (html: string, bind: (root: HTMLElement, close: () => void) => void) => void;
}

function unitOptionsHtml(selected: Unit): string {
  return UNIT_OPTIONS.map(
    (u) => `<option value="${u.value}" ${u.value === selected ? 'selected' : ''}>${escapeHtml(u.label)}</option>`
  ).join('');
}

function countRecipesUsingPantry(data: AppData, itemId: string): number {
  return data.recipes.filter(
    (r) =>
      r.ingredients.some((i) => i.source.kind === 'pantry' && i.source.item_id === itemId) ||
      r.packaging.some((p) => p.pantry_item_id === itemId)
  ).length;
}

function previewIngredientCost(qty: number, unit: Unit, pkgSize: number, pkgUnit: Unit, pkgPrice: number): number | null {
  const f1 = UNIT_META[unit];
  const f2 = UNIT_META[pkgUnit];
  if (f1.family !== f2.family || pkgSize <= 0 || pkgPrice < 0) return null;
  const qtyInPkg = (qty * f1.factor) / f2.factor;
  return (qtyInPkg / pkgSize) * pkgPrice;
}

export function renderRecipeDetailView(ctx: RecipeDetailContext): string {
  const { data, recipe, subTab, scaleFactor, breakdown } = ctx;
  const sym = data.settings.currency_symbol || '$';

  const stickyBar = `
    <div class="sticky-cost-strip">
      <button type="button" class="strip-metric" data-jump-sub="ingredients">
        <small>Costo tanda</small>
        <strong class="tabular">${formatCurrency(breakdown.total_batch_cost, sym)}</strong>
      </button>
      <button type="button" class="strip-metric" data-jump-sub="pricing">
        <small>Costo c/u</small>
        <strong class="tabular">${formatCurrency(breakdown.cost_per_unit, sym)}</strong>
      </button>
      <button type="button" class="strip-metric strip-highlight" data-jump-sub="pricing">
        <small>Vender c/u</small>
        <strong class="tabular">${formatCurrency(breakdown.suggested_unit_price, sym)}</strong>
      </button>
    </div>
  `;

  const subtabsNav = `
    <div class="subtabs" role="tablist">
      <button type="button" class="${subTab === 'ingredients' ? 'active' : ''}" data-subtab="ingredients">Ingredientes</button>
      <button type="button" class="${subTab === 'pricing' ? 'active' : ''}" data-subtab="pricing">Precio</button>
      <button type="button" class="${subTab === 'steps' ? 'active' : ''}" data-subtab="steps">Pasos (${recipe.steps.length})</button>
    </div>
  `;

  let tabBody = '';

  if (subTab === 'ingredients') {
    const scalePresets = [
      { v: 0.5, label: '½ tanda' },
      { v: 1, label: '1 tanda' },
      { v: 2, label: '×2' },
      { v: 3, label: '×3' }
    ];

    const scalePills = scalePresets
      .map(
        (s) =>
          `<button type="button" class="pill ${Math.abs(scaleFactor - s.v) < 0.001 ? 'active' : ''}" data-scale="${s.v}">${s.label}</button>`
      )
      .join('');

    const ingRows =
      breakdown.ingredient_lines.length === 0
        ? `<div class="empty-state" style="padding:18px 8px;">
            <p class="helper-text">Tocá <strong>+ Agregar ingrediente</strong> para empezar a calcular cuánto sale esta receta.</p>
          </div>`
        : breakdown.ingredient_lines
            .map((line) => {
              const missing = line.cost <= 0;
              const badge =
                line.source_kind === 'sub_recipe'
                  ? `<span class="tag-pill tag-gold">Base</span>`
                  : '';
              return `
                <button type="button" class="list-row ${line.warning ? 'warn-row' : ''}" data-edit-ing="${escapeHtml(line.id)}">
                  <div class="row-main">
                    <div class="row-title">${escapeHtml(line.name)} ${badge}</div>
                    <div class="row-sub tabular">
                      ${formatQuantity(line.scaled_quantity)} ${unitLabel(line.unit)}
                      ${line.warning ? `· ⚠ ${escapeHtml(line.warning)}` : ''}
                    </div>
                  </div>
                  <div class="row-right">
                    <span class="price-chip tabular ${missing ? 'missing' : ''}">
                      ${missing ? 'Poner precio' : formatCurrency(line.cost, sym)}
                    </span>
                  </div>
                </button>
              `;
            })
            .join('');

    tabBody = `
      <section class="surface" style="padding:12px 14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <span style="font-size:13px;font-weight:700;color:var(--choco-soft);">¿Cuánto vas a preparar?</span>
          <button type="button" class="pill" style="min-height:34px;padding:4px 11px;font-size:12.5px;" id="rd-target-yield-btn">
            ${formatQuantity(breakdown.effective_yield)} ${escapeHtml(recipe.yield_label)} ✎
          </button>
        </div>
        <div class="pill-row">${scalePills}</div>
      </section>

      <section class="surface">
        <div class="section-head">
          <div>
            <h2 class="section-title">Ingredientes</h2>
            <p class="helper-text">Tocá cualquiera para cambiar cantidad o precio</p>
          </div>
          <button type="button" class="btn btn-pink btn-sm" id="rd-add-ing">+ Agregar</button>
        </div>
        <div class="clean-list">${ingRows}</div>
      </section>

      ${
        recipe.steps.length > 0
          ? `<button type="button" class="btn btn-dark" id="rd-start-cooking" style="width:100%;">👩‍🍳 Empezar a cocinar</button>`
          : ''
      }
    `;
  } else if (subTab === 'pricing') {
    const hasPack = recipe.packaging.length > 0;
    const hasOverhead = recipe.overhead_percent > 0;
    const marginVal =
      recipe.pricing_mode === 'margin_percent'
        ? Math.round(recipe.pricing_value)
        : Math.round(breakdown.profit_margin_percent);

    const presets = [
      { label: 'Ajustado', sub: '×2 (50%)', pct: 50 },
      { label: 'Recomendado', sub: '×2.5 (60%)', pct: 60 },
      { label: 'Premium', sub: '×3 (67%)', pct: 67 }
    ];

    const packRows = recipe.packaging
      .map((p, idx) => {
        const computed = breakdown.packaging_lines[idx];
        return `
          <div class="list-row" style="min-height:48px;padding:8px 0;">
            <div class="row-main">
              <div class="row-title" style="font-size:14px;">${escapeHtml(p.name)}</div>
              <div class="row-sub tabular">${formatQuantity(computed?.scaled_quantity ?? p.quantity_per_batch * scaleFactor)} u × ${formatCurrency(computed?.unit_cost ?? p.unit_cost, sym)}</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <strong class="tabular">${formatCurrency(computed?.cost ?? 0, sym)}</strong>
              <button type="button" class="btn btn-danger btn-icon" style="min-width:36px;min-height:36px;font-size:14px;" data-del-pack="${escapeHtml(p.id)}" aria-label="Quitar">✕</button>
            </div>
          </div>
        `;
      })
      .join('');

    tabBody = `
      <section class="sweet-hero">
        <h2 class="section-title" style="margin-bottom:6px;">Resumen de costos</h2>
        <div class="ticket-row"><span>Ingredientes</span><strong class="tabular">${formatCurrency(breakdown.ingredients_cost, sym)}</strong></div>
        ${breakdown.packaging_cost > 0 ? `<div class="ticket-row"><span>Cajita y presentación</span><strong class="tabular">${formatCurrency(breakdown.packaging_cost, sym)}</strong></div>` : ''}
        ${breakdown.overhead_cost > 0 ? `<div class="ticket-row"><span>Luz, gas y merma (${recipe.overhead_percent}%)</span><strong class="tabular">${formatCurrency(breakdown.overhead_cost, sym)}</strong></div>` : ''}
        ${breakdown.labor_cost > 0 ? `<div class="ticket-row"><span>Tu tiempo (${Math.round(recipe.labor_minutes)} min)</span><strong class="tabular">${formatCurrency(breakdown.labor_cost, sym)}</strong></div>` : ''}
        <div class="ticket-row ticket-total">
          <span>Costo total (${formatQuantity(breakdown.effective_yield)} ${escapeHtml(recipe.yield_label)})</span>
          <span class="tabular">${formatCurrency(breakdown.total_batch_cost, sym)}</span>
        </div>

        <div class="big-price-box">
          <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:var(--choco-soft);">
            Precio sugerido (cada uno)
          </div>
          <div class="big-price-amount tabular">${formatCurrency(breakdown.suggested_unit_price, sym)}</div>
          <div style="font-size:13.5px;color:var(--choco-soft);margin-top:2px;" class="tabular">
            Tanda completa: <strong>${formatCurrency(breakdown.suggested_batch_price, sym)}</strong>
          </div>
          <div class="big-profit-line tabular">
            Te quedan limpios ${formatCurrency(breakdown.net_profit_batch, sym)} (${formatCurrency(breakdown.net_profit_unit, sym)} c/u)
          </div>
        </div>
      </section>

      <section class="surface" style="display:flex;flex-direction:column;gap:12px;">
        <h2 class="section-title">¿Cuánto querés ganar?</h2>
        <div class="preset-3">
          ${presets
            .map(
              (pr) => `
              <button type="button" class="preset-btn ${Math.abs(marginVal - pr.pct) <= 2 ? 'active' : ''}" data-margin-preset="${pr.pct}">
                <strong>${pr.label}</strong>
                <small>${pr.sub}</small>
              </button>`
            )
            .join('')}
        </div>
        <div class="field">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label>Ajuste fino de ganancia</label>
            <strong class="tabular" style="color:var(--pink-deep);" id="rd-margin-label">${marginVal}%</strong>
          </div>
          <input class="slider" id="rd-margin-slider" type="range" min="15" max="85" step="1" value="${Math.min(85, Math.max(15, marginVal))}" />
        </div>
      </section>

      <section class="surface" style="display:flex;flex-direction:column;gap:10px;">
        <h2 class="section-title">Gastos opcionales</h2>

        <label class="switch-row">
          <div>
            <strong>¿Sumar luz, gas y merma?</strong>
            <div class="row-sub">Un % extra por horno y desperdicio</div>
          </div>
          <input type="checkbox" id="rd-sw-over" ${hasOverhead ? 'checked' : ''} />
        </label>
        ${
          hasOverhead
            ? `<div class="field" style="padding:0 4px;">
                <label>Porcentaje extra (%)</label>
                <input class="input tabular" id="rd-overhead" type="number" min="1" max="100" step="1" value="${recipe.overhead_percent}" />
              </div>`
            : ''
        }

        <label class="switch-row">
          <div>
            <strong>¿Sumar tus horas de trabajo?</strong>
            <div class="row-sub">Tarifa: ${formatCurrency(data.settings.hourly_labor_rate, sym)}/hora</div>
          </div>
          <input type="checkbox" id="rd-sw-labor" ${recipe.use_labor ? 'checked' : ''} />
        </label>
        ${
          recipe.use_labor
            ? `<div class="field" style="padding:0 4px;">
                <label>¿Cuántos minutos te lleva?</label>
                <input class="input tabular" id="rd-labor-min" type="number" min="5" step="5" value="${recipe.labor_minutes || 30}" />
              </div>`
            : ''
        }

        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:4px;">
          <div>
            <strong style="font-size:14.5px;">Cajita, blonda o bolsa</strong>
            <div class="row-sub">${hasPack ? `${recipe.packaging.length} agregado(s)` : 'Opcional'}</div>
          </div>
          <button type="button" class="btn btn-soft btn-sm" id="rd-add-pack">+ Agregar</button>
        </div>
        ${hasPack ? `<div class="clean-list">${packRows}</div>` : ''}
      </section>

      <div class="grid-2">
        <button type="button" class="btn btn-pink" id="rd-schedule-order">📅 Agendar pedido</button>
        <button type="button" class="btn btn-gold" id="rd-copy-summary">📋 Copiar precio</button>
      </div>
    `;
  } else {
    const stepsHtml =
      recipe.steps.length === 0
        ? `<div class="empty-state">
            <p class="helper-text">Todavía no cargaste pasos para esta receta.</p>
          </div>`
        : recipe.steps
            .map(
              (st, idx) => `
              <div class="step-card">
                <div class="step-num">${idx + 1}</div>
                <div class="row-main">
                  <div style="font-size:15px;color:var(--choco-rich);">${escapeHtml(st.text)}</div>
                  ${
                    st.temperature_c || st.minutes
                      ? `<div style="display:flex;gap:6px;margin-top:6px;">
                          ${st.temperature_c ? `<span class="tag-pill tag-gold">🔥 ${st.temperature_c}°C</span>` : ''}
                          ${st.minutes ? `<span class="tag-pill tag-pink">⏱ ${st.minutes} min</span>` : ''}
                        </div>`
                      : ''
                  }
                </div>
              </div>
            `
            )
            .join('');

    tabBody = `
      ${
        recipe.steps.length > 0
          ? `<button type="button" class="btn btn-pink" id="rd-start-cooking" style="width:100%;">👩‍🍳 Modo Cocina (pantalla grande)</button>`
          : ''
      }
      <section class="surface">
        <div class="section-head">
          <h2 class="section-title">Paso a paso</h2>
          <button type="button" class="btn btn-soft btn-sm" id="rd-edit-details">✎ Editar pasos</button>
        </div>
        <div class="clean-list">${stepsHtml}</div>
      </section>
      ${
        recipe.notes
          ? `<section class="surface">
              <strong style="font-size:13px;color:var(--pink-deep);">Notas y tips</strong>
              <p style="margin:6px 0 0;color:var(--choco-soft);font-size:14.5px;">${escapeHtml(recipe.notes)}</p>
            </section>`
          : ''
      }
    `;
  }

  return `
    ${stickyBar}
    <div class="app-main no-bottom-nav">
      ${subtabsNav}
      ${tabBody}
    </div>
  `;
}

export function bindRecipeDetailEvents(container: HTMLElement, ctx: RecipeDetailContext): void {
  const { data, recipe } = ctx;
  const sym = data.settings.currency_symbol || '$';

  container.querySelectorAll<HTMLButtonElement>('[data-subtab]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onChangeSubTab(b.dataset.subtab as RecipeSubTab);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-jump-sub]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onChangeSubTab(b.dataset.jumpSub as RecipeSubTab);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-scale]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onChangeScale(Number(b.dataset.scale) || 1);
    });
  });

  container.querySelector('#rd-target-yield-btn')?.addEventListener('click', () => {
    ctx.onShowSheet(
      `
        <div class="sheet-header">
          <h3>¿Cuántas querés hacer?</h3>
          <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
        </div>
        <p class="helper-text">La receta base rinde <strong>${formatQuantity(recipe.yield_amount)} ${escapeHtml(recipe.yield_label)}</strong>. Escribí cuántas necesitás y ajustamos todo solo.</p>
        <div class="field">
          <label>Cantidad deseada (${escapeHtml(recipe.yield_label)})</label>
          <input class="input tabular" id="ty-val" type="number" min="0.5" step="any" value="${formatQuantity(ctx.breakdown.effective_yield).replace(',', '.')}" />
        </div>
        <button type="button" class="btn btn-pink" id="ty-apply">Ajustar receta</button>
      `,
      (root, close) => {
        root.querySelector('#ty-apply')?.addEventListener('click', () => {
          const val = Number(root.querySelector<HTMLInputElement>('#ty-val')?.value);
          if (val > 0 && recipe.yield_amount > 0) {
            ctx.onChangeScale(val / recipe.yield_amount);
          }
          close();
        });
      }
    );
  });

  container.querySelectorAll<HTMLButtonElement>('[data-edit-ing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ing = recipe.ingredients.find((i) => i.id === btn.dataset.editIng);
      if (ing) openFriendlyIngredientEditSheet(ctx, recipe, ing, sym);
    });
  });

  container.querySelector('#rd-add-ing')?.addEventListener('click', () => {
    openFriendlyAddIngredientSheet(ctx, recipe, sym);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-margin-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      const next = structuredClone(recipe);
      next.pricing_mode = 'margin_percent';
      next.pricing_value = Number(b.dataset.marginPreset) || 60;
      ctx.onAutoSaveRecipe(next);
    });
  });

  const slider = container.querySelector<HTMLInputElement>('#rd-margin-slider');
  if (slider) {
    slider.addEventListener('input', () => {
      const lbl = container.querySelector('#rd-margin-label');
      if (lbl) lbl.textContent = `${slider.value}%`;
    });
    slider.addEventListener('change', () => {
      const next = structuredClone(recipe);
      next.pricing_mode = 'margin_percent';
      next.pricing_value = Number(slider.value) || 60;
      ctx.onAutoSaveRecipe(next);
    });
  }

  container.querySelector('#rd-sw-over')?.addEventListener('change', (e) => {
    hapticTap();
    const checked = (e.target as HTMLInputElement).checked;
    const next = structuredClone(recipe);
    next.overhead_percent = checked ? Math.max(1, data.settings.default_overhead_percent || 10) : 0;
    ctx.onAutoSaveRecipe(next);
  });

  container.querySelector('#rd-overhead')?.addEventListener('change', (e) => {
    const next = structuredClone(recipe);
    next.overhead_percent = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
    ctx.onAutoSaveRecipe(next);
  });

  container.querySelector('#rd-sw-labor')?.addEventListener('change', (e) => {
    hapticTap();
    const next = structuredClone(recipe);
    next.use_labor = (e.target as HTMLInputElement).checked;
    if (next.use_labor && next.labor_minutes <= 0) next.labor_minutes = 30;
    ctx.onAutoSaveRecipe(next);
  });

  container.querySelector('#rd-labor-min')?.addEventListener('change', (e) => {
    const next = structuredClone(recipe);
    next.labor_minutes = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
    ctx.onAutoSaveRecipe(next);
  });

  container.querySelector('#rd-add-pack')?.addEventListener('click', () => {
    openAddPackagingSheet(ctx, recipe, sym);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-pack]').forEach((b) => {
    b.addEventListener('click', () => {
      const next = structuredClone(recipe);
      next.packaging = next.packaging.filter((p) => p.id !== b.dataset.delPack);
      ctx.onAutoSaveRecipe(next);
    });
  });

  container.querySelector('#rd-start-cooking')?.addEventListener('click', () => {
    hapticTap();
    ctx.onOpenCookingMode();
  });
  container.querySelector('#rd-schedule-order')?.addEventListener('click', () => {
    hapticTap();
    ctx.onScheduleAsOrder();
  });
  container.querySelector('#rd-copy-summary')?.addEventListener('click', () => {
    hapticTap();
    ctx.onCopySummary();
  });
  container.querySelector('#rd-edit-details')?.addEventListener('click', ctx.onEditDetails);
}

function openFriendlyIngredientEditSheet(
  ctx: RecipeDetailContext,
  recipe: Recipe,
  ing: RecipeIngredient,
  sym: string
): void {
  const { data } = ctx;
  const pantryItem =
    ing.source.kind === 'pantry' ? data.pantry.find((p) => p.id === (ing.source as { item_id: string }).item_id) : undefined;
  const subRecipe =
    ing.source.kind === 'sub_recipe'
      ? data.recipes.find((r) => r.id === (ing.source as { recipe_id: string }).recipe_id)
      : undefined;

  const title = pantryItem
    ? pantryItem.name
    : subRecipe
      ? subRecipe.name
      : ing.source.kind === 'custom'
        ? ing.source.name
        : 'Ingrediente';

  const initPkgSize = pantryItem ? pantryItem.package_size : ing.source.kind === 'custom' ? ing.source.package_size : 1;
  const initPkgUnit: Unit = pantryItem ? pantryItem.package_unit : ing.source.kind === 'custom' ? ing.source.package_unit : 'unit';
  const initPkgPrice = pantryItem ? pantryItem.package_price : ing.source.kind === 'custom' ? ing.source.package_price : 0;

  ctx.onShowSheet(
    `
      <div class="sheet-header">
        <h3>${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>

      <div class="surface" style="padding:12px;display:flex;flex-direction:column;gap:8px;">
        <strong style="font-size:13.5px;color:var(--pink-deep);">1. ¿Cuánto lleva esta receta?</strong>
        <div class="grid-2">
          <input class="input tabular" id="sh-qty" type="number" step="any" min="0" value="${ing.quantity}" />
          <select class="select" id="sh-unit">${unitOptionsHtml(ing.unit)}</select>
        </div>
      </div>

      ${
        subRecipe
          ? `<div class="calc-preview-banner">Esta es una receta base (${formatQuantity(subRecipe.yield_amount)} ${unitLabel(subRecipe.yield_unit)}). Su precio se calcula solo.</div>`
          : `
            <div class="surface" style="padding:12px;display:flex;flex-direction:column;gap:10px;">
              <strong style="font-size:13.5px;color:var(--pink-deep);">2. ¿Cuánto pagaste el paquete?</strong>
              <div class="field">
                <label>Precio que pagaste (${sym})</label>
                <input class="input tabular" id="sh-pkg-price" type="number" step="any" min="0" value="${initPkgPrice || ''}" placeholder="Ej. 2800" />
              </div>
              <div class="grid-2">
                <div class="field">
                  <label>¿Cuánto trae?</label>
                  <input class="input tabular" id="sh-pkg-size" type="number" step="any" min="0.01" value="${initPkgSize}" />
                </div>
                <div class="field">
                  <label>Unidad</label>
                  <select class="select" id="sh-pkg-unit">${unitOptionsHtml(initPkgUnit)}</select>
                </div>
              </div>
              <div class="calc-preview-banner tabular" id="sh-live-preview">Calculando...</div>
            </div>
          `
      }

      <div style="display:grid;grid-template-columns:auto 1fr;gap:8px;">
        <button type="button" class="btn btn-danger" id="sh-del">Quitar</button>
        <button type="button" class="btn btn-pink" id="sh-save">✓ Listo</button>
      </div>
    `,
    (root, close) => {
      const qtyEl = root.querySelector<HTMLInputElement>('#sh-qty')!;
      const unitEl = root.querySelector<HTMLSelectElement>('#sh-unit')!;
      const priceEl = root.querySelector<HTMLInputElement>('#sh-pkg-price');
      const sizeEl = root.querySelector<HTMLInputElement>('#sh-pkg-size');
      const pUnitEl = root.querySelector<HTMLSelectElement>('#sh-pkg-unit');
      const previewEl = root.querySelector<HTMLElement>('#sh-live-preview');

      const updateLive = () => {
        if (!previewEl || !priceEl || !sizeEl || !pUnitEl) return;
        const c = previewIngredientCost(
          Number(qtyEl.value) || 0,
          unitEl.value as Unit,
          Number(sizeEl.value) || 0,
          pUnitEl.value as Unit,
          Number(priceEl.value) || 0
        );
        previewEl.textContent =
          c === null
            ? 'Elegí unidades compatibles (ej. g con kg, o ml con L)'
            : `Sale ${formatCurrency(c, sym)} para esta receta`;
      };
      updateLive();
      [qtyEl, unitEl, priceEl, sizeEl, pUnitEl].forEach((el) => el?.addEventListener('input', updateLive));
      [unitEl, pUnitEl].forEach((el) => el?.addEventListener('change', updateLive));

      root.querySelector('#sh-del')?.addEventListener('click', () => {
        const next = structuredClone(recipe);
        next.ingredients = next.ingredients.filter((i) => i.id !== ing.id);
        ctx.onAutoSaveRecipe(next);
        close();
      });

      root.querySelector('#sh-save')?.addEventListener('click', () => {
        const next = structuredClone(recipe);
        const target = next.ingredients.find((i) => i.id === ing.id);
        if (!target) return close();
        target.quantity = Math.max(0, Number(qtyEl.value) || 0);
        target.unit = unitEl.value as Unit;

        if (pantryItem && priceEl && sizeEl && pUnitEl) {
          const newPrice = Math.max(0, Number(priceEl.value) || 0);
          const newSize = Math.max(0.01, Number(sizeEl.value) || pantryItem.package_size);
          const newUnit = pUnitEl.value as Unit;
          const changed =
            newPrice !== pantryItem.package_price ||
            newSize !== pantryItem.package_size ||
            newUnit !== pantryItem.package_unit;
          ctx.onAutoSaveRecipe(next);
          if (changed) {
            ctx.onUpdatePantryItem(
              { ...pantryItem, package_price: newPrice, package_size: newSize, package_unit: newUnit, updated_at: todayIso() },
              countRecipesUsingPantry(data, pantryItem.id)
            );
          }
          hapticTap();
          close();
          return;
        } else if (target.source.kind === 'custom' && priceEl && sizeEl && pUnitEl) {
          target.source.package_price = Math.max(0, Number(priceEl.value) || 0);
          target.source.package_size = Math.max(0.01, Number(sizeEl.value) || 1);
          target.source.package_unit = pUnitEl.value as Unit;
        }

        hapticTap();
        ctx.onAutoSaveRecipe(next);
        close();
      });
    }
  );
}

function openFriendlyAddIngredientSheet(ctx: RecipeDetailContext, recipe: Recipe, sym: string): void {
  const { data } = ctx;
  let tab: 'pantry' | 'new' | 'sub' = 'pantry';
  let filter = '';

  const render = (root: HTMLElement, close: () => void) => {
    const pantryFiltered = data.pantry.filter(
      (p) => p.category !== 'Packaging' && (!filter || p.name.toLowerCase().includes(filter.toLowerCase()))
    );
    const subRecipes = data.recipes.filter((r) => r.id !== recipe.id);

    root.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <h3>Agregar ingrediente</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>
      <div class="subtabs">
        <button type="button" class="${tab === 'pantry' ? 'active' : ''}" data-at="pantry">Mis Precios</button>
        <button type="button" class="${tab === 'new' ? 'active' : ''}" data-at="new">Nuevo</button>
        <button type="button" class="${tab === 'sub' ? 'active' : ''}" data-at="sub">Base</button>
      </div>

      ${
        tab === 'pantry'
          ? `
            <input class="input" id="ai-search" placeholder="🔍 Buscar harina, manteca, huevos..." value="${escapeHtml(filter)}" />
            <div class="clean-list" style="max-height:220px;overflow-y:auto;">
              ${
                pantryFiltered.length === 0
                  ? `<div class="empty-state" style="padding:12px;">No encontrado. Tocá la solapa <strong>Nuevo</strong> para crearlo.</div>`
                  : pantryFiltered
                      .map(
                        (p) => `
                        <button type="button" class="list-row" style="min-height:48px;" data-pick-p="${escapeHtml(p.id)}">
                          <div class="row-main">
                            <div class="row-title">${escapeHtml(p.name)}</div>
                            <div class="row-sub tabular">${formatQuantity(p.package_size)} ${unitLabel(p.package_unit)} = ${formatCurrency(p.package_price, sym)}</div>
                          </div>
                          <span class="tag-pill tag-pink">+ Elegir</span>
                        </button>
                      `
                      )
                      .join('')
              }
            </div>
          `
          : tab === 'new'
            ? `
              <div class="field"><label>Nombre del ingrediente</label><input class="input" id="an-name" placeholder="Ej. Frutillas frescas" /></div>
              <div class="grid-2">
                <div class="field"><label>¿Cuánto lleva?</label><input class="input tabular" id="an-qty" type="number" step="any" value="100" /></div>
                <div class="field"><label>Unidad</label><select class="select" id="an-unit">${unitOptionsHtml('gram')}</select></div>
              </div>
              <div class="field"><label>¿Cuánto pagaste el paquete? (${sym})</label><input class="input tabular" id="an-pprice" type="number" step="any" placeholder="Ej. 3500" /></div>
              <div class="grid-2">
                <div class="field"><label>Trae el paquete</label><input class="input tabular" id="an-psize" type="number" step="any" value="1" /></div>
                <div class="field"><label>Unidad paquete</label><select class="select" id="an-punit">${unitOptionsHtml('kilogram')}</select></div>
              </div>
              <label class="switch-row">
                <span style="font-size:13.5px;font-weight:700;">Guardar también en "Mis Precios"</span>
                <input type="checkbox" id="an-save-pantry" checked />
              </label>
              <button type="button" class="btn btn-pink" id="an-confirm">+ Sumar ingrediente</button>
            `
            : `
              <div class="clean-list">
                ${
                  subRecipes.length === 0
                    ? `<div class="empty-state">No tenés otras recetas para usar como base todavía.</div>`
                    : subRecipes
                        .map(
                          (r) => `
                          <button type="button" class="list-row" data-pick-sub="${escapeHtml(r.id)}">
                            <div class="row-main">
                              <div class="row-title">🧈 ${escapeHtml(r.name)}</div>
                              <div class="row-sub">Rinde ${formatQuantity(r.yield_amount)} ${escapeHtml(r.yield_label)}</div>
                            </div>
                            <span class="tag-pill tag-gold">+ Usar</span>
                          </button>
                        `
                        )
                        .join('')
                }
              </div>
            `
      }
    `;

    root.querySelector('[data-close]')?.addEventListener('click', close);
    root.querySelectorAll<HTMLButtonElement>('[data-at]').forEach((b) => {
      b.addEventListener('click', () => {
        tab = b.dataset.at as 'pantry' | 'new' | 'sub';
        render(root, close);
      });
    });

    const searchIn = root.querySelector<HTMLInputElement>('#ai-search');
    searchIn?.addEventListener('input', () => {
      filter = searchIn.value;
      render(root, close);
      const again = root.querySelector<HTMLInputElement>('#ai-search');
      if (again) {
        again.focus();
        again.setSelectionRange(filter.length, filter.length);
      }
    });

    root.querySelectorAll<HTMLButtonElement>('[data-pick-p]').forEach((b) => {
      b.addEventListener('click', () => {
        const item = data.pantry.find((p) => p.id === b.dataset.pickP);
        if (!item) return;
        const defaultUnit: Unit =
          item.package_unit === 'kilogram' ? 'gram' : item.package_unit === 'liter' ? 'milliliter' : 'unit';
        const defaultQty = defaultUnit === 'gram' || defaultUnit === 'milliliter' ? 100 : 1;
        const newIng: RecipeIngredient = {
          id: uid('ing'),
          source: { kind: 'pantry', item_id: item.id },
          quantity: defaultQty,
          unit: defaultUnit,
          note: ''
        };
        const next = structuredClone(recipe);
        next.ingredients.push(newIng);
        ctx.onAutoSaveRecipe(next);
        close();
        openFriendlyIngredientEditSheet(ctx, next, newIng, sym);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-pick-sub]').forEach((b) => {
      b.addEventListener('click', () => {
        const sub = data.recipes.find((r) => r.id === b.dataset.pickSub);
        if (!sub) return;
        const newIng: RecipeIngredient = {
          id: uid('ing'),
          source: { kind: 'sub_recipe', recipe_id: sub.id },
          quantity: sub.yield_amount,
          unit: sub.yield_unit,
          note: ''
        };
        const next = structuredClone(recipe);
        next.ingredients.push(newIng);
        ctx.onAutoSaveRecipe(next);
        close();
        openFriendlyIngredientEditSheet(ctx, next, newIng, sym);
      });
    });

    root.querySelector('#an-confirm')?.addEventListener('click', () => {
      const name = root.querySelector<HTMLInputElement>('#an-name')?.value.trim() || '';
      if (!name) {
        root.querySelector<HTMLInputElement>('#an-name')?.focus();
        return;
      }
      const qty = Math.max(0, Number(root.querySelector<HTMLInputElement>('#an-qty')?.value) || 0);
      const unit = root.querySelector<HTMLSelectElement>('#an-unit')?.value as Unit;
      const pPrice = Math.max(0, Number(root.querySelector<HTMLInputElement>('#an-pprice')?.value) || 0);
      const pSize = Math.max(0.01, Number(root.querySelector<HTMLInputElement>('#an-psize')?.value) || 1);
      const pUnit = root.querySelector<HTMLSelectElement>('#an-punit')?.value as Unit;
      const savePantry = root.querySelector<HTMLInputElement>('#an-save-pantry')?.checked ?? true;

      let source: IngredientSource;
      if (savePantry) {
        const newId = uid('p');
        ctx.onUpdatePantryItem(
          {
            id: newId,
            name,
            category: 'Otros',
            package_size: pSize,
            package_unit: pUnit,
            package_price: pPrice,
            notes: '',
            updated_at: todayIso()
          },
          1
        );
        source = { kind: 'pantry', item_id: newId };
      } else {
        source = { kind: 'custom', name, package_size: pSize, package_unit: pUnit, package_price: pPrice };
      }

      const next = structuredClone(recipe);
      next.ingredients.push({ id: uid('ing'), source, quantity: qty, unit, note: '' });
      ctx.onAutoSaveRecipe(next);
      hapticTap();
      close();
    });
  };

  ctx.onShowSheet('', render);
}

function openAddPackagingSheet(ctx: RecipeDetailContext, recipe: Recipe, sym: string): void {
  const packItems = ctx.data.pantry.filter((p) => p.category === 'Packaging');
  const opts = packItems
    .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${formatCurrency(p.package_price, sym)})</option>`)
    .join('');

  ctx.onShowSheet(
    `
      <div class="sheet-header">
        <h3>Sumar cajita o bolsa</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>
      ${opts ? `<div class="field"><label>Elegir de Mis Precios (opcional)</label><select class="select" id="pk-pantry"><option value="">— Escribir a mano —</option>${opts}</select></div>` : ''}
      <div class="field"><label>Nombre</label><input class="input" id="pk-name" placeholder="Ej. Caja, blonda, moño..." /></div>
      <div class="grid-2">
        <div class="field"><label>Precio por unidad (${sym})</label><input class="input tabular" id="pk-cost" type="number" min="0" step="any" placeholder="Ej. 800" /></div>
        <div class="field"><label>Cantidad por tanda</label><input class="input tabular" id="pk-qty" type="number" min="0.1" step="any" value="1" /></div>
      </div>
      <button type="button" class="btn btn-pink" id="pk-add">+ Sumar</button>
    `,
    (root, close) => {
      const sel = root.querySelector<HTMLSelectElement>('#pk-pantry');
      const nameIn = root.querySelector<HTMLInputElement>('#pk-name')!;
      const costIn = root.querySelector<HTMLInputElement>('#pk-cost')!;
      sel?.addEventListener('change', () => {
        const found = packItems.find((p) => p.id === sel.value);
        if (found) {
          nameIn.value = found.name;
          costIn.value = String(found.package_price / Math.max(0.01, found.package_size));
        }
      });
      root.querySelector('#pk-add')?.addEventListener('click', () => {
        const pid = sel?.value || null;
        const name = nameIn.value.trim() || 'Presentación';
        const cost = Math.max(0, Number(costIn.value) || 0);
        const qty = Math.max(0.01, Number(root.querySelector<HTMLInputElement>('#pk-qty')?.value) || 1);
        const next = structuredClone(recipe);
        next.packaging.push({ id: uid('pk'), name, pantry_item_id: pid, unit_cost: cost, quantity_per_batch: qty });
        ctx.onAutoSaveRecipe(next);
        close();
      });
    }
  );
}
