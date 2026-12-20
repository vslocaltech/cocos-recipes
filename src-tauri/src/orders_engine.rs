use std::collections::{HashMap, HashSet};

use crate::cost_engine::{calculate_recipe_breakdown, convert_quantity, pantry_unit_cost};
use crate::models::{
    AppData, IngredientSource, MonthlyOrdersSummary, Order, OrderStatus, PantryItem, Recipe,
    ShoppingListItem, ShoppingListSummary, Unit, UnitFamily,
};

struct Accumulator {
    key: String,
    name: String,
    category: String,
    family: UnitFamily,
    total_base_qty: f64,
    pantry_item: Option<PantryItem>,
    fallback_unit_cost: f64,
    sources: HashSet<String>,
}

fn format_num_short(v: f64) -> String {
    if (v - v.round()).abs() < 0.01 {
        format!("{}", v.round() as i64)
    } else {
        let s = format!("{:.2}", v);
        let trimmed = s.trim_end_matches('0').trim_end_matches('.');
        trimmed.replace('.', ",")
    }
}

fn format_display_qty(base_qty: f64, family: UnitFamily) -> (f64, Unit, String) {
    match family {
        UnitFamily::Mass => {
            if base_qty >= 1000.0 {
                let kg = base_qty / 1000.0;
                (kg, Unit::Kilogram, format!("{} kg", format_num_short(kg)))
            } else {
                (base_qty, Unit::Gram, format!("{} g", format_num_short(base_qty)))
            }
        }
        UnitFamily::Volume => {
            if base_qty >= 1000.0 {
                let l = base_qty / 1000.0;
                (l, Unit::Liter, format!("{} L", format_num_short(l)))
            } else {
                (
                    base_qty,
                    Unit::Milliliter,
                    format!("{} ml", format_num_short(base_qty)),
                )
            }
        }
        UnitFamily::Count => (
            base_qty,
            Unit::Unit,
            format!("{} u", format_num_short(base_qty)),
        ),
    }
}

fn add_to_acc(
    map: &mut HashMap<String, Accumulator>,
    key: String,
    name: String,
    category: String,
    family: UnitFamily,
    base_qty: f64,
    pantry_item: Option<PantryItem>,
    fallback_unit_cost: f64,
    source_label: &str,
) {
    if base_qty <= 0.0 {
        return;
    }
    let entry = map.entry(key.clone()).or_insert_with(|| Accumulator {
        key,
        name,
        category,
        family,
        total_base_qty: 0.0,
        pantry_item,
        fallback_unit_cost,
        sources: HashSet::new(),
    });
    entry.total_base_qty += base_qty;
    entry.sources.insert(source_label.to_string());
}

fn accumulate_recipe(
    recipe: &Recipe,
    scale: f64,
    data: &AppData,
    source_label: &str,
    acc: &mut HashMap<String, Accumulator>,
    visiting: &mut HashSet<String>,
) {
    if scale <= 0.0 {
        return;
    }

    for ing in &recipe.ingredients {
        let scaled_qty = ing.quantity.max(0.0) * scale;
        if scaled_qty <= 0.0 {
            continue;
        }
        match &ing.source {
            IngredientSource::Pantry { item_id } => {
                if let Some(p) = data.pantry.iter().find(|x| x.id == *item_id) {
                    let base_qty = if ing.unit.family() == p.package_unit.family() {
                        scaled_qty * ing.unit.to_base_factor()
                    } else {
                        scaled_qty * ing.unit.to_base_factor()
                    };
                    add_to_acc(
                        acc,
                        format!("pantry:{}", p.id),
                        p.name.clone(),
                        p.category.clone(),
                        p.package_unit.family(),
                        base_qty,
                        Some(p.clone()),
                        pantry_unit_cost(p),
                        source_label,
                    );
                }
            }
            IngredientSource::Custom {
                name,
                package_size,
                package_unit,
                package_price,
            } => {
                let norm = name.trim().to_lowercase();
                let fam = ing.unit.family();
                let pkg_base = package_size.max(0.0) * package_unit.to_base_factor();
                let u_cost = if pkg_base > 0.0 && *package_price > 0.0 {
                    package_price / pkg_base
                } else {
                    0.0
                };
                add_to_acc(
                    acc,
                    format!("custom:{norm}:{fam:?}"),
                    name.trim().to_string(),
                    "Otros".into(),
                    fam,
                    scaled_qty * ing.unit.to_base_factor(),
                    None,
                    u_cost,
                    source_label,
                );
            }
            IngredientSource::SubRecipe { recipe_id } => {
                if visiting.contains(recipe_id) {
                    continue;
                }
                if let Some(sub) = data.recipes.iter().find(|r| r.id == *recipe_id) {
                    let sub_yield = sub.yield_amount.max(0.0001);
                    let sub_scale = if ing.unit.family() == sub.yield_unit.family() {
                        convert_quantity(scaled_qty, ing.unit, sub.yield_unit)
                            .map(|c| c / sub_yield)
                            .unwrap_or(0.0)
                    } else if ing.unit == Unit::Unit {
                        scaled_qty
                    } else {
                        0.0
                    };
                    if sub_scale > 0.0 {
                        visiting.insert(sub.id.clone());
                        accumulate_recipe(sub, sub_scale, data, source_label, acc, visiting);
                        visiting.remove(&sub.id);
                    }
                }
            }
        }
    }

    // Recipe-level packaging
    for pack in &recipe.packaging {
        let qty = pack.quantity_per_batch.max(0.0) * scale;
        if qty <= 0.0 {
            continue;
        }
        if let Some(pid) = &pack.pantry_item_id {
            if let Some(p) = data.pantry.iter().find(|x| x.id == *pid) {
                add_to_acc(
                    acc,
                    format!("pantry:{}", p.id),
                    p.name.clone(),
                    "Packaging".into(),
                    UnitFamily::Count,
                    qty,
                    Some(p.clone()),
                    pantry_unit_cost(p),
                    source_label,
                );
                continue;
            }
        }
        let norm = pack.name.trim().to_lowercase();
        add_to_acc(
            acc,
            format!("pack:{norm}"),
            pack.name.trim().to_string(),
            "Packaging".into(),
            UnitFamily::Count,
            qty,
            None,
            pack.unit_cost.max(0.0),
            source_label,
        );
    }
}

fn category_rank(cat: &str) -> usize {
    match cat {
        "Lácteos" => 0,
        "Secos" => 1,
        "Chocolates" => 2,
        "Frutas" => 3,
        "Esencias" => 4,
        "Packaging" => 5,
        _ => 6,
    }
}

pub fn build_shopping_list(order_ids: &[String], data: &AppData) -> ShoppingListSummary {
    let selected_ids: HashSet<&str> = order_ids.iter().map(|s| s.as_str()).collect();
    let checked_set: HashSet<&str> = data.shopping_checked.iter().map(|s| s.as_str()).collect();

    let mut acc: HashMap<String, Accumulator> = HashMap::new();
    let mut orders_count = 0usize;

    for order in &data.orders {
        if !selected_ids.contains(order.id.as_str()) {
            continue;
        }
        orders_count += 1;
        let source_label = if order.customer_name.trim().is_empty() {
            format!("Pedido {}", order.delivery_date)
        } else {
            order.customer_name.trim().to_string()
        };

        for item in &order.items {
            if let Some(recipe) = data.recipes.iter().find(|r| r.id == item.recipe_id) {
                let mut visiting = HashSet::new();
                visiting.insert(recipe.id.clone());
                accumulate_recipe(
                    recipe,
                    item.scale_factor.max(0.0),
                    data,
                    &source_label,
                    &mut acc,
                    &mut visiting,
                );
            }
        }

        // Order-specific packaging (boxes, bags, ribbons, cards)
        for pack in &order.packaging {
            let qty = pack.quantity.max(0.0);
            if qty <= 0.0 {
                continue;
            }
            if let Some(pid) = &pack.pantry_item_id {
                if let Some(p) = data.pantry.iter().find(|x| x.id == *pid) {
                    add_to_acc(
                        &mut acc,
                        format!("pantry:{}", p.id),
                        p.name.clone(),
                        "Packaging".into(),
                        UnitFamily::Count,
                        qty,
                        Some(p.clone()),
                        pantry_unit_cost(p),
                        &source_label,
                    );
                    continue;
                }
            }
            let norm = pack.name.trim().to_lowercase();
            add_to_acc(
                &mut acc,
                format!("pack:{norm}"),
                pack.name.trim().to_string(),
                "Packaging".into(),
                UnitFamily::Count,
                qty,
                None,
                pack.unit_cost.max(0.0),
                &source_label,
            );
        }
    }

    let mut items: Vec<ShoppingListItem> = acc
        .into_values()
        .map(|a| {
            let (disp_qty, disp_unit, disp_str) = format_display_qty(a.total_base_qty, a.family);
            let (est_cost, est_purchase_cost, package_hint) = if let Some(p) = &a.pantry_item {
                let pkg_base = p.package_size.max(0.0) * p.package_unit.to_base_factor();
                let u_cost = pantry_unit_cost(p);
                let recipe_cost = a.total_base_qty * u_cost;
                if pkg_base > 0.0 {
                    let packs = (a.total_base_qty / pkg_base).ceil().max(1.0);
                    let purchase_cost = packs * p.package_price.max(0.0);
                    let pack_word = if packs == 1.0 { "paquete" } else { "paquetes" };
                    let hint = if p.package_unit == Unit::Unit && (p.package_size - 1.0).abs() < 0.01
                    {
                        format!("{} u", packs as i64)
                    } else {
                        format!(
                            "≈ {} {} de {} {}",
                            packs as i64,
                            pack_word,
                            format_num_short(p.package_size),
                            p.package_unit.label()
                        )
                    };
                    (recipe_cost, purchase_cost, Some(hint))
                } else {
                    (recipe_cost, recipe_cost, None)
                }
            } else {
                let cost = a.total_base_qty * a.fallback_unit_cost;
                (cost, cost, None)
            };

            let mut sources: Vec<String> = a.sources.into_iter().collect();
            sources.sort();

            ShoppingListItem {
                checked: checked_set.contains(a.key.as_str()),
                key: a.key,
                name: a.name,
                category: a.category,
                total_quantity: disp_qty,
                unit: disp_unit,
                display_quantity: disp_str,
                package_hint,
                estimated_cost: est_cost,
                estimated_purchase_cost: est_purchase_cost,
                sources,
            }
        })
        .collect();

    items.sort_by(|a, b| {
        category_rank(&a.category)
            .cmp(&category_rank(&b.category))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    let total_recipe_cost = items.iter().map(|i| i.estimated_cost).sum();
    let total_purchase_cost = items.iter().map(|i| i.estimated_purchase_cost).sum();

    ShoppingListSummary {
        items,
        total_recipe_cost,
        total_purchase_cost,
        orders_count,
    }
}

pub fn calculate_order_cost(order: &Order, data: &AppData) -> f64 {
    let recipes_cost: f64 = order
        .items
        .iter()
        .map(|item| {
            if let Some(recipe) = data.recipes.iter().find(|r| r.id == item.recipe_id) {
                calculate_recipe_breakdown(recipe, item.scale_factor.max(0.0), data).total_batch_cost
            } else {
                item.estimated_cost.max(0.0)
            }
        })
        .sum();

    let order_pack_cost: f64 = order
        .packaging
        .iter()
        .map(|pack| {
            let u_cost = pack
                .pantry_item_id
                .as_deref()
                .and_then(|pid| data.pantry.iter().find(|p| p.id == pid))
                .map(pantry_unit_cost)
                .unwrap_or_else(|| pack.unit_cost.max(0.0));
            u_cost * pack.quantity.max(0.0)
        })
        .sum();

    recipes_cost + order_pack_cost
}

pub fn summarize_orders_for_month(month_key: &str, data: &AppData) -> MonthlyOrdersSummary {
    let mut total_orders = 0usize;
    let mut delivered_count = 0usize;
    let mut active_count = 0usize;
    let mut total_agreed = 0.0;
    let mut total_collected = 0.0;
    let mut total_pending_balance = 0.0;
    let mut total_estimated_cost = 0.0;

    for order in &data.orders {
        if !order.delivery_date.starts_with(month_key) || order.status == OrderStatus::Cancelled {
            continue;
        }
        total_orders += 1;
        let agreed = order.agreed_price.max(0.0);
        let deposit = order.deposit_amount.max(0.0).min(agreed);
        let cost = calculate_order_cost(order, data);

        total_agreed += agreed;
        total_estimated_cost += cost;

        if order.status == OrderStatus::Delivered {
            delivered_count += 1;
            total_collected += agreed;
        } else {
            active_count += 1;
            total_collected += deposit;
            total_pending_balance += (agreed - deposit).max(0.0);
        }
    }

    let estimated_net_profit = total_agreed - total_estimated_cost;

    MonthlyOrdersSummary {
        month_key: month_key.to_string(),
        total_orders,
        delivered_count,
        active_count,
        total_agreed,
        total_collected,
        total_pending_balance,
        total_estimated_cost,
        estimated_net_profit,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{OrderItem, OrderPackagingItem};
    use crate::storage::default_seed_data;

    #[test]
    fn shopping_list_expands_sub_recipes_and_sums_order_packaging() {
        let mut data = default_seed_data();
        data.orders.push(Order {
            id: "o-1".into(),
            customer_name: "Sofía".into(),
            delivery_date: "2026-12-22".into(),
            delivery_time: "17:00".into(),
            status: OrderStatus::DepositPaid,
            items: vec![OrderItem {
                id: "oi-1".into(),
                recipe_id: "r-galletitas".into(),
                recipe_name: "Galletitas Corazón de Vainilla".into(),
                scale_factor: 2.0,
                portions_label: "24 galletitas".into(),
                estimated_cost: 0.0,
                suggested_price: 0.0,
            }],
            packaging: vec![OrderPackagingItem {
                id: "op-1".into(),
                name: "Caja pastelería con visor".into(),
                pantry_item_id: Some("p-caja".into()),
                unit_cost: 950.0,
                quantity: 1.0,
            }],
            agreed_price: 30000.0,
            deposit_amount: 15000.0,
            notes: "".into(),
            created_at: "2026-12-20".into(),
            updated_at: "2026-12-20".into(),
        });

        let summary = build_shopping_list(&["o-1".to_string()], &data);
        assert_eq!(summary.orders_count, 1);

        // Galletitas (scale 2): 300g manteca + Buttercream 300g (= 300/500 * 200g = 120g manteca) => 420g manteca!
        let manteca = summary.items.iter().find(|i| i.key == "pantry:p-manteca").unwrap();
        assert!((manteca.total_quantity - 420.0).abs() < 0.01);
        assert_eq!(manteca.package_hint.as_deref(), Some("≈ 3 paquetes de 200 g"));

        // Caja: 2 from recipe packaging (1 * scale 2) + 1 extra order packaging = 3 cajas
        let caja = summary.items.iter().find(|i| i.key == "pantry:p-caja").unwrap();
        assert!((caja.total_quantity - 3.0).abs() < 0.01);
    }

    #[test]
    fn monthly_summary_tracks_deposits_pending_and_delivered_profit() {
        let mut data = default_seed_data();
        data.orders.push(Order {
            id: "o-1".into(),
            customer_name: "Camila".into(),
            delivery_date: "2026-12-22".into(),
            delivery_time: "".into(),
            status: OrderStatus::DepositPaid,
            items: vec![OrderItem {
                id: "oi-1".into(),
                recipe_id: "r-galletitas".into(),
                recipe_name: "Galletitas".into(),
                scale_factor: 1.0,
                portions_label: "12 galletitas".into(),
                estimated_cost: 0.0,
                suggested_price: 0.0,
            }],
            packaging: vec![],
            agreed_price: 20000.0,
            deposit_amount: 10000.0,
            notes: "".into(),
            created_at: "2026-12-20".into(),
            updated_at: "2026-12-20".into(),
        });
        data.orders.push(Order {
            id: "o-2".into(),
            customer_name: "Lucía".into(),
            delivery_date: "2026-12-24".into(),
            delivery_time: "".into(),
            status: OrderStatus::Delivered,
            items: vec![OrderItem {
                id: "oi-2".into(),
                recipe_id: "r-galletitas".into(),
                recipe_name: "Galletitas".into(),
                scale_factor: 1.0,
                portions_label: "12 galletitas".into(),
                estimated_cost: 0.0,
                suggested_price: 0.0,
            }],
            packaging: vec![],
            agreed_price: 20000.0,
            deposit_amount: 10000.0,
            notes: "".into(),
            created_at: "2026-12-20".into(),
            updated_at: "2026-12-20".into(),
        });

        let m = summarize_orders_for_month("2026-12", &data);
        assert_eq!(m.total_orders, 2);
        assert_eq!(m.delivered_count, 1);
        assert_eq!(m.active_count, 1);
        assert!((m.total_agreed - 40000.0).abs() < 0.01);
        assert!((m.total_collected - 30000.0).abs() < 0.01);
        assert!((m.total_pending_balance - 10000.0).abs() < 0.01);
        assert!(m.total_estimated_cost > 0.0);
        assert!((m.estimated_net_profit - (40000.0 - m.total_estimated_cost)).abs() < 0.01);
    }
}
