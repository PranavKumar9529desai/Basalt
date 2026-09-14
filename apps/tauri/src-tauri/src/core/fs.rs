//! File-writing primitives shared by write commands.

use std::path::Path;

use std::io::Write;
use tempfile::NamedTempFile;

/// Atomically write content to disk via a temporary file in the same
/// directory, preventing file corruption or partial writes.
pub fn atomic_write_file(path: &Path, content: &str) -> std::io::Result<()> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    if !parent.exists() {
        std::fs::create_dir_all(parent)?;
    }

    let mut temp = NamedTempFile::new_in(parent)?;
    temp.write_all(content.as_bytes())?;
    temp.flush()?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}
