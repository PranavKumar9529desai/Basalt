use basalt_types::FileResult;

/// A cached note candidate held in RAM for the Quick Switcher.
#[derive(Debug, Clone)]
pub struct Candidate {
    /// Canonical vault-relative path (e.g. "Fleeing/Code/Rust.md").
    pub path: String,
    /// Note title / stem (e.g. "Rust").
    pub title: String,
    /// Pre-lowercased title for zero-allocation case-insensitive matching.
    pub title_lower: String,
    /// Pre-lowercased path for path-aware search (e.g. "fleeing/code/rust.md").
    pub path_lower: String,
}

impl Candidate {
    pub fn new(path: String, title: String) -> Self {
        let title_lower = title.to_lowercase();
        let path_lower = path.to_lowercase();
        Self {
            path,
            title,
            title_lower,
            path_lower,
        }
    }
}

/// A candidate that has been scored with its match indices.
#[derive(Debug, Clone)]
pub struct ScoredMatch {
    pub path: String,
    pub title: String,
    pub score: u32,
    pub indices: Vec<u32>,
}

impl ScoredMatch {
    pub fn into_file_result(self) -> FileResult {
        FileResult {
            path: self.path,
            title: self.title,
            score: self.score,
            indices: self.indices,
        }
    }
}
