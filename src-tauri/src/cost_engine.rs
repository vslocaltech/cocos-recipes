use std::collections::HashSet;

use crate::models::{
    AppData, IngredientCostLine, IngredientSource, PackagingCostLine, PantryItem, PricingMode,
    Recipe, RecipeCostBreakdown, Unit,
};

pub fn convert_quantity(qty: f64, from: Unit, to: Unit) -> Result<f64, String> {
    if from == to {
        return Ok(qty);
    }
    if from.family() != to.family() {
        return Err(format!(
            "Unidades incompatibles: no se puede convertir '{}' a '{}'.",
            from.label(),
            to.label()
        ));
    }
    let in_base = qty * from.to_base_factor();
    Ok(in_base / to.to_base_factor())
}

pub fn pantry_unit_cost(item: &PantryItem) -> f64 {
    let base_size = item.package_size.max(0.0) * item.package_unit.to_base_factor();
    if base_size <= 0.0 || item.package_price <= 0.0 {
        return 0.0;
    }
    item.package_price / base_size
}

fn format_unit_price(currency: &str, price_per_base: f64, base_label: &str) -> String {
    if price_per_base <= 0.0 {
        return format!("{currency}0/{base_label}");
    }
    if price_per_base >= 100.0 {
        format!("{currency}{:.0}/{base_label}", price_per_base)
    } else if price_per_base >= 1.0 {
        format!("{currency}{:.2}/{base_label}", price_per_base)
    } else {
        format!("{currency}{:.3}/{base_label}", price_per_base)
    }
}

pub fn calculate_recipe_breakdown(
    recipe: &Recipe,
    scale_factor: f64,
    data: &AppData,
) -> RecipeCostBreakdown {
    let mut visiting = HashSet::new();
    visiting.insert(recipe.id.clone());
    calculate_recipe_inner(recipe, scale_factor, data, &mut visiting)
}

fn calculate_recipe_inner(
    recipe: &Recipe,
    scale_factor: f64,
    data: &AppData,
    visiting: &mut HashSet<String>,
) -> RecipeCostBreakdown {
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    let currency = if data.settings.currency_symbol.is_empty() {
        "$"
    } else {
        data.settings.currency_symbol.as_str()
    };

    let mut warnings: Vec<String> = Vec::new();
    let mut ingredient_lines: Vec<IngredientCostLine> = Vec::new();
    let mut ingredients_cost = 0.0;

    for ing in &recipe.ingredients {
        let scaled_qty = ing.quantity.max(0.0) * scale;
        match &ing.source {
            IngredientSource::Pantry { item_id } => {
                if let Some(item) = data.pantry.iter().find(|p| p.id == *item_id) {
                    let mut line_warning = None;
                    let unit_cost_base = pantry_unit_cost(item);
                    let unit_display = format_unit_price(
                        currency,
                        unit_cost_base,
                        item.package_unit.base_unit_label(),
                    );
                    let cost = if item.package_price <= 0.0 {
                        let msg = format!("\"{}\" tiene precio $0 en la despensa.", item.name);
                        line_warning = Some(msg.clone());
                        warnings.push(msg);
                        0.0
                    } else if item.package_size <= 0.0 {
                        let msg = format!("\"{}\" tiene tamaño de paquete inválido.", item.name);
                        line_warning = Some(msg.clone());
                        warnings.push(msg);
                        0.0
                    } else {
                        match convert_quantity(scaled_qty, ing.unit, item.package_unit) {
                            Ok(qty_in_pkg_unit) => {
                                let ratio = qty_in_pkg_unit / item.package_size;
                                ratio * item.package_price
                            }
                            Err(err) => {
                                let msg = format!("{}: {}", item.name, err);
                                line_warning = Some(msg.clone());
                                warnings.push(msg);
                                0.0
                            }
                        }
                    };
                    ingredients_cost += cost;
                    ingredient_lines.push(IngredientCostLine {
                        id: ing.id.clone(),
                        name: item.name.clone(),
                        source_kind: "pantry".to_string(),
                        scaled_quantity: scaled_qty,
                        unit: ing.unit,
                        cost,
                        unit_price_display: unit_display,
                        warning: line_warning,
                    });
                } else {
                    let msg = "Un ingrediente vinculado ya no existe en la despensa.".to_string();
                    warnings.push(msg.clone());
                    ingredient_lines.push(IngredientCostLine {
                        id: ing.id.clone(),
                        name: "Insumo eliminado".to_string(),
                        source_kind: "pantry".to_string(),
                        scaled_quantity: scaled_qty,
                        unit: ing.unit,
                        cost: 0.0,
                        unit_price_display: format!("{currency}0"),
                        warning: Some(msg),
                    });
                }
            }
            IngredientSource::Custom {
                name,
                package_size,
                package_unit,
                package_price,
            } => {
                let mut line_warning = None;
                let base_size = package_size.max(0.0) * package_unit.to_base_factor();
                let unit_cost_base = if base_size > 0.0 && *package_price > 0.0 {
                    package_price / base_size
                } else {
                    0.0
                };
                let unit_display =
                    format_unit_price(currency, unit_cost_base, package_unit.base_unit_label());
                let cost = if *package_price <= 0.0 {
                    let msg = format!("\"{}\" tiene precio $0.", name);
                    line_warning = Some(msg.clone());
                    warnings.push(msg);
                    0.0
                } else if *package_size <= 0.0 {
                    let msg = format!("\"{}\" tiene tamaño de paquete inválido.", name);
                    line_warning = Some(msg.clone());
                    warnings.push(msg);
                    0.0
                } else {
                    match convert_quantity(scaled_qty, ing.unit, *package_unit) {
                        Ok(qty_in_pkg_unit) => (qty_in_pkg_unit / package_size) * package_price,
                        Err(err) => {
                            let msg = format!("{}: {}", name, err);
                            line_warning = Some(msg.clone());
                            warnings.push(msg);
                            0.0
                        }
                    }
                };
                ingredients_cost += cost;
                ingredient_lines.push(IngredientCostLine {
                    id: ing.id.clone(),
                    name: name.clone(),
                    source_kind: "custom".to_string(),
                    scaled_quantity: scaled_qty,
                    unit: ing.unit,
                    cost,
                    unit_price_display: unit_display,
                    warning: line_warning,
                });
            }
            IngredientSource::SubRecipe { recipe_id } => {
                if let Some(sub) = data.recipes.iter().find(|r| r.id == *recipe_id) {
                    if visiting.contains(&sub.id) {
                        let msg = format!(
                            "Ciclo detectado en sub-receta \"{}\". Se omitió su costo.",
                            sub.name
                        );
                        warnings.push(msg.clone());
                        ingredient_lines.push(IngredientCostLine {
                            id: ing.id.clone(),
                            name: sub.name.clone(),
                            source_kind: "sub_recipe".to_string(),
                            scaled_quantity: scaled_qty,
                            unit: ing.unit,
                            cost: 0.0,
                            unit_price_display: "ciclo".to_string(),
                            warning: Some(msg),
                        });
                        continue;
                    }

                    visiting.insert(sub.id.clone());
                    let sub_breakdown = calculate_recipe_inner(sub, 1.0, data, visiting);
                    visiting.remove(&sub.id);

                    for sub_warn in sub_breakdown.warnings {
                        warnings.push(format!("[{}] {}", sub.name, sub_warn));
                    }

                    let sub_yield = sub.yield_amount.max(0.0001);
                    let mut line_warning = None;
                    let (cost, unit_display) =
                        if ing.unit.family() == sub.yield_unit.family() {
                            match convert_quantity(scaled_qty, ing.unit, sub.yield_unit) {
                                Ok(qty_in_sub_yield) => {
                                    let fraction = qty_in_sub_yield / sub_yield;
                                    let cost_per_base = sub_breakdown.total_batch_cost
                                        / (sub_yield * sub.yield_unit.to_base_factor());
                                    (
                                        sub_breakdown.total_batch_cost * fraction,
                                        format_unit_price(
                                            currency,
                                            cost_per_base,
                                            sub.yield_unit.base_unit_label(),
                                        ),
                                    )
                                }
                                Err(err) => {
                                    let msg = format!("{}: {}", sub.name, err);
                                    line_warning = Some(msg.clone());
                                    warnings.push(msg);
                                    (0.0, format!("{currency}0"))
                                }
                            }
                        } else if ing.unit == Unit::Unit {
                            // Treat `u` as batch fraction (1 u = 1 full sub-recipe batch)
                            let fraction = scaled_qty;
                            (
                                sub_breakdown.total_batch_cost * fraction,
                                format_unit_price(currency, sub_breakdown.total_batch_cost, "tanda"),
                            )
                        } else {
                            let msg = format!(
                                "Sub-receta \"{}\" rinde en '{}', pero se pidió en '{}'.",
                                sub.name,
                                sub.yield_unit.label(),
                                ing.unit.label()
                            );
                            line_warning = Some(msg.clone());
                            warnings.push(msg);
                            (0.0, format!("{currency}0"))
                        };

                    ingredients_cost += cost;
                    ingredient_lines.push(IngredientCostLine {
                        id: ing.id.clone(),
                        name: sub.name.clone(),
                        source_kind: "sub_recipe".to_string(),
                        scaled_quantity: scaled_qty,
                        unit: ing.unit,
                        cost,
                        unit_price_display: unit_display,
                        warning: line_warning,
                    });
                } else {
                    let msg = "Una sub-receta vinculada ya no existe.".to_string();
                    warnings.push(msg.clone());
                    ingredient_lines.push(IngredientCostLine {
                        id: ing.id.clone(),
                        name: "Sub-receta eliminada".to_string(),
                        source_kind: "sub_recipe".to_string(),
                        scaled_quantity: scaled_qty,
                        unit: ing.unit,
                        cost: 0.0,
                        unit_price_display: format!("{currency}0"),
                        warning: Some(msg),
                    });
                }
            }
        }
    }

    let mut packaging_lines: Vec<PackagingCostLine> = Vec::new();
    let mut packaging_cost = 0.0;
    for pack in &recipe.packaging {
        let scaled_qty = pack.quantity_per_batch.max(0.0) * scale;
        let resolved_unit_cost = if let Some(ref pid) = pack.pantry_item_id {
            if let Some(p_item) = data.pantry.iter().find(|p| p.id == *pid) {
                pantry_unit_cost(p_item)
            } else {
                pack.unit_cost.max(0.0)
            }
        } else {
            pack.unit_cost.max(0.0)
        };
        let cost = resolved_unit_cost * scaled_qty;
        packaging_cost += cost;
        packaging_lines.push(PackagingCostLine {
            id: pack.id.clone(),
            name: pack.name.clone(),
            scaled_quantity: scaled_qty,
            unit_cost: resolved_unit_cost,
            cost,
        });
    }

    let materials_subtotal = ingredients_cost + packaging_cost;
    let overhead_cost = materials_subtotal * (recipe.overhead_percent.max(0.0) / 100.0);
    let labor_cost = if recipe.use_labor {
        (recipe.labor_minutes.max(0.0) / 60.0) * data.settings.hourly_labor_rate.max(0.0)
    } else {
        0.0
    };

    let total_batch_cost = materials_subtotal + overhead_cost + labor_cost;
    let effective_yield = recipe.yield_amount.max(0.0001) * scale;
    let cost_per_unit = total_batch_cost / effective_yield;

    let raw_suggested_batch_price = match recipe.pricing_mode {
        PricingMode::Multiplier => total_batch_cost * recipe.pricing_value.max(1.0),
        PricingMode::MarginPercent => {
            let margin = recipe.pricing_value.clamp(0.0, 90.0);
            total_batch_cost / (1.0 - (margin / 100.0))
        }
    };

    let round_to = data.settings.round_to.max(0.0);
    let (suggested_unit_price, suggested_batch_price) = if round_to > 0.0 && raw_suggested_batch_price > 0.0 {
        if effective_yield >= 1.0 {
            let raw_unit = raw_suggested_batch_price / effective_yield;
            let rounded_unit = (raw_unit / round_to).ceil() * round_to;
            (rounded_unit, rounded_unit * effective_yield)
        } else {
            let rounded_batch = (raw_suggested_batch_price / round_to).ceil() * round_to;
            (rounded_batch / effective_yield, rounded_batch)
        }
    } else {
        (
            raw_suggested_batch_price / effective_yield,
            raw_suggested_batch_price,
        )
    };

    let net_profit_batch = suggested_batch_price - total_batch_cost;
    let net_profit_unit = net_profit_batch / effective_yield;
    let profit_margin_percent = if suggested_batch_price > 0.0 {
        (net_profit_batch / suggested_batch_price) * 100.0
    } else {
        0.0
    };
    let profit_per_hour = if recipe.labor_minutes > 0.0 {
        Some(net_profit_batch / (recipe.labor_minutes / 60.0))
    } else {
        None
    };

    RecipeCostBreakdown {
        recipe_id: recipe.id.clone(),
        scale_factor: scale,
        effective_yield,
        yield_label: recipe.yield_label.clone(),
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
        warnings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AppSettings, PackagingLine, RecipeIngredient};

    fn base_settings() -> AppSettings {
        AppSettings {
            currency_symbol: "$".to_string(),
            hourly_labor_rate: 6000.0,
            default_overhead_percent: 10.0,
            default_pricing_mode: PricingMode::Multiplier,
            default_pricing_value: 2.5,
            round_to: 0.0,
            theme_id: "pastel".to_string(),
            brand_name: "coco´s recipes".to_string(),
            brand_subtitle: "tus recetas y costos ♡".to_string(),
        }
    }

    fn make_data(pantry: Vec<PantryItem>, recipes: Vec<Recipe>) -> AppData {
        AppData {
            schema_version: 2,
            settings: base_settings(),
            pantry,
            recipes,
            orders: vec![],
            shopping_checked: vec![],
            manual_shopping: vec![],
        }
    }

    fn approx_eq(a: f64, b: f64, tol: f64) {
        assert!(
            (a - b).abs() <= tol,
            "Expected {a} to be within {tol} of {b}"
        );
    }

    #[test]
    fn unit_conversions_work_and_reject_mismatched_families() {
        approx_eq(convert_quantity(2.5, Unit::Kilogram, Unit::Gram).unwrap(), 2500.0, 1e-6);
        approx_eq(convert_quantity(0.5, Unit::Liter, Unit::Milliliter).unwrap(), 500.0, 1e-6);
        approx_eq(convert_quantity(1.0, Unit::Maple30, Unit::Unit).unwrap(), 30.0, 1e-6);
        approx_eq(convert_quantity(2.0, Unit::Dozen, Unit::Unit).unwrap(), 24.0, 1e-6);
        approx_eq(convert_quantity(3.0, Unit::Tablespoon, Unit::Milliliter).unwrap(), 45.0, 1e-6);
        assert!(convert_quantity(100.0, Unit::Gram, Unit::Milliliter).is_err());
    }

    #[test]
    fn basic_recipe_cost_and_scaling() {
        let flour = PantryItem {
            id: "flour".into(),
            name: "Harina 0000".into(),
            category: "Secos".into(),
            package_size: 1.0,
            package_unit: Unit::Kilogram,
            package_price: 2000.0,
            notes: "".into(),
            updated_at: "".into(),
        };
        let eggs = PantryItem {
            id: "eggs".into(),
            name: "Huevos".into(),
            category: "Lácteos".into(),
            package_size: 1.0,
            package_unit: Unit::Maple30,
            package_price: 6000.0,
            notes: "".into(),
            updated_at: "".into(),
        };
        let recipe = Recipe {
            id: "r1".into(),
            name: "Masa".into(),
            category: "Bases".into(),
            is_sub_recipe: false,
            favorite: false,
            photo_data_url: None,
            yield_amount: 10.0,
            yield_unit: Unit::Unit,
            yield_label: "porciones".into(),
            ingredients: vec![
                RecipeIngredient {
                    id: "i1".into(),
                    source: IngredientSource::Pantry { item_id: "flour".into() },
                    quantity: 500.0,
                    unit: Unit::Gram,
                    note: "".into(),
                },
                RecipeIngredient {
                    id: "i2".into(),
                    source: IngredientSource::Pantry { item_id: "eggs".into() },
                    quantity: 3.0,
                    unit: Unit::Unit,
                    note: "".into(),
                },
            ],
            packaging: vec![],
            steps: vec![],
            overhead_percent: 0.0,
            labor_minutes: 0.0,
            use_labor: false,
            pricing_mode: PricingMode::Multiplier,
            pricing_value: 2.0,
            notes: "".into(),
            created_at: "".into(),
            updated_at: "".into(),
        };
        let data = make_data(vec![flour, eggs], vec![recipe.clone()]);

        // 500g of $2000/kg = $1000; 3 eggs of $6000/30 = $600 -> total $1600
        let b1 = calculate_recipe_breakdown(&recipe, 1.0, &data);
        approx_eq(b1.ingredients_cost, 1600.0, 1e-4);
        approx_eq(b1.cost_per_unit, 160.0, 1e-4);
        approx_eq(b1.suggested_batch_price, 3200.0, 1e-4);

        let b_half = calculate_recipe_breakdown(&recipe, 0.5, &data);
        approx_eq(b_half.total_batch_cost, 800.0, 1e-4);
        approx_eq(b_half.effective_yield, 5.0, 1e-4);

        let b_double = calculate_recipe_breakdown(&recipe, 2.0, &data);
        approx_eq(b_double.total_batch_cost, 3200.0, 1e-4);
        approx_eq(b_double.effective_yield, 20.0, 1e-4);
    }

    #[test]
    fn sub_recipe_and_pantry_cascade() {
        let mut butter = PantryItem {
            id: "butter".into(),
            name: "Manteca".into(),
            category: "Lácteos".into(),
            package_size: 200.0,
            package_unit: Unit::Gram,
            package_price: 2000.0,
            notes: "".into(),
            updated_at: "".into(),
        };
        let sub = Recipe {
            id: "sub".into(),
            name: "Buttercream".into(),
            category: "Bases".into(),
            is_sub_recipe: true,
            favorite: false,
            photo_data_url: None,
            yield_amount: 500.0,
            yield_unit: Unit::Gram,
            yield_label: "g".into(),
            ingredients: vec![RecipeIngredient {
                id: "s1".into(),
                source: IngredientSource::Pantry { item_id: "butter".into() },
                quantity: 200.0,
                unit: Unit::Gram,
                note: "".into(),
            }],
            packaging: vec![],
            steps: vec![],
            overhead_percent: 0.0,
            labor_minutes: 0.0,
            use_labor: false,
            pricing_mode: PricingMode::Multiplier,
            pricing_value: 1.0,
            notes: "".into(),
            created_at: "".into(),
            updated_at: "".into(),
        };
        let cake = Recipe {
            id: "cake".into(),
            name: "Torta".into(),
            category: "Tortas".into(),
            is_sub_recipe: false,
            favorite: false,
            photo_data_url: None,
            yield_amount: 1.0,
            yield_unit: Unit::Unit,
            yield_label: "torta".into(),
            ingredients: vec![RecipeIngredient {
                id: "c1".into(),
                source: IngredientSource::SubRecipe { recipe_id: "sub".into() },
                quantity: 250.0,
                unit: Unit::Gram,
                note: "".into(),
            }],
            packaging: vec![],
            steps: vec![],
            overhead_percent: 0.0,
            labor_minutes: 0.0,
            use_labor: false,
            pricing_mode: PricingMode::Multiplier,
            pricing_value: 2.0,
            notes: "".into(),
            created_at: "".into(),
            updated_at: "".into(),
        };

        let data1 = make_data(vec![butter.clone()], vec![sub.clone(), cake.clone()]);
        let b1 = calculate_recipe_breakdown(&cake, 1.0, &data1);
        // 250g / 500g * $2000 = $1000
        approx_eq(b1.ingredients_cost, 1000.0, 1e-4);

        // Using sub-recipe by batch fraction (0.5 u = half batch = $1000)
        let mut cake_batch = cake.clone();
        cake_batch.ingredients[0].quantity = 0.5;
        cake_batch.ingredients[0].unit = Unit::Unit;
        let b_batch = calculate_recipe_breakdown(&cake_batch, 1.0, &data1);
        approx_eq(b_batch.ingredients_cost, 1000.0, 1e-4);

        // Update butter price in pantry -> cascades automatically
        butter.package_price = 3000.0;
        let data2 = make_data(vec![butter], vec![sub, cake.clone()]);
        let b2 = calculate_recipe_breakdown(&cake, 1.0, &data2);
        approx_eq(b2.ingredients_cost, 1500.0, 1e-4);
    }

    #[test]
    fn sub_recipe_cycle_is_detected_safely() {
        let a = Recipe {
            id: "a".into(),
            name: "A".into(),
            category: "Bases".into(),
            is_sub_recipe: true,
            favorite: false,
            photo_data_url: None,
            yield_amount: 1.0,
            yield_unit: Unit::Unit,
            yield_label: "tanda".into(),
            ingredients: vec![RecipeIngredient {
                id: "ia".into(),
                source: IngredientSource::SubRecipe { recipe_id: "b".into() },
                quantity: 1.0,
                unit: Unit::Unit,
                note: "".into(),
            }],
            packaging: vec![],
            steps: vec![],
            overhead_percent: 0.0,
            labor_minutes: 0.0,
            use_labor: false,
            pricing_mode: PricingMode::Multiplier,
            pricing_value: 1.0,
            notes: "".into(),
            created_at: "".into(),
            updated_at: "".into(),
        };
        let mut b = a.clone();
        b.id = "b".into();
        b.name = "B".into();
        b.ingredients[0].source = IngredientSource::SubRecipe { recipe_id: "a".into() };

        let data = make_data(vec![], vec![a.clone(), b]);
        let res = calculate_recipe_breakdown(&a, 1.0, &data);
        assert!(res.warnings.iter().any(|w| w.to_lowercase().contains("ciclo")));
    }

    #[test]
    fn packaging_overhead_labor_margin_and_rounding() {
        let box_item = PantryItem {
            id: "box".into(),
            name: "Caja".into(),
            category: "Packaging".into(),
            package_size: 10.0,
            package_unit: Unit::Unit,
            package_price: 5000.0, // $500 per box
            notes: "".into(),
            updated_at: "".into(),
        };
        let recipe = Recipe {
            id: "r".into(),
            name: "Box Dulce".into(),
            category: "Especiales".into(),
            is_sub_recipe: false,
            favorite: false,
            photo_data_url: None,
            yield_amount: 4.0,
            yield_unit: Unit::Unit,
            yield_label: "porciones".into(),
            ingredients: vec![RecipeIngredient {
                id: "i1".into(),
                source: IngredientSource::Custom {
                    name: "Mix".into(),
                    package_size: 1.0,
                    package_unit: Unit::Kilogram,
                    package_price: 2000.0,
                },
                quantity: 1.0,
                unit: Unit::Kilogram,
                note: "".into(),
            }],
            packaging: vec![
                PackagingLine {
                    id: "p1".into(),
                    name: "Caja".into(),
                    pantry_item_id: Some("box".into()),
                    unit_cost: 0.0,
                    quantity_per_batch: 1.0,
                },
                PackagingLine {
                    id: "p2".into(),
                    name: "Moño".into(),
                    pantry_item_id: None,
                    unit_cost: 200.0,
                    quantity_per_batch: 1.0,
                },
            ],
            steps: vec![],
            overhead_percent: 10.0,
            labor_minutes: 30.0,
            use_labor: true,
            pricing_mode: PricingMode::MarginPercent,
            pricing_value: 50.0,
            notes: "".into(),
            created_at: "".into(),
            updated_at: "".into(),
        };

        let mut data = make_data(vec![box_item], vec![recipe.clone()]);
        data.settings.round_to = 500.0;

        // Ingredients: 2000; Packaging: 500 + 200 = 700; Subtotal: 2700
        // Overhead (10%): 270; Labor (30m @ $6000/h): 3000; Total: 5970
        // Margin 50%: raw batch = 11940 -> raw unit = 2985 -> rounded unit = 3000 -> rounded batch = 12000
        let res = calculate_recipe_breakdown(&recipe, 1.0, &data);
        approx_eq(res.ingredients_cost, 2000.0, 1e-4);
        approx_eq(res.packaging_cost, 700.0, 1e-4);
        approx_eq(res.overhead_cost, 270.0, 1e-4);
        approx_eq(res.labor_cost, 3000.0, 1e-4);
        approx_eq(res.total_batch_cost, 5970.0, 1e-4);
        approx_eq(res.suggested_unit_price, 3000.0, 1e-4);
        approx_eq(res.suggested_batch_price, 12000.0, 1e-4);
        approx_eq(res.net_profit_batch, 6030.0, 1e-4);
        approx_eq(res.profit_per_hour.unwrap(), 12060.0, 1e-4);
    }
}
