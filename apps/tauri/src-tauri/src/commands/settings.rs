use crate::config::{load_config, save_config};

#[tauri::command]
pub fn set_setting(key: String, value: serde_json::Value, app: tauri::AppHandle) {
    let mut config = load_config(&app);
    config.settings.insert(key, value);
    save_config(&app, &config);
}
