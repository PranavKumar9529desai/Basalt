//! Cross-platform vault directory operations: default parent, name
//! validation, parent resolution, folder creation.
//!
//! Moved out of `platform/` — this is business logic with no OS-specific
//! code (it goes through `basalt_types::path_utils`), so it belongs with
//! the app core, not behind the platform seam.
use std::path::PathBuf;

use crate::tauri::{AppHandle, Manager};

use crate::error::AppError;

/// Returns the system default parent directory for new vaults.
/// Uses dunce/basalt_types path simplification so Windows paths do not get unexpected `\\?\` verbatim prefixes.
pub fn get_default_vault_parent(app: &AppHandle) -> Option<String> {
    let raw = app
        .path()
        .document_dir()
        .ok()
        .or_else(|| app.path().home_dir().ok())?;
    let simplified = basalt_types::path_utils::simplified(&raw);
    Some(simplified.to_string_lossy().to_string())
}

/// Validates a vault folder name against cross-platform filesystem constraints.
/// Enforces rules across Windows (FAT/NTFS, DOS device names), macOS (HFS+/APFS), and Linux (ext4/btrfs).
pub fn validate_vault_name(name: &str) -> Result<(), &'static str> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Vault name cannot be empty");
    }
    if trimmed.len() > 255 {
        return Err("Vault name is too long (maximum 255 characters)");
    }
    // Prohibit cross-platform forbidden filename characters:
    // Path separators: / and \
    // Windows/FAT/NTFS forbidden: : * ? " < > |
    // Control characters (0..=31)
    for c in trimmed.chars() {
        if matches!(
            c,
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'..='\x1f'
        ) {
            return Err("Vault name contains invalid characters (/, \\, :, *, ?, \", <, >, |)");
        }
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err("Vault name cannot contain relative path segments (..)");
    }
    // Windows forbids trailing dot and trailing space
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err("Vault name cannot end with a dot or space");
    }
    // Windows reserved device names (CON, PRN, AUX, NUL, COM1..9, LPT1..9)
    let stem = trimmed
        .split('.')
        .next()
        .unwrap_or(trimmed)
        .to_ascii_uppercase();
    const RESERVED_NAMES: &[&str] = &[
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if RESERVED_NAMES.contains(&stem.as_str()) {
        return Err(
            "Vault name cannot use a reserved system device name (e.g. CON, PRN, AUX, NUL)",
        );
    }
    Ok(())
}

/// Resolves a user-provided parent directory across platforms.
/// Handles shell tilde expansion (`~` or `~/...` on Unix/macOS/Windows) and canonicalizes
/// while avoiding Windows UNC verbatim prefix issues.
pub fn resolve_parent_path(parent_path: &str, app: &AppHandle) -> Result<PathBuf, AppError> {
    let trimmed = parent_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(
            "Parent location cannot be empty".to_string(),
        ));
    }

    // Expand ~ / ~/ on Unix and Windows if entered by user
    let expanded: PathBuf = if trimmed == "~" {
        app.path()
            .home_dir()
            .map_err(|e| AppError::Io(format!("Failed to resolve home directory: {e}")))?
    } else if let Some(sub) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        let home = app
            .path()
            .home_dir()
            .map_err(|e| AppError::Io(format!("Failed to resolve home directory: {e}")))?;
        home.join(sub)
    } else {
        PathBuf::from(trimmed)
    };

    let sanitized = basalt_types::path_utils::sanitize_path_for_fs(&expanded.to_string_lossy());
    let canonical = basalt_types::path_utils::canonicalize(sanitized)
        .map_err(|e| AppError::Validation(format!("Invalid parent location '{trimmed}': {e}")))?;

    if !canonical.is_dir() {
        return Err(AppError::Validation(
            "Selected parent location is not a directory".to_string(),
        ));
    }

    Ok(canonical)
}

/// Creates a new vault folder on disk with an initial starter note, returning the canonical vault path.
pub fn create_vault_folder(
    parent_path: &str,
    name: &str,
    app: &AppHandle,
) -> Result<PathBuf, AppError> {
    validate_vault_name(name).map_err(|msg| AppError::Validation(msg.to_string()))?;
    let clean_name = name.trim();

    let parent_root = resolve_parent_path(parent_path, app)?;
    let vault_dir = parent_root.join(clean_name);

    if vault_dir.exists() {
        return Err(AppError::Validation(format!(
            "A folder named '{clean_name}' already exists at this location"
        )));
    }

    std::fs::create_dir_all(&vault_dir)
        .map_err(|e| AppError::Io(format!("Failed to create vault folder '{clean_name}': {e}")))?;

    // Create an initial starter note so the vault is ready to use immediately
    let welcome_path = vault_dir.join("Welcome.md");
    let welcome_content = "# Welcome to Basalt\n\nYour new vault has been created and is ready to use.\n\n- **Fast & Local**: Your notes are plain Markdown files stored on your disk.\n- **Links**: Connect notes using `[[Wikilinks]]`.\n- **Search**: Press `Ctrl+O` (or `Cmd+O` on macOS) to quickly find and jump between notes.\n";
    let _ = std::fs::write(&welcome_path, welcome_content);

    let canonical = basalt_types::path_utils::canonicalize(&vault_dir).unwrap_or(vault_dir);
    Ok(canonical)
}
