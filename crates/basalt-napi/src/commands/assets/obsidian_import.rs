//! Obsidian *Attachment Management* plugin import: read its `data.json` once at
//! vault open and translate it into native settings. The JSON shape knowledge
//! lives in `basalt_vault::attachment::translate`; this file only does IO.

use std::path::Path;

use basalt_vault::attachment::{translate, PLUGIN_DATA_PATH};

use crate::app_state::AppState;

/// Import the plugin config for `vault_root` into the global settings map.
/// Silently does nothing when the plugin is absent, its config is unreadable,
/// or it carries nothing translatable.
pub(crate) fn import_attachment_management(state: &AppState, vault_root: &Path) {
    let path = vault_root.join(PLUGIN_DATA_PATH);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(err)
            if matches!(
                err.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::InvalidData
            ) =>
        {
            return;
        }
        Err(err) => {
            eprintln!("[attachments] import skipped: {err}");
            return;
        }
    };
    let Ok(raw) = serde_json::from_str::<serde_json::Value>(&text) else {
        return;
    };
    let (pairs, skips) = translate(&raw);
    for skip in &skips {
        eprintln!("[attachments] import skipped {skip:?}");
    }
    let Some(pairs) = pairs else {
        return;
    };

    {
        let config = state.config.read();
        if config.settings.contains_key("attachmentPathTemplate")
            || config.settings.contains_key("attachmentNameTemplate")
        {
            return;
        }
    }
    if let Err(error) = crate::config::update_config(state, |config| {
        for (key, value) in pairs {
            config.settings.insert(key, value);
        }
    }) {
        eprintln!("[attachments] failed to persist imported settings: {error}");
    }
}
