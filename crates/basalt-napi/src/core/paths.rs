use std::path::PathBuf;

/// Mirrors `$XDG_DATA_HOME/<APP_IDENTIFIER>` on Linux and platform equivalents.
pub fn app_data_dir() -> Result<PathBuf, String> {
    dirs::data_dir()
        .map(|d| d.join(crate::core::config::APP_IDENTIFIER))
        .ok_or_else(|| "no data dir".to_string())
}

pub fn app_cache_dir() -> Result<PathBuf, String> {
    dirs::cache_dir()
        .map(|d| d.join("basalt"))
        .ok_or_else(|| "no cache dir".to_string())
}

pub fn home_dir() -> Result<PathBuf, String> {
    dirs::home_dir().ok_or_else(|| "no home dir".to_string())
}

pub fn document_dir() -> Result<PathBuf, String> {
    dirs::document_dir().ok_or_else(|| "no doc dir".to_string())
}
