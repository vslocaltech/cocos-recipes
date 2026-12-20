import {
  type AppData,
  type PantryItem,
  type Unit,
  PANTRY_CATEGORIES,
  UNIT_OPTIONS,
  escapeHtml,
  formatCurrency,
  formatQuantity,
  formatUnitPrice,
  hapticTap,
  pantryUnitCost,
  todayIso,
  unitLabel
} from '../types';

export interface PantryContext {
  data: AppData;
  search: string;
  category: string;
  onSearch: (q: string) => void;
  onCategory: (cat: string) => void;
  onSaveItem: (item: PantryItem, affectedCount: number) => void;
  onDeleteItem: (id: string) => void;
  onShowSheet: (html: string, bind: (root: HTMLElement, close: () => void) => void) => void;
}

function usageCount(data: AppData, itemId: string): number {
  return data.recipes.filter(
    (r) =>
      r.ingredients.some((i) => i.source.kind === 'pantry' && i.source.item_id === itemId) ||
      r.packaging.some((p) => p.pantry_item_id === itemId)
  ).length;
}

export function renderPantryView(ctx: PantryContext): string {
  const { data, search, category } = ctx;
  const sym = data.settings.currency_symbol || '$';
  const cats = ['Todos', ...PANTRY_CATEGORIES];
  const q = search.trim().toLowerCase();

  const items = data.pantry.filter((item) => {
    if (category !== 'Todos' && item.category !== category) return false;
    if (q && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) return false;
    return true;
  });

  const pills = cats
    .map(
      (c) =>
        `<button type="button" class="pill ${category === c ? 'active' : ''}" data-pc="${escapeHtml(c)}">${escapeHtml(c)}</button>`
    )
    .join('');

  const rows =
    items.length === 0
      ? `<div class="empty-state">No hay ingredientes acá. Tocá <strong>+ Nuevo precio</strong> para sumar uno.</div>`
      : items
          .map((item) => {
            const uses = usageCount(data, item.id);
            const uCost = pantryUnitCost(item);
            return `
              <button type="button" class="list-row" data-edit-p="${escapeHtml(item.id)}">
                <div class="row-main">
                  <div class="row-title">${escapeHtml(item.name)}</div>
                  <div class="row-sub tabular">
                    ${formatQuantity(item.package_size)} ${unitLabel(item.package_unit)} · ${formatUnitPrice(uCost, item.package_unit, sym)}${
                      uses > 0 ? ` · en ${uses} receta${uses === 1 ? '' : 's'}` : ''
                    }
                  </div>
                </div>
                <div class="row-right">
                  <span class="price-chip tabular ${item.package_price <= 0 ? 'missing' : ''}">
                    ${item.package_price <= 0 ? 'Poner precio' : `${formatCurrency(item.package_price, sym)} ✎`}
                  </span>
                </div>
              </button>
            `;
          })
          .join('');

  return `
    <section style="display:flex;flex-direction:column;gap:10px;">
      <div class="section-head" style="margin-bottom:0;">
        <div>
          <h2 class="section-title">Mis Precios</h2>
          <p class="helper-text">Si sube algo en el súper, cambialo acá y se actualizan todas tus recetas.</p>
        </div>
        <button type="button" class="btn btn-pink btn-sm" id="pan-new-btn">+ Nuevo</button>
      </div>
      <input type="search" class="input" id="pan-search" placeholder="🔍 Buscar harina, manteca, huevos..." value="${escapeHtml(search)}" />
      <div class="pill-row">${pills}</div>
    </section>

    <section class="surface">
      <div class="clean-list">${rows}</div>
    </section>
  `;
}

export function bindPantryEvents(container: HTMLElement, ctx: PantryContext): void {
  const sym = ctx.data.settings.currency_symbol || '$';
  const searchEl = container.querySelector<HTMLInputElement>('#pan-search');
  searchEl?.addEventListener('input', () => ctx.onSearch(searchEl.value));

  container.querySelectorAll<HTMLButtonElement>('[data-pc]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onCategory(b.dataset.pc!);
    });
  });

  container.querySelector('#pan-new-btn')?.addEventListener('click', () => {
    openPantrySheet(
      ctx,
      {
        id: '',
        name: '',
        category: ctx.category !== 'Todos' ? ctx.category : 'Secos',
        package_size: 1,
        package_unit: 'kilogram',
        package_price: 0,
        notes: '',
        updated_at: todayIso()
      },
      sym
    );
  });

  container.querySelectorAll<HTMLButtonElement>('[data-edit-p]').forEach((b) => {
    b.addEventListener('click', () => {
      const found = ctx.data.pantry.find((p) => p.id === b.dataset.editP);
      if (found) openPantrySheet(ctx, found, sym);
    });
  });
}

function openPantrySheet(ctx: PantryContext, item: PantryItem, sym: string): void {
  const isNew = !item.id;
  const uses = isNew ? 0 : usageCount(ctx.data, item.id);
  const catOpts = PANTRY_CATEGORIES.map(
    (c) => `<option value="${c}" ${item.category === c ? 'selected' : ''}>${c}</option>`
  ).join('');
  const uOpts = UNIT_OPTIONS.map(
    (u) => `<option value="${u.value}" ${item.package_unit === u.value ? 'selected' : ''}>${escapeHtml(u.label)}</option>`
  ).join('');

  ctx.onShowSheet(
    `
      <div class="sheet-header">
        <h3>${isNew ? 'Nuevo ingrediente' : escapeHtml(item.name)}</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>
      ${
        !isNew && uses > 0
          ? `<div class="calc-preview-banner">Se usa en ${uses} receta${uses === 1 ? '' : 's'} — al guardar se recalculan solas ✨</div>`
          : ''
      }
      <div class="field">
        <label>¿Cuánto pagaste el paquete? (${sym})</label>
        <input class="input tabular" style="font-size:20px;font-weight:800;" id="ps-price" type="number" step="any" min="0" value="${item.package_price || ''}" placeholder="Ej. 2800" />
      </div>
      <div class="grid-2">
        <div class="field"><label>¿Cuánto trae?</label><input class="input tabular" id="ps-size" type="number" step="any" min="0.01" value="${item.package_size}" /></div>
        <div class="field"><label>Unidad</label><select class="select" id="ps-unit">${uOpts}</select></div>
      </div>
      <div class="field"><label>Nombre</label><input class="input" id="ps-name" value="${escapeHtml(item.name)}" placeholder="Ej. Manteca, Harina 0000..." /></div>
      <div class="field"><label>Categoría</label><select class="select" id="ps-cat">${catOpts}</select></div>
      <div style="display:grid;grid-template-columns:${isNew ? '1fr' : 'auto 1fr'};gap:8px;margin-top:4px;">
        ${isNew ? '' : `<button type="button" class="btn btn-danger" id="ps-del">Borrar</button>`}
        <button type="button" class="btn btn-pink" id="ps-save">✓ Guardar precio</button>
      </div>
    `,
    (root, close) => {
      root.querySelector('#ps-del')?.addEventListener('click', () => {
        ctx.onDeleteItem(item.id);
        close();
      });
      root.querySelector('#ps-save')?.addEventListener('click', () => {
        const name = root.querySelector<HTMLInputElement>('#ps-name')?.value.trim() ?? '';
        if (!name) {
          root.querySelector<HTMLInputElement>('#ps-name')?.focus();
          return;
        }
        const saved: PantryItem = {
          id: item.id,
          name,
          category: root.querySelector<HTMLSelectElement>('#ps-cat')?.value || 'Secos',
          package_size: Math.max(0.01, Number(root.querySelector<HTMLInputElement>('#ps-size')?.value) || 1),
          package_unit: (root.querySelector<HTMLSelectElement>('#ps-unit')?.value as Unit) || 'gram',
          package_price: Math.max(0, Number(root.querySelector<HTMLInputElement>('#ps-price')?.value) || 0),
          notes: item.notes || '',
          updated_at: todayIso()
        };
        hapticTap();
        ctx.onSaveItem(saved, uses);
        close();
      });
    }
  );
}
