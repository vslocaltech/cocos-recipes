use tauri::State;
use uuid::Uuid;

use crate::cost_engine::calculate_recipe_breakdown;
use crate::importer::{import_recipe_from_url, parse_recipe_text, ImportedRecipePreview};
use crate::models::{
    AppData, AppSettings, ManualShoppingItem, MonthlyOrdersSummary, Order, OrderStatus, PantryItem,
    Recipe, RecipeCostBreakdown, ShoppingListSummary,
};
use crate::orders_engine::{build_shopping_list, summarize_orders_for_month};
use crate::storage::{default_seed_data, parse_and_validate_backup, save_atomic, AppState};

#[tauri::command]
pub fn get_app_data(state: State<'_, AppState>) -> Result<AppData, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    Ok(data.clone())
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, settings: AppSettings) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    data.settings = settings;
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn upsert_pantry_item(state: State<'_, AppState>, mut item: PantryItem) -> Result<AppData, String> {
    if item.name.trim().is_empty() {
        return Err("El ingrediente necesita un nombre.".into());
    }
    if item.id.trim().is_empty() {
        item.id = Uuid::new_v4().to_string();
    }
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    if let Some(existing) = data.pantry.iter_mut().find(|p| p.id == item.id) {
        *existing = item;
    } else {
        data.pantry.push(item);
    }
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn delete_pantry_item(state: State<'_, AppState>, id: String) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    data.pantry.retain(|p| p.id != id);
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn upsert_recipe(state: State<'_, AppState>, mut recipe: Recipe) -> Result<AppData, String> {
    if recipe.name.trim().is_empty() {
        return Err("La receta necesita un nombre.".into());
    }
    if recipe.id.trim().is_empty() {
        recipe.id = Uuid::new_v4().to_string();
    }
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    if let Some(existing) = data.recipes.iter_mut().find(|r| r.id == recipe.id) {
        *existing = recipe;
    } else {
        data.recipes.insert(0, recipe);
    }
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn delete_recipe(state: State<'_, AppState>, id: String) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    data.recipes.retain(|r| r.id != id);
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn duplicate_recipe(state: State<'_, AppState>, id: String) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    let Some(original) = data.recipes.iter().find(|r| r.id == id).cloned() else {
        return Err("Receta no encontrada.".into());
    };
    let mut copy = original;
    copy.id = Uuid::new_v4().to_string();
    copy.name = format!("{} (copia)", copy.name);
    copy.favorite = false;
    data.recipes.insert(0, copy);
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn calculate_recipe(
    state: State<'_, AppState>,
    recipe_id: String,
    scale_factor: f64,
) -> Result<RecipeCostBreakdown, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    let Some(recipe) = data.recipes.iter().find(|r| r.id == recipe_id) else {
        return Err("Receta no encontrada.".into());
    };
    Ok(calculate_recipe_breakdown(recipe, scale_factor, &data))
}

#[tauri::command]
pub fn calculate_draft_recipe(
    state: State<'_, AppState>,
    recipe: Recipe,
    scale_factor: f64,
) -> Result<RecipeCostBreakdown, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    Ok(calculate_recipe_breakdown(&recipe, scale_factor, &data))
}

#[tauri::command]
pub fn export_backup_json(state: State<'_, AppState>) -> Result<String, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    serde_json::to_string_pretty(&*data)
        .map_err(|e| format!("Error al exportar copia de seguridad: {e}"))
}

#[tauri::command]
pub fn import_backup_json(state: State<'_, AppState>, json: String) -> Result<AppData, String> {
    let imported = parse_and_validate_backup(&json)?;
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    *data = imported;
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn reset_sample_data(state: State<'_, AppState>) -> Result<AppData, String> {
    let fresh = default_seed_data();
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    *data = fresh;
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn import_recipe_text(
    state: State<'_, AppState>,
    raw_text: String,
) -> Result<ImportedRecipePreview, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    parse_recipe_text(&raw_text, &data)
}

#[tauri::command]
pub fn import_recipe_url(
    state: State<'_, AppState>,
    url: String,
) -> Result<ImportedRecipePreview, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?.clone();
    import_recipe_from_url(&url, &data)
}

#[tauri::command]
pub fn upsert_order(state: State<'_, AppState>, mut order: Order) -> Result<AppData, String> {
    if order.customer_name.trim().is_empty() {
        return Err("Indicá el nombre del cliente.".into());
    }
    if order.delivery_date.trim().is_empty() {
        return Err("Elegí la fecha de entrega.".into());
    }
    if order.id.trim().is_empty() {
        order.id = Uuid::new_v4().to_string();
    }
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    if let Some(existing) = data.orders.iter_mut().find(|o| o.id == order.id) {
        *existing = order;
    } else {
        data.orders.push(order);
    }
    data.orders.sort_by(|a, b| {
        a.delivery_date
            .cmp(&b.delivery_date)
            .then_with(|| a.delivery_time.cmp(&b.delivery_time))
    });
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn delete_order(state: State<'_, AppState>, id: String) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    data.orders.retain(|o| o.id != id);
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn update_order_status(
    state: State<'_, AppState>,
    id: String,
    status: OrderStatus,
) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    let Some(order) = data.orders.iter_mut().find(|o| o.id == id) else {
        return Err("Pedido no encontrado.".into());
    };
    order.status = status;
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn generate_shopping_list(
    state: State<'_, AppState>,
    order_ids: Vec<String>,
) -> Result<ShoppingListSummary, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    Ok(build_shopping_list(&order_ids, &data))
}

#[tauri::command]
pub fn get_monthly_orders_summary(
    state: State<'_, AppState>,
    month_key: String,
) -> Result<MonthlyOrdersSummary, String> {
    let data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    Ok(summarize_orders_for_month(&month_key, &data))
}

#[tauri::command]
pub fn toggle_shopping_item(state: State<'_, AppState>, key: String) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    if let Some(pos) = data.shopping_checked.iter().position(|k| k == &key) {
        data.shopping_checked.remove(pos);
    } else {
        data.shopping_checked.push(key);
    }
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn clear_shopping_checks(state: State<'_, AppState>) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    data.shopping_checked.clear();
    for item in &mut data.manual_shopping {
        item.checked = false;
    }
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn upsert_pantry_items_batch(
    state: State<'_, AppState>,
    items: Vec<PantryItem>,
) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    for mut item in items {
        if item.name.trim().is_empty() {
            continue;
        }
        if item.id.trim().is_empty() {
            item.id = Uuid::new_v4().to_string();
        }
        if let Some(existing) = data.pantry.iter_mut().find(|p| p.id == item.id) {
            *existing = item;
        } else {
            data.pantry.push(item);
        }
    }
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn add_manual_shopping_item(
    state: State<'_, AppState>,
    name: String,
    note: Option<String>,
) -> Result<AppData, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Escribí qué querés agregar a la lista.".into());
    }
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    data.manual_shopping.push(ManualShoppingItem {
        id: Uuid::new_v4().to_string(),
        name: trimmed.to_string(),
        note: note.unwrap_or_default().trim().to_string(),
        checked: false,
    });
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn toggle_manual_shopping_item(
    state: State<'_, AppState>,
    id: String,
) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    if let Some(item) = data.manual_shopping.iter_mut().find(|x| x.id == id) {
        item.checked = !item.checked;
    }
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}

#[tauri::command]
pub fn delete_manual_shopping_item(
    state: State<'_, AppState>,
    id: String,
) -> Result<AppData, String> {
    let mut data = state.data.lock().map_err(|_| "Estado bloqueado.".to_string())?;
    data.manual_shopping.retain(|x| x.id != id);
    save_atomic(&state.file_path, &data)?;
    Ok(data.clone())
}
