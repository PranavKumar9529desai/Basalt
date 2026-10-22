/// A structural-parse failure. Callers decide soft-fail policy: the routing
/// layer treats any error as "not a confident board" and opens the note as
/// markdown (ADR-042 §2.7).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KanbanError {
    /// File starts with `---` but never closes it.
    UnterminatedFrontmatter,
    /// A lane heading appears after the `## Archive` section — the board
    /// layout is not the plugin's canonical order, so we refuse to guess and
    /// hand the note back as markdown.
    ContentAfterArchive,
}

impl std::fmt::Display for KanbanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UnterminatedFrontmatter => write!(f, "unterminated frontmatter"),
            Self::ContentAfterArchive => write!(f, "content after archive section"),
        }
    }
}

impl std::error::Error for KanbanError {}

pub type KanbanResult<T> = Result<T, KanbanError>;
