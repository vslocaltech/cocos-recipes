pub mod commands;
pub mod cost_engine;
pub mod importer;
pub mod models;
pub mod storage;

use tauri::Manager;

use crate::storage::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("cocos_recipes"));
            app.manage(AppState::new(app_data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_data,
            commands::save_settings,
            commands::upsert_pantry_item,
            commands::delete_pantry_item,
            commands::upsert_recipe,
            commands::delete_recipe,
            commands::duplicate_recipe,
            commands::calculate_recipe,
            commands::calculate_draft_recipe,
            commands::export_backup_json,
            commands::import_backup_json,
            commands::reset_sample_data,
            commands::import_recipe_text,
            commands::import_recipe_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running coco´s recipes");
}
