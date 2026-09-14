/// A structural-parse failure. Callers decide soft-fail policy: the routing
/// layer treats any error as "not a confident board" and opens the note as
/// markdown (ADR-050 §2.7).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KanbanError {
    /// File starts with `---` but never closes it.
    UnterminatedFrontmatter,
    /// A lane heading appears after the `## Archive` section — the board
    /// layout is not the plugin's canonical order, so we refuse to guess and
    /// hand the note back as markdown.
    ContentAfterArchive,
}

pub type KanbanResult<T> = Result<T, KanbanError>;
