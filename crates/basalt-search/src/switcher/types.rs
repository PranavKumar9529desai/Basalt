/// A borrowed candidate view over the suggest index arena.
///
/// The unified `SuggestIndex` owns all strings in one flat byte arena; scoring
/// borrows these four slices per entry instead of allocating per-note
/// `String`/`Candidate` clones on every keystroke.
#[derive(Debug, Clone, Copy)]
pub struct Candidate<'a> {
    /// Canonical vault-relative path (e.g. "Fleeing/Code/Rust.md").
    pub path: &'a str,
    /// Note title / stem (e.g. "Rust").
    pub title: &'a str,
    /// Pre-lowercased title for zero-allocation case-insensitive matching.
    pub title_lower: &'a str,
    /// Pre-lowercased path for path-aware search (e.g. "fleeing/code/rust.md").
    pub path_lower: &'a str,
}

impl<'a> Candidate<'a> {
    pub fn new(path: &'a str, title: &'a str, title_lower: &'a str, path_lower: &'a str) -> Self {
        Self {
            path,
            title,
            title_lower,
            path_lower,
        }
    }
}
