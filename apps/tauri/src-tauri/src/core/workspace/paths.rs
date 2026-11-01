use serde_json::Value;
use std::path::Path;

/// Rewrites an absolute path inside the vault as a forward-slash virtual path.
pub fn normalize_workspace_path(vault_path: &Path, value: &mut String) {
    let path = Path::new(value.as_str());
    if path.is_absolute() {
        if let Ok(rel) = path.strip_prefix(vault_path) {
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            *value = rel_str.trim_start_matches('/').to_string();
        }
    }
}

/// Recursively normalizes string paths inside workspace JSON to be vault-relative
/// with forward slashes if they are absolute paths within `vault_path`.
pub fn normalize_workspace_paths(vault_path: &Path, value: &mut Value) {
    match value {
        Value::String(value) => normalize_workspace_path(vault_path, value),
        Value::Array(arr) => {
            for item in arr {
                normalize_workspace_paths(vault_path, item);
            }
        }
        Value::Object(map) => {
            for value in map.values_mut() {
                normalize_workspace_paths(vault_path, value);
            }
        }
        _ => {}
    }
}
