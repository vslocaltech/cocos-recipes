import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/700.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import '@fontsource/nunito-sans/400.css';
import '@fontsource/nunito-sans/600.css';
import '@fontsource/nunito-sans/700.css';
import '@fontsource/nunito-sans/800.css';

import './styles/theme.css';
import './styles/app.css';

import { api, calculateClientMirror, isTauriRuntime } from './api/bridge';
import { applyTheme } from './themes';
import {
  type AppData,
  type Order,
  type OrderStatus,
  type Recipe,
  type RecipeCostBreakdown,
  escapeHtml,
  formatCurrency,
  formatQuantity,
  hapticTap,
  todayIso,
  unitLabel
} from './types';
import {
  type RecipeSubTab,
  bindRecipeDetailEvents,
  renderRecipeDetailView
} from './views/calculatorView';
import { openCookingMode } from './views/cookingModeView';
import { openImportRecipeSheet } from './views/importRecipeModal';
import {
  type OrdersFilter,
  type OrdersSubTab,
  type ShoppingScope,
  bindOrdersEvents,
  openOrderEditorSheet,
  renderOrdersView
} from './views/ordersView';
import { bindPantryEvents, renderPantryView } from './views/pantryView';
import { createEmptyRecipe, openRecipeEditorSheet } from './views/recipeEditorModal';
import { bindRecipesEvents, renderRecipesView } from './views/recipesView';
import { bindSettingsEvents, renderSettingsView } from './views/settingsView';

type MainTab = 'recipes' | 'pantry' | 'orders' | 'settings';

const state: {
  tab: MainTab;
  data: AppData | null;
  openRecipeId: string | null;
  recipeSubTab: RecipeSubTab;
  scaleFactor: number;
  breakdown: RecipeCostBreakdown | null;
  recipeSearch: string;
  recipeFilter: string;
  pantrySearch: string;
  pantryCategory: string;
  pantryQuickEdit: boolean;
  ordersSubTab: OrdersSubTab;
  ordersMonthKey: string;
  ordersFilter: OrdersFilter;
  shoppingScope: ShoppingScope;
  selectedOrderIds: string[];
  justSaved: boolean;
} = {
  tab: 'recipes',
  data: null,
  openRecipeId: null,
  recipeSubTab: 'ingredients',
  scaleFactor: 1,
  breakdown: null,
  recipeSearch: '',
  recipeFilter: 'Todas',
  pantrySearch: '',
  pantryCategory: 'Todos',
  pantryQuickEdit: false,
  ordersSubTab: 'agenda',
  ordersMonthKey: todayIso().slice(0, 7),
  ordersFilter: 'active',
  shoppingScope: 'active',
  selectedOrderIds: [],
  justSaved: false
};

let toastTimer: number | null = null;
function showToast(msg: string): void {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), 2700);
}

let savedTimer: number | null = null;
function flashSaved(): void {
  state.justSaved = true;
  if (savedTimer !== null) window.clearTimeout(savedTimer);
  savedTimer = window.setTimeout(() => {
    state.justSaved = false;
    const pill = document.querySelector<HTMLElement>('#save-indicator');
    if (pill) pill.style.opacity = '0';
  }, 1800);
}

function showSheet(html: string, bind: (root: HTMLElement, close: () => void) => void): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  const panel = document.createElement('div');
  panel.className = 'sheet-panel';
  if (html) {
    panel.innerHTML = `<div class="sheet-handle"></div>${html}`;
  }
  backdrop.appendChild(panel);
  document.body.classList.add('sheet-open');
  const close = () => {
    backdrop.remove();
    if (!document.querySelector('.sheet-backdrop')) {
      document.body.classList.remove('sheet-open');
    }
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  bind(panel, close);
  panel.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
  document.body.appendChild(backdrop);
}

function askConfirm(opts: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}): void {
  showSheet(
    `
      <div class="sheet-header">
        <h3>${escapeHtml(opts.title)}</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>
      <p class="helper-text" style="font-size:14px;color:var(--choco-soft);">${escapeHtml(opts.message)}</p>
      <div class="grid-2" style="margin-top:4px;">
        <button type="button" class="btn btn-soft" data-close>Cancelar</button>
        <button type="button" class="btn ${opts.danger === false ? 'btn-pink' : 'btn-danger'}" id="cf-ok">${escapeHtml(opts.confirmLabel)}</button>
      </div>
    `,
    (root, close) => {
      root.querySelector('#cf-ok')?.addEventListener('click', async () => {
        hapticTap();
        close();
        await opts.onConfirm();
      });
    }
  );
}

function getOpenRecipe(): Recipe | null {
  if (!state.data || !state.openRecipeId) return null;
  return state.data.recipes.find((r) => r.id === state.openRecipeId) ?? null;
}

async function recomputeBreakdown(): Promise<void> {
  const recipe = getOpenRecipe();
  if (!state.data || !recipe) {
    state.breakdown = null;
    return;
  }
  try {
    state.breakdown = isTauriRuntime()
      ? await api.calculateRecipe(recipe.id, state.scaleFactor, state.data)
      : calculateClientMirror(recipe, state.scaleFactor, state.data);
  } catch {
    state.breakdown = calculateClientMirror(recipe, state.scaleFactor, state.data);
  }
}

async function refreshAndRender(): Promise<void> {
  await recomputeBreakdown();
  render();
}

function copySummary(recipe: Recipe, b: RecipeCostBreakdown): void {
  if (!state.data) return;
  const sym = state.data.settings.currency_symbol || '$';
  const lines = [
    `🧁 ${recipe.name} (${formatQuantity(b.effective_yield)} ${recipe.yield_label})`,
    '',
    'Ingredientes:',
    ...b.ingredient_lines.map(
      (l) => `• ${l.name}: ${formatQuantity(l.scaled_quantity)} ${unitLabel(l.unit)} (${formatCurrency(l.cost, sym)})`
    ),
    '',
    `Costo total: ${formatCurrency(b.total_batch_cost, sym)} (${formatCurrency(b.cost_per_unit, sym)} c/u)`,
    `Precio sugerido: ${formatCurrency(b.suggested_unit_price, sym)} c/u · Tanda: ${formatCurrency(b.suggested_batch_price, sym)}`,
    `Ganancia neta: ${formatCurrency(b.net_profit_batch, sym)}`
  ];
  api.writeClipboardText(lines.join('\n')).then(
    () => showToast('📋 Presupuesto copiado para WhatsApp'),
    () => showToast('No se pudo copiar al portapapeles')
  );
}

function render(): void {
  const root = document.getElementById('app');
  if (!root || !state.data) return;

  const openRecipe = getOpenRecipe();

  // Vista Unificada de Receta + Calculadora
  if (openRecipe && state.breakdown) {
    const detailCtx = {
      data: state.data,
      recipe: openRecipe,
      subTab: state.recipeSubTab,
      scaleFactor: state.scaleFactor,
      breakdown: state.breakdown,
      onBack: () => {
        state.openRecipeId = null;
        state.scaleFactor = 1;
        render();
      },
      onChangeSubTab: (t: RecipeSubTab) => {
        state.recipeSubTab = t;
        render();
      },
      onChangeScale: (s: number) => {
        state.scaleFactor = Math.max(0.05, Math.min(50, s));
        void refreshAndRender();
      },
      onAutoSaveRecipe: async (updated: Recipe) => {
        try {
          updated.updated_at = todayIso();
          state.data = await api.upsertRecipe(updated);
          flashSaved();
          await refreshAndRender();
        } catch (err) {
          showToast(String(err));
        }
      },
      onUpdatePantryItem: async (item: AppData['pantry'][number], affected: number) => {
        try {
          state.data = await api.upsertPantryItem(item);
          flashSaved();
          showToast(
            affected > 1
              ? `✨ Precio actualizado en ${affected} recetas`
              : '✓ Precio guardado en Mis Precios'
          );
          await refreshAndRender();
        } catch (err) {
          showToast(String(err));
        }
      },
      onOpenCookingMode: () => {
        openCookingMode(state.data!, openRecipe, state.scaleFactor, () => {}, showToast);
      },
      onScheduleAsOrder: () => {
        openOrderEditorSheet(
          state.data!,
          null,
          async (order) => {
            state.data = await api.upsertOrder(order);
            state.ordersMonthKey = order.delivery_date.slice(0, 7) || state.ordersMonthKey;
            showToast('📅 Pedido agendado');
            render();
          },
          null,
          showSheet,
          { recipeId: openRecipe.id, scaleFactor: state.scaleFactor }
        );
      },
      onCopySummary: () => copySummary(openRecipe, state.breakdown!),
      onEditDetails: () => {
        openRecipeEditorSheet(
          state.data!,
          openRecipe,
          async (edited) => {
            state.data = await api.upsertRecipe(edited);
            flashSaved();
            showToast('✓ Receta actualizada');
            await refreshAndRender();
          },
          showSheet
        );
      },
      onDuplicate: async () => {
        state.data = await api.duplicateRecipe(openRecipe.id);
        const copy = state.data.recipes[0];
        if (copy) state.openRecipeId = copy.id;
        showToast('✓ Copia creada');
        await refreshAndRender();
      },
      onDelete: async () => {
        askConfirm({
          title: 'Borrar receta',
          message: `¿Querés borrar "${openRecipe.name}"? Esta acción no se puede deshacer.`,
          confirmLabel: 'Sí, borrar',
          onConfirm: async () => {
            state.data = await api.deleteRecipe(openRecipe.id);
            state.openRecipeId = null;
            showToast('Receta borrada');
            render();
          }
        });
      },
      onShowSheet: showSheet
    };

    root.innerHTML = `
      <div class="app-shell">
        <header class="app-header">
          <div class="brand-row" style="flex:1;">
            <button type="button" class="btn btn-soft btn-icon" id="rd-back" aria-label="Volver">←</button>
            <div style="min-width:0;flex:1;">
              <div class="brand-title" style="font-size:21px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${escapeHtml(openRecipe.name)}
              </div>
              <div class="brand-sub">${formatQuantity(openRecipe.yield_amount)} ${escapeHtml(openRecipe.yield_label)}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="save-pill" id="save-indicator" style="opacity:${state.justSaved ? '1' : '0'};transition:opacity 200ms ease;">✓ Guardado</span>
            <button type="button" class="btn btn-soft btn-icon" id="rd-more" aria-label="Opciones">⋯</button>
          </div>
        </header>
        <div id="rd-container">${renderRecipeDetailView(detailCtx)}</div>
      </div>
    `;

    root.querySelector('#rd-back')?.addEventListener('click', () => {
      hapticTap();
      detailCtx.onBack();
    });
    root.querySelector('#rd-more')?.addEventListener('click', () => {
      showSheet(
        `
          <div class="sheet-header">
            <h3>Opciones</h3>
            <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="btn btn-soft" id="dm-edit">✎ Editar nombre, foto y pasos</button>
            <button type="button" class="btn btn-soft" id="dm-dup">⧉ Duplicar receta</button>
            <button type="button" class="btn btn-danger" id="dm-del">🗑 Borrar receta</button>
          </div>
        `,
        (sheetRoot, close) => {
          sheetRoot.querySelector('#dm-edit')?.addEventListener('click', () => { close(); detailCtx.onEditDetails(); });
          sheetRoot.querySelector('#dm-dup')?.addEventListener('click', () => { close(); void detailCtx.onDuplicate(); });
          sheetRoot.querySelector('#dm-del')?.addEventListener('click', () => { close(); void detailCtx.onDelete(); });
        }
      );
    });

    bindRecipeDetailEvents(root.querySelector<HTMLElement>('#rd-container')!, detailCtx);
    return;
  }

  // Vistas Principales (3 pestañas abajo)
  let mainHtml = '';
  if (state.tab === 'recipes') {
    mainHtml = renderRecipesView({
      data: state.data,
      search: state.recipeSearch,
      filter: state.recipeFilter,
      onSearch: () => {},
      onFilter: () => {},
      onNewRecipe: () => {},
      onImportRecipe: () => {},
      onQuickCalc: () => {},
      onGoToOrders: () => {},
      onOpenRecipe: () => {},
      onOpenCooking: () => {},
      onEditRecipe: () => {},
      onDuplicateRecipe: () => {},
      onDeleteRecipe: () => {},
      onToggleFavorite: () => {},
      onShowSheet: showSheet
    });
  } else if (state.tab === 'pantry') {
    mainHtml = renderPantryView({
      data: state.data,
      search: state.pantrySearch,
      category: state.pantryCategory,
      quickEditMode: state.pantryQuickEdit,
      onSearch: () => {},
      onCategory: () => {},
      onToggleQuickEdit: () => {},
      onSaveItem: () => {},
      onSaveBatchPrices: async () => {},
      onDeleteItem: () => {},
      onShowSheet: showSheet
    });
  } else if (state.tab === 'orders') {
    mainHtml = renderOrdersView({
      data: state.data,
      subTab: state.ordersSubTab,
      monthKey: state.ordersMonthKey,
      filter: state.ordersFilter,
      shoppingScope: state.shoppingScope,
      selectedOrderIds: state.selectedOrderIds,
      onChangeSubTab: () => {},
      onChangeMonth: () => {},
      onChangeFilter: () => {},
      onChangeShoppingScope: () => {},
      onToggleSelectedOrder: () => {},
      onSaveOrder: async () => {},
      onDeleteOrder: async () => {},
      onChangeStatus: async () => {},
      onToggleShoppingItem: async () => {},
      onClearShoppingChecks: async () => {},
      onAddManualShoppingItem: async () => {},
      onToggleManualShoppingItem: async () => {},
      onDeleteManualShoppingItem: async () => {},
      onCookOrderRecipe: () => {},
      onCopyShoppingList: () => {},
      onShowSheet: showSheet,
      onToast: showToast
    });
  } else {
    mainHtml = renderSettingsView({
      data: state.data,
      onSaveSettings: () => {},
      onSelectTheme: () => {},
      onExportBackup: () => {},
      onCopyBackup: () => {},
      onImportBackup: () => {},
      onPasteBackup: () => {},
      onResetSamples: () => {}
    });
  }

  const brandName = state.data.settings.brand_name || 'coco´s recipes';
  const brandSub = state.data.settings.brand_subtitle ?? 'tus recetas y costos ♡';
  const activeOrdersBadge = state.data.orders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled'
  ).length;

  root.innerHTML = `
    <div class="app-shell">
      <header class="app-header">
        <div class="brand-row">
          <div class="brand-avatar">
            <img src="/app-icon.png" alt="${escapeHtml(brandName)}" />
          </div>
          <div>
            <div class="brand-title">${escapeHtml(brandName)}</div>
            <div class="brand-sub">${escapeHtml(brandSub)}</div>
          </div>
        </div>
      </header>

      <main class="app-main" id="app-main">${mainHtml}</main>

      <nav class="bottom-nav" aria-label="Navegación principal">
        <button type="button" class="nav-item ${state.tab === 'recipes' ? 'active' : ''}" data-tab="recipes">
          <span class="nav-icon">📖</span><span>Recetas</span>
        </button>
        <button type="button" class="nav-item ${state.tab === 'pantry' ? 'active' : ''}" data-tab="pantry">
          <span class="nav-icon">🧺</span><span>Precios</span>
        </button>
        <button type="button" class="nav-item ${state.tab === 'orders' ? 'active' : ''}" data-tab="orders">
          <span class="nav-icon" style="position:relative;">📅${
            activeOrdersBadge > 0 ? `<span class="nav-badge">${activeOrdersBadge}</span>` : ''
          }</span><span>Pedidos</span>
        </button>
        <button type="button" class="nav-item ${state.tab === 'settings' ? 'active' : ''}" data-tab="settings">
          <span class="nav-icon">⚙️</span><span>Ajustes</span>
        </button>
      </nav>
    </div>
  `;

  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hapticTap();
      state.tab = btn.dataset.tab as MainTab;
      render();
    });
  });

  const mainEl = root.querySelector<HTMLElement>('#app-main')!;
  if (state.tab === 'recipes') {
    bindRecipesEvents(mainEl, {
      data: state.data,
      search: state.recipeSearch,
      filter: state.recipeFilter,
      onSearch: (q) => {
        state.recipeSearch = q;
        render();
        const el = document.querySelector<HTMLInputElement>('#rec-search');
        if (el) {
          el.focus();
          el.setSelectionRange(q.length, q.length);
        }
      },
      onFilter: (f) => {
        state.recipeFilter = f;
        render();
      },
      onNewRecipe: () => {
        openRecipeEditorSheet(
          state.data!,
          createEmptyRecipe(state.data!),
          async (recipe) => {
            state.data = await api.upsertRecipe(recipe);
            const created = state.data.recipes[0];
            if (created) {
              state.openRecipeId = created.id;
              state.recipeSubTab = 'ingredients';
              state.scaleFactor = 1;
            }
            showToast('🧁 Receta creada');
            await refreshAndRender();
          },
          showSheet
        );
      },
      onImportRecipe: () => {
        openImportRecipeSheet(
          state.data!,
          async (imported) => {
            state.data = await api.upsertRecipe(imported);
            const created = state.data.recipes[0];
            if (created) {
              state.openRecipeId = created.id;
              state.recipeSubTab = 'ingredients';
              state.scaleFactor = 1;
            }
            showToast('✨ Receta importada y lista para calcular');
            await refreshAndRender();
          },
          showSheet,
          showToast
        );
      },
      onQuickCalc: async () => {
        const quick = createEmptyRecipe(state.data!);
        quick.name = `Cálculo rápido ${todayIso().slice(5)}`;
        quick.steps = [];
        state.data = await api.upsertRecipe(quick);
        const created = state.data.recipes[0];
        if (created) {
          state.openRecipeId = created.id;
          state.recipeSubTab = 'ingredients';
          state.scaleFactor = 1;
        }
        await refreshAndRender();
      },
      onGoToOrders: () => {
        state.tab = 'orders';
        state.ordersSubTab = 'agenda';
        render();
      },
      onOpenRecipe: (id) => {
        state.openRecipeId = id;
        state.recipeSubTab = 'ingredients';
        state.scaleFactor = 1;
        void refreshAndRender();
      },
      onOpenCooking: (id) => {
        const r = state.data!.recipes.find((x) => x.id === id);
        if (r) openCookingMode(state.data!, r, 1, () => {}, showToast);
      },
      onEditRecipe: (recipe) => {
        openRecipeEditorSheet(
          state.data!,
          recipe,
          async (updated) => {
            state.data = await api.upsertRecipe(updated);
            showToast('✓ Receta actualizada');
            render();
          },
          showSheet
        );
      },
      onDuplicateRecipe: async (id) => {
        state.data = await api.duplicateRecipe(id);
        showToast('✓ Copia creada');
        render();
      },
      onDeleteRecipe: async (recipe, usedByCount) => {
        const extra = usedByCount > 0 ? ` Se usa como base en ${usedByCount} receta(s).` : '';
        askConfirm({
          title: 'Borrar receta',
          message: `¿Querés borrar "${recipe.name}"?${extra}`,
          confirmLabel: 'Sí, borrar',
          onConfirm: async () => {
            state.data = await api.deleteRecipe(recipe.id);
            showToast('Receta borrada');
            render();
          }
        });
      },
      onToggleFavorite: async (recipe) => {
        state.data = await api.upsertRecipe({ ...recipe, favorite: !recipe.favorite, updated_at: todayIso() });
        render();
      },
      onShowSheet: showSheet
    });
  } else if (state.tab === 'pantry') {
    bindPantryEvents(mainEl, {
      data: state.data,
      search: state.pantrySearch,
      category: state.pantryCategory,
      quickEditMode: state.pantryQuickEdit,
      onSearch: (q) => {
        state.pantrySearch = q;
        render();
        const el = document.querySelector<HTMLInputElement>('#pan-search');
        if (el) {
          el.focus();
          el.setSelectionRange(q.length, q.length);
        }
      },
      onCategory: (cat) => {
        state.pantryCategory = cat;
        render();
      },
      onToggleQuickEdit: (enabled) => {
        state.pantryQuickEdit = enabled;
        render();
      },
      onSaveItem: async (item, affected) => {
        state.data = await api.upsertPantryItem(item);
        showToast(
          affected > 0
            ? `✨ Actualizado · ${affected} receta${affected === 1 ? '' : 's'} recalculada${affected === 1 ? '' : 's'}`
            : '✓ Guardado en Mis Precios'
        );
        render();
      },
      onSaveBatchPrices: async (updatedItems) => {
        if (updatedItems.length > 0) {
          state.data = await api.upsertPantryItemsBatch(updatedItems);
          showToast(`✨ ${updatedItems.length} precio${updatedItems.length === 1 ? '' : 's'} actualizado${updatedItems.length === 1 ? '' : 's'}`);
        } else {
          showToast('Sin cambios');
        }
        state.pantryQuickEdit = false;
        render();
      },
      onDeleteItem: async (id) => {
        const found = state.data!.pantry.find((p) => p.id === id);
        askConfirm({
          title: 'Borrar ingrediente',
          message: `¿Querés borrar "${found?.name ?? 'este ingrediente'}" de Mis Precios?`,
          confirmLabel: 'Sí, borrar',
          onConfirm: async () => {
            state.data = await api.deletePantryItem(id);
            showToast('Ingrediente borrado');
            render();
          }
        });
      },
      onShowSheet: showSheet
    });
  } else if (state.tab === 'orders') {
    bindOrdersEvents(mainEl, {
      data: state.data,
      subTab: state.ordersSubTab,
      monthKey: state.ordersMonthKey,
      filter: state.ordersFilter,
      shoppingScope: state.shoppingScope,
      selectedOrderIds: state.selectedOrderIds,
      onChangeSubTab: (t) => {
        state.ordersSubTab = t;
        render();
      },
      onChangeMonth: (m) => {
        state.ordersMonthKey = m;
        render();
      },
      onChangeFilter: (f) => {
        state.ordersFilter = f;
        render();
      },
      onChangeShoppingScope: (scope) => {
        state.shoppingScope = scope;
        if (scope === 'custom' && state.selectedOrderIds.length === 0) {
          state.selectedOrderIds = state.data!.orders
            .filter((o) => o.status !== 'delivered' && o.status !== 'cancelled')
            .map((o) => o.id);
        }
        render();
      },
      onToggleSelectedOrder: (orderId) => {
        const idx = state.selectedOrderIds.indexOf(orderId);
        if (idx >= 0) state.selectedOrderIds.splice(idx, 1);
        else state.selectedOrderIds.push(orderId);
        render();
      },
      onSaveOrder: async (order: Order) => {
        state.data = await api.upsertOrder(order);
        state.ordersMonthKey = order.delivery_date.slice(0, 7) || state.ordersMonthKey;
        showToast('✓ Pedido guardado');
        render();
      },
      onDeleteOrder: async (id: string) => {
        const found = state.data!.orders.find((o) => o.id === id);
        askConfirm({
          title: 'Borrar pedido',
          message: `¿Querés borrar el pedido de ${found?.customer_name ?? 'este cliente'}?`,
          confirmLabel: 'Sí, borrar',
          onConfirm: async () => {
            state.data = await api.deleteOrder(id);
            state.selectedOrderIds = state.selectedOrderIds.filter((x) => x !== id);
            showToast('Pedido borrado');
            render();
          }
        });
      },
      onChangeStatus: async (id: string, status: OrderStatus) => {
        state.data = await api.updateOrderStatus(id, status);
        showToast('✓ Estado actualizado');
        render();
      },
      onToggleShoppingItem: async (key: string) => {
        state.data = await api.toggleShoppingItem(key);
        render();
      },
      onClearShoppingChecks: async () => {
        state.data = await api.clearShoppingChecks();
        showToast('Lista reiniciada');
        render();
      },
      onAddManualShoppingItem: async (name: string) => {
        try {
          state.data = await api.addManualShoppingItem(name);
          render();
        } catch (err) {
          showToast(String(err));
        }
      },
      onToggleManualShoppingItem: async (id: string) => {
        state.data = await api.toggleManualShoppingItem(id);
        render();
      },
      onDeleteManualShoppingItem: async (id: string) => {
        state.data = await api.deleteManualShoppingItem(id);
        render();
      },
      onCookOrderRecipe: (recipeId: string, scaleFactor: number) => {
        const r = state.data!.recipes.find((x) => x.id === recipeId);
        if (!r) {
          showToast('Esa receta ya no está en tu recetario');
          return;
        }
        openCookingMode(state.data!, r, Math.max(0.1, scaleFactor), () => {}, showToast);
      },
      onCopyShoppingList: (text: string) => {
        api.writeClipboardText(text).then(
          () => showToast('📋 Lista de compras copiada'),
          () => showToast('No se pudo copiar al portapapeles')
        );
      },
      onShowSheet: showSheet,
      onToast: showToast
    });
  } else {
    bindSettingsEvents(mainEl, {
      data: state.data,
      onSaveSettings: async (settings) => {
        state.data = await api.saveSettings(settings);
        applyTheme(state.data.settings.theme_id);
        showToast('✓ Preferencias guardadas');
        render();
      },
      onSelectTheme: async (themeId) => {
        applyTheme(themeId);
        const next = { ...state.data!.settings, theme_id: themeId };
        state.data = await api.saveSettings(next);
        render();
      },
      onExportBackup: async () => {
        const json = await api.exportBackupJson();
        const fileName = `cocos-recipes-copia-${todayIso()}.json`;
        const file = new File([json], fileName, { type: 'application/json' });
        const nav = navigator as Navigator & {
          canShare?: (d: ShareData) => boolean;
          share?: (d: ShareData) => Promise<void>;
        };
        if (nav.share) {
          try {
            if (nav.canShare?.({ files: [file] })) {
              await nav.share({ title: 'Copia coco´s recipes', files: [file] });
              showToast('📤 Copia compartida');
              return;
            }
            await nav.share({ title: 'Copia coco´s recipes', text: json });
            showToast('📤 Copia compartida');
            return;
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') return;
          }
        }
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
        showToast('📤 Archivo de copia guardado');
      },
      onCopyBackup: async () => {
        try {
          const json = await api.exportBackupJson();
          await api.writeClipboardText(json);
          showToast('📋 Copia lista — pegala en tu WhatsApp para guardarla');
        } catch {
          showToast('No se pudo copiar al portapapeles');
        }
      },
      onImportBackup: async (json) => {
        try {
          state.data = await api.importBackupJson(json);
          applyTheme(state.data.settings.theme_id);
          showToast('📥 Datos recuperados');
          render();
        } catch (err) {
          showToast(String(err));
        }
      },
      onPasteBackup: () => {
        showSheet(
          `
            <div class="sheet-header">
              <h3>📥 Recuperar copia</h3>
              <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
            </div>
            <p class="helper-text">Pegá acá el texto de la copia que guardaste en WhatsApp o Notas.</p>
            <button type="button" class="btn btn-soft btn-sm" id="pb-clip" style="align-self:flex-start;">📋 Pegar del portapapeles</button>
            <textarea class="textarea" id="pb-text" style="min-height:130px;font-size:12.5px;" placeholder='{"schema_version": 2, ...}'></textarea>
            <button type="button" class="btn btn-pink" id="pb-apply">✓ Recuperar mis datos</button>
          `,
          (sheetRoot, close) => {
            const ta = sheetRoot.querySelector<HTMLTextAreaElement>('#pb-text')!;
            sheetRoot.querySelector('#pb-clip')?.addEventListener('click', async () => {
              try {
                const clip = await api.readClipboardText();
                if (clip) ta.value = clip;
                else showToast('El portapapeles está vacío');
              } catch {
                ta.focus();
                showToast('Mantené apretado en el cuadro y tocá Pegar');
              }
            });
            sheetRoot.querySelector('#pb-apply')?.addEventListener('click', async () => {
              const raw = ta.value.trim();
              if (!raw) return;
              try {
                state.data = await api.importBackupJson(raw);
                applyTheme(state.data.settings.theme_id);
                showToast('📥 Datos recuperados');
                close();
                render();
              } catch (err) {
                showToast(String(err));
              }
            });
          }
        );
      },
      onResetSamples: () => {
        askConfirm({
          title: 'Restaurar ejemplos',
          message: 'Se reemplazarán tus recetas, precios y pedidos actuales por los de muestra.',
          confirmLabel: 'Sí, restaurar',
          onConfirm: async () => {
            state.data = await api.resetSampleData();
            applyTheme(state.data.settings.theme_id);
            showToast('Ejemplos restaurados');
            render();
          }
        });
      }
    });
  }
}

async function bootstrap(): Promise<void> {
  state.data = await api.getAppData();
  applyTheme(state.data.settings.theme_id);
  render();
}

void bootstrap();
