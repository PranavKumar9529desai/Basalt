//! Pure-Rust structured note mutator.
//!
//! [`NoteMutationBatch`] scans a note's source text once into a logical
//! overlay (frontmatter entries + virtual frontmatter creation, inline-field
//! spans, parsed task lines), applies ordered mutation requests cumulatively,
//! records per-mutation outcomes / undo payloads, evaluates task-row
//! `expected_line` guards against the pre-batch snapshot, and materializes the
//! final text in one byte-patch pass. No filesystem I/O, database, or search
//! dependencies live here.

mod batch;
mod body;
mod frontmatter;
mod inline;
mod task;
mod types;

pub use batch::{
    mutate_file_row_property, mutate_frontmatter_property, mutate_row_property,
    mutate_row_property_guarded, mutate_row_property_request, AppliedMutation, NoteMutationBatch,
    NoteMutationBatchResult, NoteMutationOutcome,
};
pub use types::parse_row_id;
pub use types::{
    resolve_mutable_property_key, MutationSkipCode, MutatorError, NotePropertyEdit,
    PropertyMutationOp, PropertyTarget, PropertyUndoPayload, RowPropertyRequest,
    TASK_INTERNAL_KEYS,
};

#[cfg(test)]
mod tests;
