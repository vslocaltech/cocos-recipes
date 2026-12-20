import { invoke } from '@tauri-apps/api/core';
import { readText as tauriReadClipboard, writeText as tauriWriteClipboard } from '@tauri-apps/plugin-clipboard-manager';
import {
  type AppData,
  type AppSettings,
  type ImportedIngredientHint,
  type ImportedRecipePreview,
  type IngredientCostLine,
  type MonthlyOrdersSummary,
  type Order,
  type OrderStatus,
  type PackagingCostLine,
  type PantryItem,
  type Recipe,
  type RecipeCostBreakdown,
  type ShoppingListItem,
  type ShoppingListSummary,
  type Unit,
  type UnitFamily,
  UNIT_META,
  formatQuantity,
  formatUnitPrice,
  pantryUnitCost,
  todayIso,
  uid
} from '../types';

const BROWSER_STORAGE_KEY = 'cocos_recipes_preview_v1';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function browserSeedData(): AppData {
  const today = todayIso();
  return {
    schema_version: 2,
    settings: {
      currency_symbol: '$',
      hourly_labor_rate: 6000,
      default_overhead_percent: 10,
      default_pricing_mode: 'margin_percent',
      default_pricing_value: 55,
      round_to: 100,
      theme_id: 'pastel',
      brand_name: 'coco´s recipes',
      brand_subtitle: 'tus recetas y costos ♡'
    },
    pantry: [
      { id: 'p-harina', name: 'Harina 0000', category: 'Secos', package_size: 1, package_unit: 'kilogram', package_price: 1400, notes: 'Paquete estándar', updated_at: today },
      { id: 'p-azucar', name: 'Azúcar común', category: 'Secos', package_size: 1, package_unit: 'kilogram', package_price: 1600, notes: '', updated_at: today },
      { id: 'p-azucar-imp', name: 'Azúcar impalpable', category: 'Secos', package_size: 500, package_unit: 'gram', package_price: 1900, notes: 'Para cremas y glaseados', updated_at: today },
      { id: 'p-manteca', name: 'Manteca', category: 'Lácteos', package_size: 200, package_unit: 'gram', package_price: 2800, notes: 'Pan de 200 g', updated_at: today },
      { id: 'p-huevos', name: 'Huevos', category: 'Lácteos', package_size: 1, package_unit: 'maple30', package_price: 7500, notes: 'Maple x 30 unidades', updated_at: today },
      { id: 'p-crema', name: 'Crema de leche', category: 'Lácteos', package_size: 500, package_unit: 'milliliter', package_price: 3900, notes: 'Doble crema', updated_at: today },
      { id: 'p-ddl', name: 'Dulce de leche repostero', category: 'Lácteos', package_size: 1, package_unit: 'kilogram', package_price: 5400, notes: '', updated_at: today },
      { id: 'p-choco', name: 'Chocolate cobertura semiamargo', category: 'Chocolates', package_size: 500, package_unit: 'gram', package_price: 8200, notes: '', updated_at: today },
      { id: 'p-vainilla', name: 'Esencia de vainilla', category: 'Esencias', package_size: 100, package_unit: 'milliliter', package_price: 1800, notes: '', updated_at: today },
      { id: 'p-polvo', name: 'Polvo de hornear', category: 'Secos', package_size: 100, package_unit: 'gram', package_price: 1500, notes: '', updated_at: today },
      { id: 'p-caja', name: 'Caja pastelería con visor', category: 'Packaging', package_size: 1, package_unit: 'unit', package_price: 950, notes: '', updated_at: today },
      { id: 'p-blonda', name: 'Blonda dorada', category: 'Packaging', package_size: 1, package_unit: 'unit', package_price: 280, notes: '', updated_at: today }
    ],
    recipes: [
      {
        id: 'r-galletitas',
        name: 'Galletitas Corazón de Vainilla',
        category: 'Galletitas',
        is_sub_recipe: false,
        favorite: true,
        photo_data_url: null,
        yield_amount: 12,
        yield_unit: 'unit',
        yield_label: 'galletitas',
        ingredients: [
          { id: 'gi-1', source: { kind: 'pantry', item_id: 'p-harina' }, quantity: 300, unit: 'gram', note: 'Tamizada' },
          { id: 'gi-2', source: { kind: 'pantry', item_id: 'p-manteca' }, quantity: 150, unit: 'gram', note: 'Fría en cubos' },
          { id: 'gi-3', source: { kind: 'pantry', item_id: 'p-azucar-imp' }, quantity: 120, unit: 'gram', note: '' },
          { id: 'gi-4', source: { kind: 'pantry', item_id: 'p-huevos' }, quantity: 1, unit: 'unit', note: '' },
          { id: 'gi-5', source: { kind: 'pantry', item_id: 'p-vainilla' }, quantity: 1, unit: 'teaspoon', note: '' },
          { id: 'gi-6', source: { kind: 'sub_recipe', recipe_id: 'r-buttercream' }, quantity: 150, unit: 'gram', note: 'Para relleno o decoración' }
        ],
        packaging: [
          { id: 'gp-1', name: 'Caja pastelería con visor', pantry_item_id: 'p-caja', unit_cost: 950, quantity_per_batch: 1 },
          { id: 'gp-2', name: 'Blonda dorada', pantry_item_id: 'p-blonda', unit_cost: 280, quantity_per_batch: 1 }
        ],
        steps: [
          { id: 'gs-1', text: 'Arenar la manteca fría con la harina y el azúcar impalpable hasta integrar sin amasar de más.', minutes: 5, temperature_c: null },
          { id: 'gs-2', text: 'Unir con el huevo y la vainilla. Envolver y enfriar la masa en heladera.', minutes: 30, temperature_c: null },
          { id: 'gs-3', text: 'Estirar a 5 mm, cortar corazones y llevar a horno precalentado hasta bordes apenas dorados.', minutes: 12, temperature_c: 180 },
          { id: 'gs-4', text: 'Dejar enfriar por completo sobre rejilla y decorar con el Buttercream de Vainilla.', minutes: 15, temperature_c: null }
        ],
        overhead_percent: 10,
        labor_minutes: 45,
        use_labor: true,
        pricing_mode: 'margin_percent',
        pricing_value: 55,
        notes: 'Ideal para probar el cálculo en cascada: si cambiás el precio de la manteca, se recalculan la buttercream y las galletitas.',
        created_at: today,
        updated_at: today
      },
      {
        id: 'r-buttercream',
        name: 'Buttercream de Vainilla',
        category: 'Bases',
        is_sub_recipe: true,
        favorite: true,
        photo_data_url: null,
        yield_amount: 500,
        yield_unit: 'gram',
        yield_label: 'g',
        ingredients: [
          { id: 'bi-1', source: { kind: 'pantry', item_id: 'p-manteca' }, quantity: 200, unit: 'gram', note: 'A temperatura ambiente' },
          { id: 'bi-2', source: { kind: 'pantry', item_id: 'p-azucar-imp' }, quantity: 300, unit: 'gram', note: 'Tamizada' },
          { id: 'bi-3', source: { kind: 'pantry', item_id: 'p-vainilla' }, quantity: 1, unit: 'teaspoon', note: '' },
          { id: 'bi-4', source: { kind: 'pantry', item_id: 'p-crema' }, quantity: 2, unit: 'tablespoon', note: 'Para aligerar' }
        ],
        packaging: [],
        steps: [
          { id: 'bs-1', text: 'Batir la manteca pomada hasta que quede bien pálida y aireada.', minutes: 4, temperature_c: null },
          { id: 'bs-2', text: 'Agregar el azúcar impalpable tamizada de a poco, batiendo a velocidad baja.', minutes: 3, temperature_c: null },
          { id: 'bs-3', text: 'Sumar la vainilla y la crema de leche; batir hasta textura sedosa.', minutes: 2, temperature_c: null }
        ],
        overhead_percent: 5,
        labor_minutes: 15,
        use_labor: false,
        pricing_mode: 'multiplier',
        pricing_value: 2.2,
        notes: 'Sub-receta base para rellenar galletitas, cupcakes y tortas vintage.',
        created_at: today,
        updated_at: today
      }
    ],
    orders: [],
    shopping_checked: [],
    manual_shopping: []
  };
}

function hydrateAppData(raw: Partial<AppData>): AppData {
  const seed = browserSeedData();
  return {
    schema_version: raw.schema_version ?? 2,
    settings: {
      ...seed.settings,
      ...(raw.settings ?? {}),
      theme_id: raw.settings?.theme_id || 'pastel',
      brand_name: raw.settings?.brand_name || 'coco´s recipes',
      brand_subtitle: raw.settings?.brand_subtitle ?? 'tus recetas y costos ♡'
    },
    pantry: Array.isArray(raw.pantry) ? raw.pantry : seed.pantry,
    recipes: Array.isArray(raw.recipes) ? raw.recipes : seed.recipes,
    orders: Array.isArray(raw.orders)
      ? raw.orders.map((o) => ({
          ...o,
          packaging: Array.isArray(o.packaging) ? o.packaging : [],
          items: Array.isArray(o.items) ? o.items : []
        }))
      : [],
    shopping_checked: Array.isArray(raw.shopping_checked) ? raw.shopping_checked : [],
    manual_shopping: Array.isArray(raw.manual_shopping) ? raw.manual_shopping : []
  };
}

function loadBrowserData(): AppData {
  try {
    const raw = localStorage.getItem(BROWSER_STORAGE_KEY);
    if (raw) return hydrateAppData(JSON.parse(raw) as Partial<AppData>);
  } catch {
    // ignore corrupted local preview data
  }
  const seed = browserSeedData();
  saveBrowserData(seed);
  return seed;
}

function saveBrowserData(data: AppData): void {
  try {
    localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors in preview
  }
}

function convertQty(qty: number, from: Unit, to: Unit): number | null {
  if (from === to) return qty;
  const f = UNIT_META[from];
  const t = UNIT_META[to];
  if (f.family !== t.family) return null;
  return (qty * f.factor) / t.factor;
}

// Mirror of Rust cost_engine solely for browser dev preview (Tauri/Android runs Rust directly)
export function calculateClientMirror(
  recipe: Recipe,
  scaleFactor: number,
  data: AppData,
  visiting: Set<string> = new Set([recipe.id])
): RecipeCostBreakdown {
  const scale = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  const sym = data.settings.currency_symbol || '$';
  const warnings: string[] = [];
  const ingredient_lines: IngredientCostLine[] = [];
  let ingredients_cost = 0;

  for (const ing of recipe.ingredients) {
    const scaled = Math.max(0, ing.quantity) * scale;
    if (ing.source.kind === 'pantry') {
      const itemId = ing.source.item_id;
      const item = data.pantry.find((p) => p.id === itemId);
      if (!item) {
        const w = 'Un ingrediente vinculado ya no existe en la despensa.';
        warnings.push(w);
        ingredient_lines.push({ id: ing.id, name: 'Insumo eliminado', source_kind: 'pantry', scaled_quantity: scaled, unit: ing.unit, cost: 0, unit_price_display: `${sym}0`, warning: w });
        continue;
      }
      const uCost = pantryUnitCost(item);
      let cost = 0;
      let warning: string | null = null;
      if (item.package_price <= 0) {
        warning = `"${item.name}" tiene precio $0 en la despensa.`;
        warnings.push(warning);
      } else {
        const converted = convertQty(scaled, ing.unit, item.package_unit);
        if (converted === null || item.package_size <= 0) {
          warning = `${item.name}: unidades incompatibles.`;
          warnings.push(warning);
        } else {
          cost = (converted / item.package_size) * item.package_price;
        }
      }
      ingredients_cost += cost;
      ingredient_lines.push({
        id: ing.id,
        name: item.name,
        source_kind: 'pantry',
        scaled_quantity: scaled,
        unit: ing.unit,
        cost,
        unit_price_display: formatUnitPrice(uCost, item.package_unit, sym),
        warning
      });
    } else if (ing.source.kind === 'custom') {
      const meta = UNIT_META[ing.source.package_unit];
      const baseSize = Math.max(0, ing.source.package_size) * meta.factor;
      const uCost = baseSize > 0 && ing.source.package_price > 0 ? ing.source.package_price / baseSize : 0;
      let cost = 0;
      let warning: string | null = null;
      if (ing.source.package_price <= 0) {
        warning = `"${ing.source.name}" tiene precio $0.`;
        warnings.push(warning);
      } else {
        const converted = convertQty(scaled, ing.unit, ing.source.package_unit);
        if (converted === null || ing.source.package_size <= 0) {
          warning = `${ing.source.name}: unidades incompatibles.`;
          warnings.push(warning);
        } else {
          cost = (converted / ing.source.package_size) * ing.source.package_price;
        }
      }
      ingredients_cost += cost;
      ingredient_lines.push({
        id: ing.id,
        name: ing.source.name,
        source_kind: 'custom',
        scaled_quantity: scaled,
        unit: ing.unit,
        cost,
        unit_price_display: formatUnitPrice(uCost, ing.source.package_unit, sym),
        warning
      });
    } else {
      const subId = ing.source.recipe_id;
      const sub = data.recipes.find((r) => r.id === subId);
      if (!sub) {
        const w = 'Una sub-receta vinculada ya no existe.';
        warnings.push(w);
        ingredient_lines.push({ id: ing.id, name: 'Sub-receta eliminada', source_kind: 'sub_recipe', scaled_quantity: scaled, unit: ing.unit, cost: 0, unit_price_display: `${sym}0`, warning: w });
        continue;
      }
      if (visiting.has(sub.id)) {
        const w = `Ciclo detectado en sub-receta "${sub.name}".`;
        warnings.push(w);
        ingredient_lines.push({ id: ing.id, name: sub.name, source_kind: 'sub_recipe', scaled_quantity: scaled, unit: ing.unit, cost: 0, unit_price_display: 'ciclo', warning: w });
        continue;
      }
      visiting.add(sub.id);
      const subB = calculateClientMirror(sub, 1, data, visiting);
      visiting.delete(sub.id);
      subB.warnings.forEach((w) => warnings.push(`[${sub.name}] ${w}`));

      const subYield = Math.max(0.0001, sub.yield_amount);
      let cost = 0;
      let warning: string | null = null;
      let disp = `${sym}0`;
      if (UNIT_META[ing.unit].family === UNIT_META[sub.yield_unit].family) {
        const conv = convertQty(scaled, ing.unit, sub.yield_unit);
        if (conv !== null) {
          cost = subB.total_batch_cost * (conv / subYield);
          const perBase = subB.total_batch_cost / (subYield * UNIT_META[sub.yield_unit].factor);
          disp = formatUnitPrice(perBase, sub.yield_unit, sym);
        }
      } else if (ing.unit === 'unit') {
        cost = subB.total_batch_cost * scaled;
        disp = `${sym}${Math.round(subB.total_batch_cost)}/tanda`;
      } else {
        warning = `Sub-receta "${sub.name}" rinde en otra unidad.`;
        warnings.push(warning);
      }
      ingredients_cost += cost;
      ingredient_lines.push({
        id: ing.id,
        name: sub.name,
        source_kind: 'sub_recipe',
        scaled_quantity: scaled,
        unit: ing.unit,
        cost,
        unit_price_display: disp,
        warning
      });
    }
  }

  const packaging_lines: PackagingCostLine[] = [];
  let packaging_cost = 0;
  for (const pack of recipe.packaging) {
    const scaled = Math.max(0, pack.quantity_per_batch) * scale;
    let uCost = Math.max(0, pack.unit_cost);
    if (pack.pantry_item_id) {
      const p = data.pantry.find((x) => x.id === pack.pantry_item_id);
      if (p) uCost = pantryUnitCost(p);
    }
    const cost = uCost * scaled;
    packaging_cost += cost;
    packaging_lines.push({ id: pack.id, name: pack.name, scaled_quantity: scaled, unit_cost: uCost, cost });
  }

  const materials = ingredients_cost + packaging_cost;
  const overhead_cost = materials * (Math.max(0, recipe.overhead_percent) / 100);
  const labor_cost = recipe.use_labor ? (Math.max(0, recipe.labor_minutes) / 60) * Math.max(0, data.settings.hourly_labor_rate) : 0;
  const total_batch_cost = materials + overhead_cost + labor_cost;
  const effective_yield = Math.max(0.0001, recipe.yield_amount) * scale;
  const cost_per_unit = total_batch_cost / effective_yield;

  const raw_suggested_batch_price =
    recipe.pricing_mode === 'multiplier'
      ? total_batch_cost * Math.max(1, recipe.pricing_value)
      : total_batch_cost / (1 - Math.min(90, Math.max(0, recipe.pricing_value)) / 100);

  const roundTo = Math.max(0, data.settings.round_to);
  let suggested_unit_price = raw_suggested_batch_price / effective_yield;
  let suggested_batch_price = raw_suggested_batch_price;
  if (roundTo > 0 && raw_suggested_batch_price > 0) {
    if (effective_yield >= 1) {
      suggested_unit_price = Math.ceil(suggested_unit_price / roundTo) * roundTo;
      suggested_batch_price = suggested_unit_price * effective_yield;
    } else {
      suggested_batch_price = Math.ceil(raw_suggested_batch_price / roundTo) * roundTo;
      suggested_unit_price = suggested_batch_price / effective_yield;
    }
  }

  const net_profit_batch = suggested_batch_price - total_batch_cost;
  const net_profit_unit = net_profit_batch / effective_yield;
  const profit_margin_percent = suggested_batch_price > 0 ? (net_profit_batch / suggested_batch_price) * 100 : 0;
  const profit_per_hour = recipe.labor_minutes > 0 ? net_profit_batch / (recipe.labor_minutes / 60) : null;

  return {
    recipe_id: recipe.id,
    scale_factor: scale,
    effective_yield,
    yield_label: recipe.yield_label,
    ingredient_lines,
    packaging_lines,
    ingredients_cost,
    packaging_cost,
    overhead_cost,
    labor_cost,
    total_batch_cost,
    cost_per_unit,
    raw_suggested_batch_price,
    suggested_batch_price,
    suggested_unit_price,
    net_profit_batch,
    net_profit_unit,
    profit_margin_percent,
    profit_per_hour,
    warnings
  };
}

export const api = {
  async getAppData(): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('get_app_data');
    return loadBrowserData();
  },

  async saveSettings(settings: AppSettings): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('save_settings', { settings });
    const data = loadBrowserData();
    data.settings = settings;
    saveBrowserData(data);
    return data;
  },

  async upsertPantryItem(item: PantryItem): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('upsert_pantry_item', { item });
    const data = loadBrowserData();
    const copy = { ...item, id: item.id || uid('p') };
    const idx = data.pantry.findIndex((p) => p.id === copy.id);
    if (idx >= 0) data.pantry[idx] = copy;
    else data.pantry.push(copy);
    saveBrowserData(data);
    return data;
  },

  async deletePantryItem(id: string): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('delete_pantry_item', { id });
    const data = loadBrowserData();
    data.pantry = data.pantry.filter((p) => p.id !== id);
    saveBrowserData(data);
    return data;
  },

  async upsertRecipe(recipe: Recipe): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('upsert_recipe', { recipe });
    const data = loadBrowserData();
    const copy = { ...recipe, id: recipe.id || uid('r') };
    const idx = data.recipes.findIndex((r) => r.id === copy.id);
    if (idx >= 0) data.recipes[idx] = copy;
    else data.recipes.unshift(copy);
    saveBrowserData(data);
    return data;
  },

  async deleteRecipe(id: string): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('delete_recipe', { id });
    const data = loadBrowserData();
    data.recipes = data.recipes.filter((r) => r.id !== id);
    saveBrowserData(data);
    return data;
  },

  async duplicateRecipe(id: string): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('duplicate_recipe', { id });
    const data = loadBrowserData();
    const orig = data.recipes.find((r) => r.id === id);
    if (!orig) throw new Error('Receta no encontrada');
    const copy: Recipe = { ...JSON.parse(JSON.stringify(orig)), id: uid('r'), name: `${orig.name} (copia)`, favorite: false };
    data.recipes.unshift(copy);
    saveBrowserData(data);
    return data;
  },

  async calculateRecipe(recipeId: string, scaleFactor: number, fallbackData?: AppData): Promise<RecipeCostBreakdown> {
    if (isTauriRuntime()) return invoke<RecipeCostBreakdown>('calculate_recipe', { recipeId, scaleFactor });
    const data = fallbackData ?? loadBrowserData();
    const recipe = data.recipes.find((r) => r.id === recipeId);
    if (!recipe) throw new Error('Receta no encontrada');
    return calculateClientMirror(recipe, scaleFactor, data);
  },

  async calculateDraftRecipe(recipe: Recipe, scaleFactor: number, fallbackData?: AppData): Promise<RecipeCostBreakdown> {
    if (isTauriRuntime()) return invoke<RecipeCostBreakdown>('calculate_draft_recipe', { recipe, scaleFactor });
    const data = fallbackData ?? loadBrowserData();
    return calculateClientMirror(recipe, scaleFactor, data);
  },

  async exportBackupJson(): Promise<string> {
    if (isTauriRuntime()) return invoke<string>('export_backup_json');
    return JSON.stringify(loadBrowserData(), null, 2);
  },

  async importBackupJson(json: string): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('import_backup_json', { json });
    const parsed = JSON.parse(json) as AppData;
    if (!Array.isArray(parsed.pantry) || !Array.isArray(parsed.recipes)) {
      throw new Error('Formato de backup inválido.');
    }
    saveBrowserData(parsed);
    return parsed;
  },

  async resetSampleData(): Promise<AppData> {
    if (isTauriRuntime()) return invoke<AppData>('reset_sample_data');
    const fresh = browserSeedData();
    saveBrowserData(fresh);
    return fresh;
  },

  async importRecipeText(rawText: string, fallbackData?: AppData): Promise<ImportedRecipePreview> {
    if (isTauriRuntime()) return invoke<ImportedRecipePreview>('import_recipe_text', { rawText });
    return browserParseRecipeText(rawText, fallbackData ?? loadBrowserData());
  },

  async importRecipeUrl(url: string): Promise<ImportedRecipePreview> {
    if (isTauriRuntime()) return invoke<ImportedRecipePreview>('import_recipe_url', { url });
    throw new Error('La descarga automática de enlaces funciona en la app de Android/escritorio. En vista previa podés usar "Pegar texto".');
  },

  async readClipboardText(): Promise<string> {
    if (isTauriRuntime()) {
      try {
        const text = await tauriReadClipboard();
        if (typeof text === 'string' && text.length > 0) return text;
      } catch {
        // Fallback to browser clipboard API if plugin fails
      }
    }
    if (navigator.clipboard?.readText) {
      return await navigator.clipboard.readText();
    }
    throw new Error('CLIPBOARD_UNAVAILABLE');
  },

  async writeClipboardText(text: string): Promise<void> {
    if (isTauriRuntime()) {
      try {
        await tauriWriteClipboard(text);
        return;
      } catch {
        // Fallback to browser clipboard API
      }
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    throw new Error('CLIPBOARD_UNAVAILABLE');
  },

  async upsertOrder(order: Order): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('upsert_order', { order }));
    const data = loadBrowserData();
    const copy: Order = { ...order, id: order.id || uid('ord') };
    const idx = data.orders.findIndex((o) => o.id === copy.id);
    if (idx >= 0) data.orders[idx] = copy;
    else data.orders.push(copy);
    data.orders.sort((a, b) =>
      a.delivery_date.localeCompare(b.delivery_date) || a.delivery_time.localeCompare(b.delivery_time)
    );
    saveBrowserData(data);
    return data;
  },

  async deleteOrder(id: string): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('delete_order', { id }));
    const data = loadBrowserData();
    data.orders = data.orders.filter((o) => o.id !== id);
    saveBrowserData(data);
    return data;
  },

  async updateOrderStatus(id: string, status: OrderStatus): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('update_order_status', { id, status }));
    const data = loadBrowserData();
    const found = data.orders.find((o) => o.id === id);
    if (!found) throw new Error('Pedido no encontrado');
    found.status = status;
    found.updated_at = todayIso();
    saveBrowserData(data);
    return data;
  },

  async generateShoppingList(orderIds: string[], fallbackData?: AppData): Promise<ShoppingListSummary> {
    if (isTauriRuntime()) return invoke<ShoppingListSummary>('generate_shopping_list', { orderIds });
    return buildShoppingListClient(orderIds, fallbackData ?? loadBrowserData());
  },

  async getMonthlyOrdersSummary(monthKey: string, fallbackData?: AppData): Promise<MonthlyOrdersSummary> {
    if (isTauriRuntime()) return invoke<MonthlyOrdersSummary>('get_monthly_orders_summary', { monthKey });
    return summarizeOrdersForMonthClient(monthKey, fallbackData ?? loadBrowserData());
  },

  async toggleShoppingItem(key: string): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('toggle_shopping_item', { key }));
    const data = loadBrowserData();
    const idx = data.shopping_checked.indexOf(key);
    if (idx >= 0) data.shopping_checked.splice(idx, 1);
    else data.shopping_checked.push(key);
    saveBrowserData(data);
    return data;
  },

  async clearShoppingChecks(): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('clear_shopping_checks'));
    const data = loadBrowserData();
    data.shopping_checked = [];
    data.manual_shopping = data.manual_shopping.map((x) => ({ ...x, checked: false }));
    saveBrowserData(data);
    return data;
  },

  async upsertPantryItemsBatch(items: PantryItem[]): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('upsert_pantry_items_batch', { items }));
    const data = loadBrowserData();
    for (const item of items) {
      if (!item.name.trim()) continue;
      const copy = { ...item, id: item.id || uid('p') };
      const idx = data.pantry.findIndex((p) => p.id === copy.id);
      if (idx >= 0) data.pantry[idx] = copy;
      else data.pantry.push(copy);
    }
    saveBrowserData(data);
    return data;
  },

  async addManualShoppingItem(name: string, note = ''): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('add_manual_shopping_item', { name, note }));
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Escribí qué querés agregar.');
    const data = loadBrowserData();
    data.manual_shopping.push({ id: uid('ms'), name: trimmed, note: note.trim(), checked: false });
    saveBrowserData(data);
    return data;
  },

  async toggleManualShoppingItem(id: string): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('toggle_manual_shopping_item', { id }));
    const data = loadBrowserData();
    const item = data.manual_shopping.find((x) => x.id === id);
    if (item) item.checked = !item.checked;
    saveBrowserData(data);
    return data;
  },

  async deleteManualShoppingItem(id: string): Promise<AppData> {
    if (isTauriRuntime()) return hydrateAppData(await invoke<AppData>('delete_manual_shopping_item', { id }));
    const data = loadBrowserData();
    data.manual_shopping = data.manual_shopping.filter((x) => x.id !== id);
    saveBrowserData(data);
    return data;
  }
};

export function calculateOrderCostClient(order: Order, data: AppData): number {
  const recipesCost = order.items.reduce((sum, item) => {
    const recipe = data.recipes.find((r) => r.id === item.recipe_id);
    if (!recipe) return sum + Math.max(0, item.estimated_cost);
    return sum + calculateClientMirror(recipe, Math.max(0, item.scale_factor), data).total_batch_cost;
  }, 0);

  const orderPackCost = (order.packaging ?? []).reduce((sum, pack) => {
    let uCost = Math.max(0, pack.unit_cost);
    if (pack.pantry_item_id) {
      const p = data.pantry.find((x) => x.id === pack.pantry_item_id);
      if (p) uCost = pantryUnitCost(p);
    }
    return sum + uCost * Math.max(0, pack.quantity);
  }, 0);

  return recipesCost + orderPackCost;
}

export function summarizeOrdersForMonthClient(monthKey: string, data: AppData): MonthlyOrdersSummary {
  let total_orders = 0;
  let delivered_count = 0;
  let active_count = 0;
  let total_agreed = 0;
  let total_collected = 0;
  let total_pending_balance = 0;
  let total_estimated_cost = 0;

  for (const order of data.orders) {
    if (!order.delivery_date.startsWith(monthKey) || order.status === 'cancelled') continue;
    total_orders += 1;
    const agreed = Math.max(0, order.agreed_price);
    const deposit = Math.min(agreed, Math.max(0, order.deposit_amount));
    const cost = calculateOrderCostClient(order, data);
    total_agreed += agreed;
    total_estimated_cost += cost;
    if (order.status === 'delivered') {
      delivered_count += 1;
      total_collected += agreed;
    } else {
      active_count += 1;
      total_collected += deposit;
      total_pending_balance += Math.max(0, agreed - deposit);
    }
  }

  return {
    month_key: monthKey,
    total_orders,
    delivered_count,
    active_count,
    total_agreed,
    total_collected,
    total_pending_balance,
    total_estimated_cost,
    estimated_net_profit: total_agreed - total_estimated_cost
  };
}

const SHOPPING_CAT_RANK: Record<string, number> = {
  Lácteos: 0,
  Secos: 1,
  Chocolates: 2,
  Frutas: 3,
  Esencias: 4,
  Packaging: 5
};

export function buildShoppingListClient(orderIds: string[], data: AppData): ShoppingListSummary {
  const idSet = new Set(orderIds);
  const checkedSet = new Set(data.shopping_checked ?? []);

  type Acc = {
    key: string;
    name: string;
    category: string;
    family: UnitFamily;
    totalBaseQty: number;
    pantryItem?: PantryItem;
    fallbackUnitCost: number;
    sources: Set<string>;
  };

  const map = new Map<string, Acc>();
  const addAcc = (
    key: string,
    name: string,
    category: string,
    family: UnitFamily,
    baseQty: number,
    pantryItem: PantryItem | undefined,
    fallbackUnitCost: number,
    sourceLabel: string
  ) => {
    if (baseQty <= 0) return;
    let entry = map.get(key);
    if (!entry) {
      entry = { key, name, category, family, totalBaseQty: 0, pantryItem, fallbackUnitCost, sources: new Set() };
      map.set(key, entry);
    }
    entry.totalBaseQty += baseQty;
    entry.sources.add(sourceLabel);
  };

  const walkRecipe = (recipe: Recipe, scale: number, sourceLabel: string, visiting: Set<string>) => {
    if (scale <= 0) return;
    for (const ing of recipe.ingredients) {
      const scaled = Math.max(0, ing.quantity) * scale;
      if (scaled <= 0) continue;
      if (ing.source.kind === 'pantry') {
        const pid = ing.source.item_id;
        const p = data.pantry.find((x) => x.id === pid);
        if (!p) continue;
        addAcc(
          `pantry:${p.id}`,
          p.name,
          p.category,
          UNIT_META[p.package_unit].family,
          scaled * UNIT_META[ing.unit].factor,
          p,
          pantryUnitCost(p),
          sourceLabel
        );
      } else if (ing.source.kind === 'custom') {
        const norm = ing.source.name.trim().toLowerCase();
        const fam = UNIT_META[ing.unit].family;
        const pkgBase = Math.max(0, ing.source.package_size) * UNIT_META[ing.source.package_unit].factor;
        const uCost = pkgBase > 0 && ing.source.package_price > 0 ? ing.source.package_price / pkgBase : 0;
        addAcc(
          `custom:${norm}:${fam}`,
          ing.source.name.trim(),
          'Otros',
          fam,
          scaled * UNIT_META[ing.unit].factor,
          undefined,
          uCost,
          sourceLabel
        );
      } else {
        const rid = ing.source.recipe_id;
        if (visiting.has(rid)) continue;
        const sub = data.recipes.find((r) => r.id === rid);
        if (!sub) continue;
        const subYield = Math.max(0.0001, sub.yield_amount);
        let subScale = 0;
        if (UNIT_META[ing.unit].family === UNIT_META[sub.yield_unit].family) {
          const conv = convertQty(scaled, ing.unit, sub.yield_unit);
          if (conv !== null) subScale = conv / subYield;
        } else if (ing.unit === 'unit') {
          subScale = scaled;
        }
        if (subScale > 0) {
          visiting.add(sub.id);
          walkRecipe(sub, subScale, sourceLabel, visiting);
          visiting.delete(sub.id);
        }
      }
    }

    for (const pack of recipe.packaging) {
      const qty = Math.max(0, pack.quantity_per_batch) * scale;
      if (qty <= 0) continue;
      if (pack.pantry_item_id) {
        const p = data.pantry.find((x) => x.id === pack.pantry_item_id);
        if (p) {
          addAcc(`pantry:${p.id}`, p.name, 'Packaging', 'count', qty, p, pantryUnitCost(p), sourceLabel);
          continue;
        }
      }
      addAcc(`pack:${pack.name.trim().toLowerCase()}`, pack.name.trim(), 'Packaging', 'count', qty, undefined, Math.max(0, pack.unit_cost), sourceLabel);
    }
  };

  let orders_count = 0;
  for (const order of data.orders) {
    if (!idSet.has(order.id)) continue;
    orders_count += 1;
    const label = order.customer_name.trim() || `Pedido ${order.delivery_date}`;
    for (const item of order.items) {
      const r = data.recipes.find((x) => x.id === item.recipe_id);
      if (r) walkRecipe(r, Math.max(0, item.scale_factor), label, new Set([r.id]));
    }
    for (const pack of order.packaging ?? []) {
      const qty = Math.max(0, pack.quantity);
      if (qty <= 0) continue;
      if (pack.pantry_item_id) {
        const p = data.pantry.find((x) => x.id === pack.pantry_item_id);
        if (p) {
          addAcc(`pantry:${p.id}`, p.name, 'Packaging', 'count', qty, p, pantryUnitCost(p), label);
          continue;
        }
      }
      addAcc(`pack:${pack.name.trim().toLowerCase()}`, pack.name.trim(), 'Packaging', 'count', qty, undefined, Math.max(0, pack.unit_cost), label);
    }
  }

  const items: ShoppingListItem[] = Array.from(map.values()).map((a) => {
    let total_quantity = a.totalBaseQty;
    let unit: Unit = a.family === 'mass' ? 'gram' : a.family === 'volume' ? 'milliliter' : 'unit';
    if (a.family === 'mass' && a.totalBaseQty >= 1000) {
      total_quantity = a.totalBaseQty / 1000;
      unit = 'kilogram';
    } else if (a.family === 'volume' && a.totalBaseQty >= 1000) {
      total_quantity = a.totalBaseQty / 1000;
      unit = 'liter';
    }
    const display_quantity = `${formatQuantity(total_quantity)} ${UNIT_META[unit].label}`;

    let estimated_cost = a.totalBaseQty * a.fallbackUnitCost;
    let estimated_purchase_cost = estimated_cost;
    let package_hint: string | null = null;

    if (a.pantryItem) {
      const p = a.pantryItem;
      const pkgBase = Math.max(0, p.package_size) * UNIT_META[p.package_unit].factor;
      estimated_cost = a.totalBaseQty * pantryUnitCost(p);
      if (pkgBase > 0) {
        const packs = Math.max(1, Math.ceil(a.totalBaseQty / pkgBase));
        estimated_purchase_cost = packs * Math.max(0, p.package_price);
        package_hint =
          p.package_unit === 'unit' && Math.abs(p.package_size - 1) < 0.01
            ? `${packs} u`
            : `≈ ${packs} ${packs === 1 ? 'paquete' : 'paquetes'} de ${formatQuantity(p.package_size)} ${UNIT_META[p.package_unit].label}`;
      }
    }

    return {
      key: a.key,
      name: a.name,
      category: a.category,
      total_quantity,
      unit,
      display_quantity,
      package_hint,
      estimated_cost,
      estimated_purchase_cost,
      checked: checkedSet.has(a.key),
      sources: Array.from(a.sources).sort()
    };
  });

  items.sort((a, b) => {
    const ra = SHOPPING_CAT_RANK[a.category] ?? 6;
    const rb = SHOPPING_CAT_RANK[b.category] ?? 6;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name, 'es');
  });

  return {
    items,
    total_recipe_cost: items.reduce((s, i) => s + i.estimated_cost, 0),
    total_purchase_cost: items.reduce((s, i) => s + i.estimated_purchase_cost, 0),
    orders_count
  };
}

function normEs(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const STEP_VERBS_SET = new Set([
  'precalentar', 'precalenta', 'precalentamos', 'batir', 'bati', 'batimos',
  'mezclar', 'mezcla', 'mezclamos', 'agregar', 'agrega', 'agregamos',
  'incorporar', 'incorpora', 'incorporamos', 'anadir', 'anade', 'anadi', 'anadimos',
  'sumar', 'suma', 'sumamos', 'unir', 'uni', 'unimos', 'integrar', 'integra', 'integramos',
  'tamizar', 'tamiza', 'tamizamos', 'derretir', 'derreti', 'derretimos',
  'hornear', 'hornea', 'horneamos', 'cocinar', 'cocina', 'cocinamos',
  'llevar', 'lleva', 'llevamos', 'dejar', 'deja', 'dejamos', 'enfriar', 'enfria',
  'poner', 'pone', 'ponemos', 'colocar', 'coloca', 'colocamos',
  'volcar', 'volca', 'volcamos', 'verter', 'verte', 'vertimos',
  'estirar', 'estira', 'estiramos', 'cortar', 'corta', 'cortamos',
  'armar', 'arma', 'armamos', 'rellenar', 'rellena', 'rellenamos',
  'decorar', 'decora', 'decoramos', 'servir', 'servi', 'servimos',
  'espolvorear', 'espolvorea', 'cubrir', 'cubri', 'untar', 'unta',
  'enmantecar', 'enmanteca', 'enharinar', 'enharina', 'engrasar', 'engrasa',
  'forrar', 'forra', 'reservar', 'reserva', 'guardar', 'guarda',
  'refrigerar', 'refrigera', 'congelar', 'desmoldar', 'desmolda',
  'retirar', 'retira', 'sacar', 'saca', 'picar', 'pica', 'rallar', 'ralla',
  'procesar', 'procesa', 'licuar', 'licua', 'calentar', 'calenta',
  'hervir', 'hervi', 'disolver', 'disolve', 'amasar', 'amasa',
  'formar', 'forma', 'hacer', 'hace', 'pintar', 'pinta', 'pinchar', 'pincha',
  'tapar', 'tapa', 'revolver', 'revolve', 'remover', 'pasar', 'pasa',
  'colar', 'cola', 'separar', 'separa', 'montar', 'monta',
  'arenar', 'arena', 'blanquear', 'cremar', 'crema', 'hidratar', 'hidrata',
  'dividir', 'dividi', 'aplanar', 'enrollar', 'escurrir', 'pelar', 'pela',
  'lavar', 'lava', 'secar', 'seca', 'triturar', 'tritura', 'romper', 'rompe',
  'tostar', 'tosta', 'caramelizar', 'glasear', 'banar', 'bana',
  'distribuir', 'distribui', 'acomodar', 'acomoda', 'esparcir', 'esparci'
]);

const PANTRY_STOP_WORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'sin', 'en', 'a', 'o', 'y',
  'pomada', 'blanda', 'blando', 'fria', 'frio', 'helada', 'helado', 'tibia', 'tibio', 'caliente',
  'tamizada', 'tamizado', 'derretida', 'derretido', 'fundida', 'fundido', 'ambiente', 'temperatura',
  'picado', 'picada', 'picados', 'picadas', 'rallado', 'rallada', 'ralladura',
  'pelado', 'pelada', 'pelados', 'peladas', 'molido', 'molida',
  'fresco', 'fresca', 'frescos', 'frescas', 'grande', 'grandes', 'mediano', 'mediana', 'medianos', 'medianas',
  'chico', 'chica', 'chicos', 'chicas', 'gusto', 'opcional', 'cantidad', 'necesaria', 'cn',
  'blanca', 'blanco', 'neutro', 'neutra', 'vegetal', 'girasol', 'maiz', 'comun',
  'refinada', 'refinado', 'repostero', 'repostera', 'entera', 'entero', 'descremada', 'descremado',
  'liquida', 'liquido', 'puro', 'pura', 'natural', 'casero', 'casera', 'suave',
  'fino', 'fina', 'grueso', 'gruesa', 'entrefina', 'extra', 'virgen', 'calidad', 'tipo',
  'chorrito', 'gotas', 'gotitas'
]);

const UNIT_MAP_ES: Record<string, Unit> = {
  kg: 'kilogram', kilo: 'kilogram', kilos: 'kilogram', kilogramo: 'kilogram', kilogramos: 'kilogram',
  g: 'gram', gr: 'gram', grs: 'gram', gramo: 'gram', gramos: 'gram',
  ml: 'milliliter', cc: 'milliliter', mililitro: 'milliliter', mililitros: 'milliliter',
  l: 'liter', lt: 'liter', lts: 'liter', litro: 'liter', litros: 'liter',
  cda: 'tablespoon', cdas: 'tablespoon', cucharada: 'tablespoon', cucharadas: 'tablespoon', tbsp: 'tablespoon',
  cdta: 'teaspoon', cdtas: 'teaspoon', cdita: 'teaspoon', cditas: 'teaspoon', cucharadita: 'teaspoon', cucharaditas: 'teaspoon', tsp: 'teaspoon',
  pizca: 'pinch', pizcas: 'pinch',
  docena: 'dozen', docenas: 'dozen',
  maple: 'maple30', maples: 'maple30',
  u: 'unit', un: 'unit', ud: 'unit', uds: 'unit', unidad: 'unit', unidades: 'unit', paquete: 'unit', paquetes: 'unit', pote: 'unit', potes: 'unit', sobre: 'unit', sobres: 'unit'
};

function stripBulletsBrowser(line: string): string {
  return line.replace(/^[^\p{L}\p{N}½¼¾⅓⅔⅛]+/u, '').trim();
}

function cleanHeaderBrowser(line: string): string {
  return normEs(line).replace(/[^a-z0-9:\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function startsWithQtyAndUnitBrowser(line: string): boolean {
  const clean = stripBulletsBrowser(line);
  const m = clean.match(/^(?:(?:\d+(?:[.,]\d+)?|\d+\/\d+|[½¼¾⅓⅔⅛])|(?:un|una|medio|media)\b)\s*([a-zA-Záéíóú]+)/i);
  if (!m) return false;
  const tok = normEs(m[1]);
  if (['min', 'mins', 'minuto', 'minutos', 'h', 'hs', 'hora', 'horas', 'grados', 'c'].includes(tok)) return false;
  return Boolean(UNIT_MAP_ES[tok] || tok === 'taza' || tok === 'tazas' || tok === 'cup' || tok === 'cups');
}

function looksLikeStepBrowser(line: string): boolean {
  const clean = stripBulletsBrowser(line);
  if (!clean) return false;
  if (startsWithQtyAndUnitBrowser(clean) && clean.length <= 75) return false;
  const n = normEs(clean);
  if (/^(en un bowl|en un bol|en un recipiente|en una fuente|en una olla|en una sarten|en una placa|en el horno|por otro lado|por ultimo|luego |despues |finalmente |primero |una vez |cuando |mientras |antes de |al finalizar|para terminar|con ayuda de|a fuego |al horno |tip:|consejo:|nota:)/.test(n)) {
    return true;
  }
  const firstWord = n.split(/[^a-z0-9]+/).find(Boolean) || '';
  if (STEP_VERBS_SET.has(firstWord)) return true;
  if (/(hasta que|hasta lograr|hasta integrar|hasta dorar|al horno|del horno|horno precalentado|horno medio|en la heladera|en heladera|a bano maria|de a poco|de a uno|sin batir|movimientos envolventes|el palillo|escarbadientes|\d{3}\s*°|\d{1,3}\s*min)/.test(n)) {
    return true;
  }
  const words = n.split(/\s+/).filter(Boolean).length;
  return words >= 9 || clean.length >= 68;
}

function findMatchingPantryBrowser(name: string, pantry: PantryItem[]): PantryItem | undefined {
  const normName = normEs(name);
  const rawTokens = normName.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const tokens = rawTokens.filter((t) => !PANTRY_STOP_WORDS.has(t));
  if (tokens.length === 0) return undefined;

  let bestScore = 0;
  let bestItem: PantryItem | undefined;

  for (const item of pantry) {
    if (item.category === 'Packaging') continue;
    const itemNorm = normEs(item.name);
    const itemRawTokens = itemNorm.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
    const itemTokens = itemRawTokens.filter((t) => !PANTRY_STOP_WORDS.has(t));
    if (itemTokens.length === 0) continue;

    let score = 0;
    if (normName === itemNorm) score += 120;
    else if (rawTokens.includes(itemNorm) || itemRawTokens.includes(normName)) score += 65;
    else if (normName.includes(itemNorm) || itemNorm.includes(normName)) score += 40;

    let matchedItemTokens = 0;
    for (const it of itemTokens) {
      const itSing = it.replace(/s$/, '');
      const hit = tokens.some((t) => {
        const tSing = t.replace(/s$/, '');
        return t === it || (tSing.length >= 3 && tSing === itSing);
      });
      if (hit) {
        matchedItemTokens += 1;
        score += 30;
      }
    }

    for (const rt of rawTokens) {
      if (itemRawTokens.includes(rt) && PANTRY_STOP_WORDS.has(rt)) score += 8;
    }

    if (matchedItemTokens === itemTokens.length && matchedItemTokens > 0) score += 22;
    else score -= Math.max(0, itemTokens.length - matchedItemTokens) * 14;

    if (normName.includes('impalpable') && itemNorm.includes('comun')) score -= 80;
    if (!normName.includes('impalpable') && itemNorm.includes('impalpable')) score -= 60;
    if (normName.includes('dulce de leche') && !itemNorm.includes('dulce')) score -= 90;
    if (normName.includes('crema de leche') && !itemNorm.includes('crema')) score -= 90;
    if (normName.includes('leche condensada') && !itemNorm.includes('condensada')) score -= 70;
    if (normName.includes('leche en polvo') && !itemNorm.includes('polvo')) score -= 70;
    if (normName.includes('cacao') && !itemNorm.includes('cacao') && !itemNorm.includes('chocolate')) score -= 70;
    if (normName.includes('polvo de hornear') && !itemNorm.includes('hornear')) score -= 70;
    if (normName.includes('mani') && !itemNorm.includes('mani')) score -= 70;
    if (normName.includes('chocolate blanco') && itemNorm.includes('semiamargo')) score -= 30;

    if (score >= 30 && matchedItemTokens > 0 && score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }
  return bestItem;
}

export function adaptQtyUnitForTargetFamily(
  qty: number,
  unit: Unit,
  note: string,
  targetFamily: 'mass' | 'volume' | 'count'
): { quantity: number; unit: Unit; note: string } {
  if (UNIT_META[unit].family === targetFamily) {
    return { quantity: qty, unit, note };
  }
  const addNote = (extra: string) => (note ? `${note} · ${extra}` : extra);
  if (targetFamily === 'mass') {
    if (unit === 'tablespoon') return { quantity: qty * 15, unit: 'gram', note: addNote(`${qty} cda`) };
    if (unit === 'teaspoon') return { quantity: qty * 5, unit: 'gram', note: addNote(`${qty} cdta`) };
    if (unit === 'pinch') return { quantity: qty, unit: 'gram', note: addNote(`${qty} pizca`) };
    if (unit === 'milliliter') return { quantity: qty, unit: 'gram', note: addNote(`orig: ${qty} ml`) };
    if (unit === 'liter') return { quantity: qty * 1000, unit: 'gram', note: addNote(`orig: ${qty} L`) };
    return { quantity: qty <= 1 ? 15 : qty, unit: 'gram', note: addNote('revisar cant.') };
  }
  if (targetFamily === 'volume') {
    if (unit === 'gram') return { quantity: qty, unit: 'milliliter', note: addNote(`orig: ${qty} g`) };
    if (unit === 'kilogram') return { quantity: qty * 1000, unit: 'milliliter', note: addNote(`orig: ${qty} kg`) };
    return { quantity: qty <= 1 ? 15 : qty, unit: 'milliliter', note: addNote('revisar cant.') };
  }
  return { quantity: qty, unit: 'unit', note: addNote('revisar cant.') };
}

function browserParseRecipeText(raw: string, data: AppData): ImportedRecipePreview {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && /[\p{L}\p{N}]/u.test(l));
  if (lines.length === 0) throw new Error('Pegá el texto de una receta para poder leerla.');

  let title = '';
  let yieldAmount = 12;
  let yieldLabel = 'porciones';
  const rawIngs: string[] = [];
  const rawSteps: string[] = [];
  let mode: 'auto' | 'ing' | 'step' = 'auto';

  lines.forEach((line, idx) => {
    const hc = cleanHeaderBrowser(line);
    const [head, restHeader] = hc.includes(':') ? [hc.split(':')[0].trim(), hc.split(':').slice(1).join(':').trim()] : [hc, ''];

    if (/^(ingredientes?|insumos|que necesitas|necesitas|necesitamos|lista de ingredientes|para la masa|para el relleno|para la cobertura|para decorar|para el bizcochuelo|para el glaseado|para la crema|para la base)$/.test(head) || /^ingredientes\s/.test(head)) {
      mode = 'ing';
      if (restHeader) {
        const origRest = line.split(':').slice(1).join(':').trim();
        if (origRest && !looksLikeStepBrowser(origRest)) rawIngs.push(origRest);
      }
      return;
    }
    if (/^(preparacion|paso a paso|pasos|pasos a seguir|procedimiento|elaboracion|instrucciones|indicaciones|como hacerl[oa]|como se hace|como prepararl[oa]|como preparar|modo de preparacion|modo de elaboracion|modo de uso|armado|coccion|horneado|montaje|desarrollo|metodo|manos a la obra|a cocinar|receta)$/.test(head) || /^(preparacion|paso a paso|procedimiento|elaboracion)\s/.test(head)) {
      mode = 'step';
      if (restHeader) {
        const origRest = line.split(':').slice(1).join(':').trim();
        if (origRest) rawSteps.push(stripBulletsBrowser(origRest));
      }
      return;
    }

    const n = normEs(line);
    const yieldMatch = n.match(/^(?:rinde|salen|para|rendimiento:?)\s+(\d+(?:[.,]\d+)?)\s*([a-z]+)?/);
    if (yieldMatch && line.length < 45) {
      yieldAmount = Number(yieldMatch[1].replace(',', '.')) || 12;
      yieldLabel = yieldMatch[2] || 'porciones';
      return;
    }

    const clean = stripBulletsBrowser(line);
    const numbered = clean.match(/^(?:paso\s*)?(\d{1,2})[.):-]\s+(.+)/i);
    const validStepNum = numbered && !(numbered[0].includes('.') && /^\d+\.\d/.test(clean)) && numbered[2].trim().length >= 3 && !startsWithQtyAndUnitBrowser(numbered[2].trim());

    if (idx === 0 && !validStepNum && !looksLikeStepBrowser(clean) && !/^\d|^[½¼¾]|^(un|una|medio|media)\s/i.test(clean)) {
      title = clean;
      return;
    }

    if (mode === 'step') {
      rawSteps.push(validStepNum ? numbered![2].trim() : clean);
    } else if (mode === 'ing') {
      if (validStepNum) {
        mode = 'step';
        rawSteps.push(numbered![2].trim());
      } else if (looksLikeStepBrowser(clean) && !startsWithQtyAndUnitBrowser(clean)) {
        mode = 'step';
        rawSteps.push(clean);
      } else {
        rawIngs.push(clean);
      }
    } else {
      if (validStepNum) {
        if (rawIngs.length > 0) mode = 'step';
        rawSteps.push(numbered![2].trim());
      } else if (looksLikeStepBrowser(clean) && !startsWithQtyAndUnitBrowser(clean)) {
        if (rawIngs.length > 0) mode = 'step';
        rawSteps.push(clean);
      } else if (startsWithQtyAndUnitBrowser(clean) || /^\d|^[½¼¾]|^(un|una|medio|media)\s/i.test(clean)) {
        rawIngs.push(clean);
      } else if (clean.length >= 38 || rawSteps.length > 0) {
        rawSteps.push(clean);
      } else if (!title) {
        title = clean;
      } else {
        rawIngs.push(clean);
      }
    }
  });

  const hints: ImportedIngredientHint[] = rawIngs.map((line) => {
    const m = line.match(/^(\d+(?:[.,]\d+)?|\d+\/\d+|[½¼¾⅓⅔⅛]|un|una|medio|media)\s*([a-zA-Záéíóú]+)?\s*(?:de\s+|del\s+)?(.+)?$/i);
    let qty = 1;
    let unit: Unit = 'unit';
    let name = line;
    let note = '';
    if (m) {
      const qRaw = normEs(m[1]);
      if (qRaw === '½' || qRaw === 'medio' || qRaw === 'media') qty = 0.5;
      else if (qRaw === '¼') qty = 0.25;
      else if (qRaw === '¾') qty = 0.75;
      else if (qRaw === 'un' || qRaw === 'una') qty = 1;
      else if (qRaw.includes('/')) {
        const [a, b] = qRaw.split('/').map(Number);
        qty = b ? a / b : 1;
      } else qty = Number(qRaw.replace(',', '.')) || 1;
      const uTok = normEs(m[2] || '');
      if (UNIT_MAP_ES[uTok]) {
        unit = UNIT_MAP_ES[uTok];
        name = (m[3] || '').trim() || line;
      } else if (uTok === 'taza' || uTok === 'tazas' || uTok === 'cup' || uTok === 'cups') {
        const restHint = normEs(m[3] || '');
        const isLiq = /(leche|agua|crema|aceite|jugo|cafe|miel)/.test(restHint);
        unit = isLiq ? 'milliliter' : 'gram';
        qty *= isLiq ? 240 : 150;
        note = 'orig: en tazas';
        name = (m[3] || '').trim() || line;
      } else {
        name = [m[2], m[3]].filter(Boolean).join(' ').trim() || line;
      }
    }
    name = name.replace(/^(?:de|del)\s+/i, '').trim();
    const cleanName = name.charAt(0).toUpperCase() + name.slice(1);
    const matched = findMatchingPantryBrowser(cleanName, data.pantry);
    if (matched) {
      const adapted = adaptQtyUnitForTargetFamily(qty, unit, note, UNIT_META[matched.package_unit].family);
      return {
        raw_line: line,
        ingredient: {
          id: uid('ing'),
          source: { kind: 'pantry', item_id: matched.id },
          quantity: adapted.quantity,
          unit: adapted.unit,
          note: adapted.note
        },
        matched_pantry_name: matched.name,
        needs_price: matched.package_price <= 0
      };
    }
    const fam = UNIT_META[unit].family;
    return {
      raw_line: line,
      ingredient: {
        id: uid('ing'),
        source: { kind: 'custom', name: cleanName, package_size: 1, package_unit: fam === 'mass' ? 'kilogram' : fam === 'volume' ? 'liter' : 'unit', package_price: 0 },
        quantity: qty,
        unit,
        note
      },
      matched_pantry_name: null,
      needs_price: true
    };
  });

  const today = todayIso();
  const recipe: Recipe = {
    id: '',
    name: title || 'Receta importada',
    category: 'Dulces',
    is_sub_recipe: false,
    favorite: false,
    photo_data_url: null,
    yield_amount: yieldAmount,
    yield_unit: 'unit',
    yield_label: yieldLabel,
    ingredients: hints.map((h) => h.ingredient),
    packaging: [],
    steps: rawSteps.map((text) => {
      const tM = text.match(/(\d{3})\s*°/);
      const mM = text.match(/(\d{1,3})\s*min/i);
      return { id: uid('st'), text, minutes: mM ? Number(mM[1]) : null, temperature_c: tM ? Number(tM[1]) : null };
    }),
    overhead_percent: data.settings.default_overhead_percent,
    labor_minutes: 30,
    use_labor: false,
    pricing_mode: data.settings.default_pricing_mode,
    pricing_value: data.settings.default_pricing_value,
    notes: '',
    created_at: today,
    updated_at: today
  };

  return {
    recipe,
    ingredients_hints: hints,
    matched_count: hints.filter((h) => h.matched_pantry_name).length,
    missing_price_count: hints.filter((h) => h.needs_price).length,
    source_label: 'Texto pegado',
    notice: null
  };
}
