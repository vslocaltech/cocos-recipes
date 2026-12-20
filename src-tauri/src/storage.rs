use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::models::{
    AppData, AppSettings, IngredientSource, PackagingLine, PantryItem, PricingMode, Recipe,
    RecipeIngredient, RecipeStep, Unit,
};

pub const STORAGE_FILE_NAME: &str = "cocos_recipes_v1.json";

pub struct AppState {
    pub data: Mutex<AppData>,
    pub file_path: PathBuf,
}

impl AppState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let file_path = app_data_dir.join(STORAGE_FILE_NAME);
        let data = load_or_seed(&file_path);
        Self {
            data: Mutex::new(data),
            file_path,
        }
    }
}

pub fn load_or_seed(path: &Path) -> AppData {
    if path.exists() {
        if let Ok(content) = fs::read_to_string(path) {
            if let Ok(parsed) = serde_json::from_str::<AppData>(&content) {
                return parsed;
            }
        }
    }
    let seeded = default_seed_data();
    let _ = save_atomic(path, &seeded);
    seeded
}

pub fn save_atomic(path: &Path, data: &AppData) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear la carpeta de datos: {e}"))?;
    }
    let json = serde_json::to_string_pretty(data)
        .map_err(|e| format!("No se pudieron serializar los datos: {e}"))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, json.as_bytes())
        .map_err(|e| format!("No se pudo escribir el archivo temporal: {e}"))?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp_path, path)
        .map_err(|e| format!("No se pudo guardar el archivo de datos: {e}"))?;
    Ok(())
}

pub fn parse_and_validate_backup(json_str: &str) -> Result<AppData, String> {
    let mut parsed: AppData = serde_json::from_str(json_str)
        .map_err(|e| format!("El archivo JSON no tiene un formato válido: {e}"))?;
    if parsed.schema_version == 0 {
        parsed.schema_version = 1;
    }
    if parsed.settings.currency_symbol.trim().is_empty() {
        parsed.settings.currency_symbol = "$".to_string();
    }
    Ok(parsed)
}

pub fn default_seed_data() -> AppData {
    let today = "2026-12-19".to_string();

    let pantry = vec![
        PantryItem {
            id: "p-harina".into(),
            name: "Harina 0000".into(),
            category: "Secos".into(),
            package_size: 1.0,
            package_unit: Unit::Kilogram,
            package_price: 1400.0,
            notes: "Paquete estándar".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-azucar".into(),
            name: "Azúcar común".into(),
            category: "Secos".into(),
            package_size: 1.0,
            package_unit: Unit::Kilogram,
            package_price: 1600.0,
            notes: "".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-azucar-imp".into(),
            name: "Azúcar impalpable".into(),
            category: "Secos".into(),
            package_size: 500.0,
            package_unit: Unit::Gram,
            package_price: 1900.0,
            notes: "Para cremas y glaseados".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-manteca".into(),
            name: "Manteca".into(),
            category: "Lácteos".into(),
            package_size: 200.0,
            package_unit: Unit::Gram,
            package_price: 2800.0,
            notes: "Pan de 200 g".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-huevos".into(),
            name: "Huevos".into(),
            category: "Lácteos".into(),
            package_size: 1.0,
            package_unit: Unit::Maple30,
            package_price: 7500.0,
            notes: "Maple x 30 unidades".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-crema".into(),
            name: "Crema de leche".into(),
            category: "Lácteos".into(),
            package_size: 500.0,
            package_unit: Unit::Milliliter,
            package_price: 3900.0,
            notes: "Doble crema".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-ddl".into(),
            name: "Dulce de leche repostero".into(),
            category: "Lácteos".into(),
            package_size: 1.0,
            package_unit: Unit::Kilogram,
            package_price: 5400.0,
            notes: "".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-choco".into(),
            name: "Chocolate cobertura semiamargo".into(),
            category: "Chocolates".into(),
            package_size: 500.0,
            package_unit: Unit::Gram,
            package_price: 8200.0,
            notes: "".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-vainilla".into(),
            name: "Esencia de vainilla".into(),
            category: "Esencias".into(),
            package_size: 100.0,
            package_unit: Unit::Milliliter,
            package_price: 1800.0,
            notes: "".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-polvo".into(),
            name: "Polvo de hornear".into(),
            category: "Secos".into(),
            package_size: 100.0,
            package_unit: Unit::Gram,
            package_price: 1500.0,
            notes: "".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-caja".into(),
            name: "Caja pastelería con visor".into(),
            category: "Packaging".into(),
            package_size: 1.0,
            package_unit: Unit::Unit,
            package_price: 950.0,
            notes: "Presentación individual / docena".into(),
            updated_at: today.clone(),
        },
        PantryItem {
            id: "p-blonda".into(),
            name: "Blonda dorada".into(),
            category: "Packaging".into(),
            package_size: 1.0,
            package_unit: Unit::Unit,
            package_price: 280.0,
            notes: "".into(),
            updated_at: today.clone(),
        },
    ];

    let buttercream = Recipe {
        id: "r-buttercream".into(),
        name: "Buttercream de Vainilla".into(),
        category: "Bases".into(),
        is_sub_recipe: true,
        favorite: true,
        photo_data_url: None,
        yield_amount: 500.0,
        yield_unit: Unit::Gram,
        yield_label: "g".into(),
        ingredients: vec![
            RecipeIngredient {
                id: "bi-1".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-manteca".into(),
                },
                quantity: 200.0,
                unit: Unit::Gram,
                note: "A temperatura ambiente".into(),
            },
            RecipeIngredient {
                id: "bi-2".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-azucar-imp".into(),
                },
                quantity: 300.0,
                unit: Unit::Gram,
                note: "Tamizada".into(),
            },
            RecipeIngredient {
                id: "bi-3".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-vainilla".into(),
                },
                quantity: 1.0,
                unit: Unit::Teaspoon,
                note: "".into(),
            },
            RecipeIngredient {
                id: "bi-4".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-crema".into(),
                },
                quantity: 2.0,
                unit: Unit::Tablespoon,
                note: "Para aligerar".into(),
            },
        ],
        packaging: vec![],
        steps: vec![
            RecipeStep {
                id: "bs-1".into(),
                text: "Batir la manteca pomada hasta que quede bien pálida y aireada.".into(),
                minutes: Some(4),
                temperature_c: None,
            },
            RecipeStep {
                id: "bs-2".into(),
                text: "Agregar el azúcar impalpable tamizada de a poco, batiendo a velocidad baja.".into(),
                minutes: Some(3),
                temperature_c: None,
            },
            RecipeStep {
                id: "bs-3".into(),
                text: "Sumar la vainilla y la crema de leche; batir hasta textura sedosa.".into(),
                minutes: Some(2),
                temperature_c: None,
            },
        ],
        overhead_percent: 5.0,
        labor_minutes: 15.0,
        use_labor: false,
        pricing_mode: PricingMode::Multiplier,
        pricing_value: 2.2,
        notes: "Sub-receta base para rellenar galletitas, cupcakes y tortas vintage.".into(),
        created_at: today.clone(),
        updated_at: today.clone(),
    };

    let cookies = Recipe {
        id: "r-galletitas".into(),
        name: "Galletitas Corazón de Vainilla".into(),
        category: "Galletitas".into(),
        is_sub_recipe: false,
        favorite: true,
        photo_data_url: None,
        yield_amount: 12.0,
        yield_unit: Unit::Unit,
        yield_label: "galletitas".into(),
        ingredients: vec![
            RecipeIngredient {
                id: "gi-1".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-harina".into(),
                },
                quantity: 300.0,
                unit: Unit::Gram,
                note: "Tamizada".into(),
            },
            RecipeIngredient {
                id: "gi-2".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-manteca".into(),
                },
                quantity: 150.0,
                unit: Unit::Gram,
                note: "Fría en cubos".into(),
            },
            RecipeIngredient {
                id: "gi-3".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-azucar-imp".into(),
                },
                quantity: 120.0,
                unit: Unit::Gram,
                note: "".into(),
            },
            RecipeIngredient {
                id: "gi-4".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-huevos".into(),
                },
                quantity: 1.0,
                unit: Unit::Unit,
                note: "".into(),
            },
            RecipeIngredient {
                id: "gi-5".into(),
                source: IngredientSource::Pantry {
                    item_id: "p-vainilla".into(),
                },
                quantity: 1.0,
                unit: Unit::Teaspoon,
                note: "".into(),
            },
            RecipeIngredient {
                id: "gi-6".into(),
                source: IngredientSource::SubRecipe {
                    recipe_id: "r-buttercream".into(),
                },
                quantity: 150.0,
                unit: Unit::Gram,
                note: "Para relleno o decoración".into(),
            },
        ],
        packaging: vec![
            PackagingLine {
                id: "gp-1".into(),
                name: "Caja pastelería con visor".into(),
                pantry_item_id: Some("p-caja".into()),
                unit_cost: 950.0,
                quantity_per_batch: 1.0,
            },
            PackagingLine {
                id: "gp-2".into(),
                name: "Blonda dorada".into(),
                pantry_item_id: Some("p-blonda".into()),
                unit_cost: 280.0,
                quantity_per_batch: 1.0,
            },
        ],
        steps: vec![
            RecipeStep {
                id: "gs-1".into(),
                text: "Arenar la manteca fría con la harina y el azúcar impalpable hasta integrar sin amasar de más.".into(),
                minutes: Some(5),
                temperature_c: None,
            },
            RecipeStep {
                id: "gs-2".into(),
                text: "Unir con el huevo y la vainilla. Envolver y enfriar la masa en heladera.".into(),
                minutes: Some(30),
                temperature_c: None,
            },
            RecipeStep {
                id: "gs-3".into(),
                text: "Estirar a 5 mm, cortar corazones y llevar a horno precalentado hasta bordes apenas dorados.".into(),
                minutes: Some(12),
                temperature_c: Some(180),
            },
            RecipeStep {
                id: "gs-4".into(),
                text: "Dejar enfriar por completo sobre rejilla y decorar con el Buttercream de Vainilla.".into(),
                minutes: Some(15),
                temperature_c: None,
            },
        ],
        overhead_percent: 10.0,
        labor_minutes: 45.0,
        use_labor: true,
        pricing_mode: PricingMode::MarginPercent,
        pricing_value: 55.0,
        notes: "Ideal para probar el cálculo en cascada: si cambiás el precio de la manteca, se recalculan la buttercream y las galletitas.".into(),
        created_at: today.clone(),
        updated_at: today,
    };

    AppData {
        schema_version: 2,
        settings: AppSettings {
            currency_symbol: "$".into(),
            hourly_labor_rate: 6000.0,
            default_overhead_percent: 10.0,
            default_pricing_mode: PricingMode::MarginPercent,
            default_pricing_value: 55.0,
            round_to: 100.0,
            theme_id: "pastel".into(),
            brand_name: "coco´s recipes".into(),
            brand_subtitle: "tus recetas y costos ♡".into(),
        },
        pantry,
        recipes: vec![cookies, buttercream],
        orders: vec![],
        shopping_checked: vec![],
        manual_shopping: vec![],
    }
}
