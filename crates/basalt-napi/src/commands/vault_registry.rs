use crate::app_state::AppState;
use crate::config::{self, VaultRegistryEntry};

pub fn list_vaults(state: &AppState) -> Vec<VaultRegistryEntry> {
    state.config.read().vaults.clone()
}

pub fn remove_vault(id: String, state: &AppState) -> bool {
    let removed = config::remove_vault_entry(&id);
    if removed {
        state.config.write().vaults.retain(|v| v.id != id);
    }
    removed
}
