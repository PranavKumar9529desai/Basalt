use crate::types::ObsidianFiles;

pub const MAX_FILE_BYTES: usize = 1024 * 1024;
pub const OBSIDIAN_FILES: &[&str] = &[
    "app.json",
    "appearance.json",
    "daily-notes.json",
    "templates.json",
    "core-plugins.json",
    "community-plugins.json",
    "hotkeys.json",
    "graph.json",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileError {
    TooLarge(String),
}

/// Add one bounded `.obsidian` file to the pure import input.
pub fn insert_file(
    files: &mut ObsidianFiles,
    name: &str,
    bytes: Vec<u8>,
) -> Result<(), FileError> {
    if !OBSIDIAN_FILES.contains(&name) {
        return Ok(());
    }
    if bytes.len() > MAX_FILE_BYTES {
        return Err(FileError::TooLarge(name.to_owned()));
    }
    files.files.insert(name.to_owned(), bytes);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_known_files_under_the_size_cap() {
        let mut files = ObsidianFiles::default();
        insert_file(&mut files, "app.json", b"{}".to_vec()).unwrap();
        insert_file(&mut files, "malicious.json", b"{}".to_vec()).unwrap();
        assert_eq!(files.files.len(), 1);
        assert!(matches!(
            insert_file(&mut files, "app.json", vec![0; MAX_FILE_BYTES + 1]),
            Err(FileError::TooLarge(name)) if name == "app.json"
        ));
    }
}
