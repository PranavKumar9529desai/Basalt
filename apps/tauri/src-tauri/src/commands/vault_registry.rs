use crate::config::{self, VaultRegistryEntry};

#[tauri::command]
pub fn list_vaults(app: tauri::AppHandle) -> Vec<VaultRegistryEntry> {
    config::load_config(&app).vaults
}

#[tauri::command]
pub fn remove_vault(id: String, app: tauri::AppHandle) -> bool {
    config::remove_vault_entry(&app, &id)
}
