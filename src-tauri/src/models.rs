use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UnitFamily {
    Mass,
    Volume,
    Count,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    Gram,
    Kilogram,
    Milliliter,
    Liter,
    Unit,
    Dozen,
    Maple30,
    Tablespoon,
    Teaspoon,
    Pinch,
}

impl Unit {
    pub fn family(self) -> UnitFamily {
        match self {
            Unit::Gram | Unit::Kilogram | Unit::Pinch => UnitFamily::Mass,
            Unit::Milliliter | Unit::Liter | Unit::Tablespoon | Unit::Teaspoon => UnitFamily::Volume,
            Unit::Unit | Unit::Dozen | Unit::Maple30 => UnitFamily::Count,
        }
    }

    pub fn to_base_factor(self) -> f64 {
        match self {
            Unit::Gram => 1.0,
            Unit::Kilogram => 1000.0,
            Unit::Pinch => 1.0,
            Unit::Milliliter => 1.0,
            Unit::Liter => 1000.0,
            Unit::Tablespoon => 15.0,
            Unit::Teaspoon => 5.0,
            Unit::Unit => 1.0,
            Unit::Dozen => 12.0,
            Unit::Maple30 => 30.0,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Unit::Gram => "g",
            Unit::Kilogram => "kg",
            Unit::Milliliter => "ml",
            Unit::Liter => "L",
            Unit::Unit => "u",
            Unit::Dozen => "docena",
            Unit::Maple30 => "maple",
            Unit::Tablespoon => "cda",
            Unit::Teaspoon => "cdta",
            Unit::Pinch => "pizca",
        }
    }

    pub fn base_unit_label(self) -> &'static str {
        match self.family() {
            UnitFamily::Mass => "g",
            UnitFamily::Volume => "ml",
            UnitFamily::Count => "u",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PricingMode {
    Multiplier,
    MarginPercent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PantryItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub package_size: f64,
    pub package_unit: Unit,
    pub package_price: f64,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum IngredientSource {
    Pantry {
        item_id: String,
    },
    SubRecipe {
        recipe_id: String,
    },
    Custom {
        name: String,
        package_size: f64,
        package_unit: Unit,
        package_price: f64,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecipeIngredient {
    pub id: String,
    pub source: IngredientSource,
    pub quantity: f64,
    pub unit: Unit,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackagingLine {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub pantry_item_id: Option<String>,
    pub unit_cost: f64,
    pub quantity_per_batch: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecipeStep {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub minutes: Option<u32>,
    #[serde(default)]
    pub temperature_c: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Recipe {
    pub id: String,
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub is_sub_recipe: bool,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub photo_data_url: Option<String>,
    pub yield_amount: f64,
    pub yield_unit: Unit,
    pub yield_label: String,
    #[serde(default)]
    pub ingredients: Vec<RecipeIngredient>,
    #[serde(default)]
    pub packaging: Vec<PackagingLine>,
    #[serde(default)]
    pub steps: Vec<RecipeStep>,
    #[serde(default)]
    pub overhead_percent: f64,
    #[serde(default)]
    pub labor_minutes: f64,
    #[serde(default)]
    pub use_labor: bool,
    pub pricing_mode: PricingMode,
    pub pricing_value: f64,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

fn default_theme_id() -> String {
    "pastel".to_string()
}

fn default_brand_name() -> String {
    "coco´s recipes".to_string()
}

fn default_brand_subtitle() -> String {
    "tus recetas y costos ♡".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub currency_symbol: String,
    pub hourly_labor_rate: f64,
    pub default_overhead_percent: f64,
    pub default_pricing_mode: PricingMode,
    pub default_pricing_value: f64,
    pub round_to: f64,
    #[serde(default = "default_theme_id")]
    pub theme_id: String,
    #[serde(default = "default_brand_name")]
    pub brand_name: String,
    #[serde(default = "default_brand_subtitle")]
    pub brand_subtitle: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrderStatus {
    Pending,
    DepositPaid,
    Baking,
    Delivered,
    Cancelled,
}

impl Default for OrderStatus {
    fn default() -> Self {
        OrderStatus::Pending
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrderItem {
    pub id: String,
    pub recipe_id: String,
    pub recipe_name: String,
    pub scale_factor: f64,
    #[serde(default)]
    pub portions_label: String,
    #[serde(default)]
    pub estimated_cost: f64,
    #[serde(default)]
    pub suggested_price: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrderPackagingItem {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub pantry_item_id: Option<String>,
    pub unit_cost: f64,
    pub quantity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Order {
    pub id: String,
    pub customer_name: String,
    pub delivery_date: String,
    #[serde(default)]
    pub delivery_time: String,
    #[serde(default)]
    pub status: OrderStatus,
    #[serde(default)]
    pub items: Vec<OrderItem>,
    #[serde(default)]
    pub packaging: Vec<OrderPackagingItem>,
    #[serde(default)]
    pub agreed_price: f64,
    #[serde(default)]
    pub deposit_amount: f64,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShoppingListItem {
    pub key: String,
    pub name: String,
    pub category: String,
    pub total_quantity: f64,
    pub unit: Unit,
    pub display_quantity: String,
    pub package_hint: Option<String>,
    pub estimated_cost: f64,
    pub estimated_purchase_cost: f64,
    pub checked: bool,
    pub sources: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShoppingListSummary {
    pub items: Vec<ShoppingListItem>,
    pub total_recipe_cost: f64,
    pub total_purchase_cost: f64,
    pub orders_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonthlyOrdersSummary {
    pub month_key: String,
    pub total_orders: usize,
    pub delivered_count: usize,
    pub active_count: usize,
    pub total_agreed: f64,
    pub total_collected: f64,
    pub total_pending_balance: f64,
    pub total_estimated_cost: f64,
    pub estimated_net_profit: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualShoppingItem {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub checked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppData {
    pub schema_version: u32,
    pub settings: AppSettings,
    pub pantry: Vec<PantryItem>,
    pub recipes: Vec<Recipe>,
    #[serde(default)]
    pub orders: Vec<Order>,
    #[serde(default)]
    pub shopping_checked: Vec<String>,
    #[serde(default)]
    pub manual_shopping: Vec<ManualShoppingItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IngredientCostLine {
    pub id: String,
    pub name: String,
    pub source_kind: String,
    pub scaled_quantity: f64,
    pub unit: Unit,
    pub cost: f64,
    pub unit_price_display: String,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackagingCostLine {
    pub id: String,
    pub name: String,
    pub scaled_quantity: f64,
    pub unit_cost: f64,
    pub cost: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecipeCostBreakdown {
    pub recipe_id: String,
    pub scale_factor: f64,
    pub effective_yield: f64,
    pub yield_label: String,
    pub ingredient_lines: Vec<IngredientCostLine>,
    pub packaging_lines: Vec<PackagingCostLine>,
    pub ingredients_cost: f64,
    pub packaging_cost: f64,
    pub overhead_cost: f64,
    pub labor_cost: f64,
    pub total_batch_cost: f64,
    pub cost_per_unit: f64,
    pub raw_suggested_batch_price: f64,
    pub suggested_batch_price: f64,
    pub suggested_unit_price: f64,
    pub net_profit_batch: f64,
    pub net_profit_unit: f64,
    pub profit_margin_percent: f64,
    pub profit_per_hour: Option<f64>,
    pub warnings: Vec<String>,
}
