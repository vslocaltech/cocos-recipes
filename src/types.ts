export type Unit =
  | 'gram'
  | 'kilogram'
  | 'milliliter'
  | 'liter'
  | 'unit'
  | 'dozen'
  | 'maple30'
  | 'tablespoon'
  | 'teaspoon'
  | 'pinch';

export type UnitFamily = 'mass' | 'volume' | 'count';

export type PricingMode = 'multiplier' | 'margin_percent';

export interface PantryItem {
  id: string;
  name: string;
  category: string;
  package_size: number;
  package_unit: Unit;
  package_price: number;
  notes: string;
  updated_at: string;
}

export type IngredientSource =
  | { kind: 'pantry'; item_id: string }
  | { kind: 'sub_recipe'; recipe_id: string }
  | {
      kind: 'custom';
      name: string;
      package_size: number;
      package_unit: Unit;
      package_price: number;
    };

export interface RecipeIngredient {
  id: string;
  source: IngredientSource;
  quantity: number;
  unit: Unit;
  note: string;
}

export interface PackagingLine {
  id: string;
  name: string;
  pantry_item_id: string | null;
  unit_cost: number;
  quantity_per_batch: number;
}

export interface RecipeStep {
  id: string;
  text: string;
  minutes: number | null;
  temperature_c: number | null;
}

export interface Recipe {
  id: string;
  name: string;
  category: string;
  is_sub_recipe: boolean;
  favorite: boolean;
  photo_data_url: string | null;
  yield_amount: number;
  yield_unit: Unit;
  yield_label: string;
  ingredients: RecipeIngredient[];
  packaging: PackagingLine[];
  steps: RecipeStep[];
  overhead_percent: number;
  labor_minutes: number;
  use_labor: boolean;
  pricing_mode: PricingMode;
  pricing_value: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface AppSettings {
  currency_symbol: string;
  hourly_labor_rate: number;
  default_overhead_percent: number;
  default_pricing_mode: PricingMode;
  default_pricing_value: number;
  round_to: number;
  theme_id: string;
  brand_name: string;
  brand_subtitle: string;
}

export type OrderStatus = 'pending' | 'deposit_paid' | 'baking' | 'delivered' | 'cancelled';

export interface OrderItem {
  id: string;
  recipe_id: string;
  recipe_name: string;
  scale_factor: number;
  portions_label: string;
  estimated_cost: number;
  suggested_price: number;
}

export interface OrderPackagingItem {
  id: string;
  name: string;
  pantry_item_id: string | null;
  unit_cost: number;
  quantity: number;
}

export interface Order {
  id: string;
  customer_name: string;
  delivery_date: string;
  delivery_time: string;
  status: OrderStatus;
  items: OrderItem[];
  packaging: OrderPackagingItem[];
  agreed_price: number;
  deposit_amount: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ShoppingListItem {
  key: string;
  name: string;
  category: string;
  total_quantity: number;
  unit: Unit;
  display_quantity: string;
  package_hint: string | null;
  estimated_cost: number;
  estimated_purchase_cost: number;
  checked: boolean;
  sources: string[];
}

export interface ShoppingListSummary {
  items: ShoppingListItem[];
  total_recipe_cost: number;
  total_purchase_cost: number;
  orders_count: number;
}

export interface MonthlyOrdersSummary {
  month_key: string;
  total_orders: number;
  delivered_count: number;
  active_count: number;
  total_agreed: number;
  total_collected: number;
  total_pending_balance: number;
  total_estimated_cost: number;
  estimated_net_profit: number;
}

export interface ManualShoppingItem {
  id: string;
  name: string;
  note: string;
  checked: boolean;
}

export interface AppData {
  schema_version: number;
  settings: AppSettings;
  pantry: PantryItem[];
  recipes: Recipe[];
  orders: Order[];
  shopping_checked: string[];
  manual_shopping: ManualShoppingItem[];
}

export interface IngredientCostLine {
  id: string;
  name: string;
  source_kind: 'pantry' | 'sub_recipe' | 'custom' | string;
  scaled_quantity: number;
  unit: Unit;
  cost: number;
  unit_price_display: string;
  warning: string | null;
}

export interface PackagingCostLine {
  id: string;
  name: string;
  scaled_quantity: number;
  unit_cost: number;
  cost: number;
}

export interface RecipeCostBreakdown {
  recipe_id: string;
  scale_factor: number;
  effective_yield: number;
  yield_label: string;
  ingredient_lines: IngredientCostLine[];
  packaging_lines: PackagingCostLine[];
  ingredients_cost: number;
  packaging_cost: number;
  overhead_cost: number;
  labor_cost: number;
  total_batch_cost: number;
  cost_per_unit: number;
  raw_suggested_batch_price: number;
  suggested_batch_price: number;
  suggested_unit_price: number;
  net_profit_batch: number;
  net_profit_unit: number;
  profit_margin_percent: number;
  profit_per_hour: number | null;
  warnings: string[];
}

export interface ImportedIngredientHint {
  raw_line: string;
  ingredient: RecipeIngredient;
  matched_pantry_name: string | null;
  needs_price: boolean;
}

export interface ImportedRecipePreview {
  recipe: Recipe;
  ingredients_hints: ImportedIngredientHint[];
  matched_count: number;
  missing_price_count: number;
  source_label: string;
  notice: string | null;
}

export function hapticTap(): void {
  try {
    navigator.vibrate?.(10);
  } catch {
    // ignore unsupported
  }
}

export const PANTRY_CATEGORIES = [
  'Secos',
  'Lácteos',
  'Chocolates',
  'Frutas',
  'Esencias',
  'Packaging',
  'Otros'
] as const;

export const RECIPE_CATEGORIES = [
  'Galletitas',
  'Tortas',
  'Dulces',
  'Bases',
  'Especiales'
] as const;

export const UNIT_META: Record<
  Unit,
  { label: string; family: UnitFamily; factor: number; baseLabel: string }
> = {
  gram: { label: 'g', family: 'mass', factor: 1, baseLabel: 'g' },
  kilogram: { label: 'kg', family: 'mass', factor: 1000, baseLabel: 'g' },
  pinch: { label: 'pizca', family: 'mass', factor: 1, baseLabel: 'g' },
  milliliter: { label: 'ml', family: 'volume', factor: 1, baseLabel: 'ml' },
  liter: { label: 'L', family: 'volume', factor: 1000, baseLabel: 'ml' },
  tablespoon: { label: 'cda', family: 'volume', factor: 15, baseLabel: 'ml' },
  teaspoon: { label: 'cdta', family: 'volume', factor: 5, baseLabel: 'ml' },
  unit: { label: 'u', family: 'count', factor: 1, baseLabel: 'u' },
  dozen: { label: 'docena', family: 'count', factor: 12, baseLabel: 'u' },
  maple30: { label: 'maple', family: 'count', factor: 30, baseLabel: 'u' }
};

export const UNIT_OPTIONS: { value: Unit; label: string }[] = [
  { value: 'gram', label: 'g (gramos)' },
  { value: 'kilogram', label: 'kg (kilogramos)' },
  { value: 'milliliter', label: 'ml (mililitros)' },
  { value: 'liter', label: 'L (litros)' },
  { value: 'unit', label: 'u (unidad)' },
  { value: 'dozen', label: 'docena (12 u)' },
  { value: 'maple30', label: 'maple (30 u)' },
  { value: 'tablespoon', label: 'cda (15 ml)' },
  { value: 'teaspoon', label: 'cdta (5 ml)' },
  { value: 'pinch', label: 'pizca (1 g)' }
];

export function unitLabel(unit: Unit): string {
  return UNIT_META[unit]?.label ?? unit;
}

export function formatCurrency(value: number, symbol = '$', decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(safe);
  return `${symbol}${formatted}`;
}

export function formatQuantity(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe - Math.round(safe)) < 0.001) {
    return String(Math.round(safe));
  }
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(safe);
}

export function pantryUnitCost(item: PantryItem): number {
  const meta = UNIT_META[item.package_unit];
  const baseSize = Math.max(0, item.package_size) * meta.factor;
  if (baseSize <= 0 || item.package_price <= 0) return 0;
  return item.package_price / baseSize;
}

export function formatUnitPrice(value: number, unit: Unit, symbol = '$'): string {
  const base = UNIT_META[unit].baseLabel;
  if (value <= 0) return `${symbol}0/${base}`;
  if (value >= 100) return `${symbol}${Math.round(value)}/${base}`;
  if (value >= 1) return `${symbol}${value.toFixed(2).replace('.', ',')}/${base}`;
  return `${symbol}${value.toFixed(3).replace('.', ',')}/${base}`;
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysSinceIso(dateIso: string): number {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}/.test(dateIso)) return 0;
  const [y, m, d] = dateIso.slice(0, 10).split('-').map(Number);
  const then = new Date(y, (m || 1) - 1, d || 1).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.floor((today - then) / (24 * 60 * 60 * 1000)));
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
