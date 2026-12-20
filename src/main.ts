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
import {
  type AppData,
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
import { bindPantryEvents, renderPantryView } from './views/pantryView';
import { createEmptyRecipe, openRecipeEditorSheet } from './views/recipeEditorModal';
import { bindRecipesEvents, renderRecipesView } from './views/recipesView';
import { bindSettingsEvents, renderSettingsView } from './views/settingsView';

type MainTab = 'recipes' | 'pantry' | 'settings';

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
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  bind(panel, close);
  panel.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
  document.body.appendChild(backdrop);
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
  navigator.clipboard?.writeText(lines.join('\n')).then(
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
        if (!window.confirm(`¿Borrar "${openRecipe.name}"?`)) return;
        state.data = await api.deleteRecipe(openRecipe.id);
        state.openRecipeId = null;
        showToast('Receta borrada');
        render();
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
      onSearch: () => {},
      onCategory: () => {},
      onSaveItem: () => {},
      onDeleteItem: () => {},
      onShowSheet: showSheet
    });
  } else {
    mainHtml = renderSettingsView({
      data: state.data,
      onSaveSettings: () => {},
      onExportBackup: () => {},
      onImportBackup: () => {},
      onResetSamples: () => {}
    });
  }

  root.innerHTML = `
    <div class="app-shell">
      <header class="app-header">
        <div class="brand-row">
          <div class="brand-avatar">
            <img src="/app-icon.png" alt="coco´s recipes" />
          </div>
          <div>
            <div class="brand-title">coco´s recipes</div>
            <div class="brand-sub">tus recetas y costos ♡</div>
          </div>
        </div>
      </header>

      <main class="app-main" id="app-main">${mainHtml}</main>

      <nav class="bottom-nav" aria-label="Navegación principal">
        <button type="button" class="nav-item ${state.tab === 'recipes' ? 'active' : ''}" data-tab="recipes">
          <span class="nav-icon">📖</span><span>Recetas</span>
        </button>
        <button type="button" class="nav-item ${state.tab === 'pantry' ? 'active' : ''}" data-tab="pantry">
          <span class="nav-icon">🧺</span><span>Mis Precios</span>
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
        const extra = usedByCount > 0 ? `\nSe usa como base en ${usedByCount} receta(s).` : '';
        if (!window.confirm(`¿Borrar "${recipe.name}"?${extra}`)) return;
        state.data = await api.deleteRecipe(recipe.id);
        showToast('Receta borrada');
        render();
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
      onSaveItem: async (item, affected) => {
        state.data = await api.upsertPantryItem(item);
        showToast(
          affected > 0
            ? `✨ Actualizado · ${affected} receta${affected === 1 ? '' : 's'} recalculada${affected === 1 ? '' : 's'}`
            : '✓ Guardado en Mis Precios'
        );
        render();
      },
      onDeleteItem: async (id) => {
        if (!window.confirm('¿Borrar este ingrediente de Mis Precios?')) return;
        state.data = await api.deletePantryItem(id);
        showToast('Ingrediente borrado');
        render();
      },
      onShowSheet: showSheet
    });
  } else {
    bindSettingsEvents(mainEl, {
      data: state.data,
      onSaveSettings: async (settings) => {
        state.data = await api.saveSettings(settings);
        showToast('✓ Preferencias guardadas');
        render();
      },
      onExportBackup: async () => {
        const json = await api.exportBackupJson();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `cocos-recipes-copia-${todayIso()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('📤 Copia guardada');
      },
      onImportBackup: async (json) => {
        try {
          state.data = await api.importBackupJson(json);
          showToast('📥 Recetas recuperadas');
          render();
        } catch (err) {
          showToast(String(err));
        }
      },
      onResetSamples: async () => {
        state.data = await api.resetSampleData();
        showToast('Ejemplos restaurados');
        render();
      }
    });
  }
}

async function bootstrap(): Promise<void> {
  state.data = await api.getAppData();
  render();
}

void bootstrap();
