import { invoke } from '@tauri-apps/api/core';
import {
  type AppData,
  type AppSettings,
  type ImportedIngredientHint,
  type ImportedRecipePreview,
  type IngredientCostLine,
  type PackagingCostLine,
  type PantryItem,
  type Recipe,
  type RecipeCostBreakdown,
  type Unit,
  UNIT_META,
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
    schema_version: 1,
    settings: {
      currency_symbol: '$',
      hourly_labor_rate: 6000,
      default_overhead_percent: 10,
      default_pricing_mode: 'margin_percent',
      default_pricing_value: 55,
      round_to: 100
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
    ]
  };
}

function loadBrowserData(): AppData {
  try {
    const raw = localStorage.getItem(BROWSER_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AppData;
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
  }
};

function normEs(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function browserParseRecipeText(raw: string, data: AppData): ImportedRecipePreview {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) throw new Error('Pegá el texto de una receta para poder leerla.');

  let title = '';
  let yieldAmount = 12;
  let yieldLabel = 'porciones';
  const rawIngs: string[] = [];
  const rawSteps: string[] = [];
  let mode: 'auto' | 'ing' | 'step' = 'auto';

  lines.forEach((line, idx) => {
    const n = normEs(line).replace(/:$/, '').trim();
    if (/^(ingredientes|insumos|que necesitas|para la masa|para el relleno)/.test(n)) {
      mode = 'ing';
      return;
    }
    if (/^(preparacion|paso a paso|pasos|procedimiento|elaboracion|instrucciones)/.test(n)) {
      mode = 'step';
      return;
    }
    const yieldMatch = n.match(/^(?:rinde|salen|para|rendimiento:?)\s+(\d+(?:[.,]\d+)?)\s*([a-z]+)?/);
    if (yieldMatch && line.length < 45) {
      yieldAmount = Number(yieldMatch[1].replace(',', '.')) || 12;
      yieldLabel = yieldMatch[2] || 'porciones';
      return;
    }
    const clean = line.replace(/^[-•*▪✅👉🍰🧁\s]+/, '').trim();
    const numbered = clean.match(/^(?:paso\s*)?(\d{1,2})[.):-]\s+(.+)/i);
    if (idx === 0 && !numbered && !/^\d|^[½¼¾]|^(un|una|medio|media)\s/i.test(clean)) {
      title = clean;
      return;
    }
    if (mode === 'step' || numbered) {
      mode = 'step';
      rawSteps.push(numbered ? numbered[2].trim() : clean);
    } else if (mode === 'ing' || /^\d|^[½¼¾]|^(un|una|medio|media)\s/i.test(clean)) {
      rawIngs.push(clean);
    } else if (clean.length > 35) {
      rawSteps.push(clean);
    } else if (!title) {
      title = clean;
    } else {
      rawIngs.push(clean);
    }
  });

  const hints: ImportedIngredientHint[] = rawIngs.map((line) => {
    const m = line.match(/^(\d+(?:[.,]\d+)?|\d+\/\d+|[½¼¾])\s*([a-zA-Záéíóú]+)?\s*(?:de\s+|del\s+)?(.+)?$/i);
    let qty = 1;
    let unit: Unit = 'unit';
    let name = line;
    if (m) {
      const qRaw = m[1];
      if (qRaw === '½') qty = 0.5;
      else if (qRaw === '¼') qty = 0.25;
      else if (qRaw === '¾') qty = 0.75;
      else if (qRaw.includes('/')) {
        const [a, b] = qRaw.split('/').map(Number);
        qty = b ? a / b : 1;
      } else qty = Number(qRaw.replace(',', '.')) || 1;
      const uTok = normEs(m[2] || '');
      const uMap: Record<string, Unit> = {
        kg: 'kilogram', kilo: 'kilogram', kilos: 'kilogram',
        g: 'gram', gr: 'gram', grs: 'gram', gramos: 'gram',
        ml: 'milliliter', cc: 'milliliter', l: 'liter', lt: 'liter', litros: 'liter',
        cda: 'tablespoon', cdas: 'tablespoon', cucharada: 'tablespoon', cucharadas: 'tablespoon',
        cdta: 'teaspoon', cdita: 'teaspoon', cditas: 'teaspoon', cucharadita: 'teaspoon',
        pizca: 'pinch', docena: 'dozen', maple: 'maple30', u: 'unit', unidad: 'unit', unidades: 'unit'
      };
      if (uMap[uTok]) {
        unit = uMap[uTok];
        name = (m[3] || '').trim() || line;
      } else {
        name = [m[2], m[3]].filter(Boolean).join(' ').trim() || line;
      }
    }
    const cleanName = name.charAt(0).toUpperCase() + name.slice(1);
    const nName = normEs(cleanName);
    const matched = data.pantry.find((p) => {
      if (p.category === 'Packaging') return false;
      const np = normEs(p.name);
      const firstWord = np.split(' ')[0];
      const textMatch = nName.includes(firstWord) && firstWord.length >= 4;
      if (!textMatch) return false;
      if (nName.includes('impalpable') && np.includes('comun')) return false;
      if (!nName.includes('impalpable') && np.includes('impalpable')) return false;
      const sameFam = UNIT_META[p.package_unit].family === UNIT_META[unit].family;
      const drySpoon = UNIT_META[p.package_unit].family === 'mass' && (unit === 'tablespoon' || unit === 'teaspoon');
      return sameFam || drySpoon;
    });
    if (matched) {
      let finalQty = qty;
      let finalUnit = unit;
      let note = '';
      if (UNIT_META[matched.package_unit].family === 'mass' && (unit === 'tablespoon' || unit === 'teaspoon')) {
        note = `${qty} ${UNIT_META[unit].label}`;
        finalQty = qty * (unit === 'tablespoon' ? 15 : 5);
        finalUnit = 'gram';
      }
      return {
        raw_line: line,
        ingredient: { id: uid('ing'), source: { kind: 'pantry', item_id: matched.id }, quantity: finalQty, unit: finalUnit, note },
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
        note: ''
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
