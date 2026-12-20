//! Canonical Base property mutator.
//!
//! Thin compatibility surface over [`basalt_mutate::NoteMutationBatch`]: the
//! single-scan logical overlay, frontmatter / inline-field / task-line routing,
//! stale-row guards, skip codes and key-scoped undo payloads all live in
//! `basalt-mutate`. The historical `basalt-bases` public names stay re-exported
//! here so `basalt-napi` keeps compiling unchanged.

#[cfg(test)]
use basalt_types::TypedValue;

pub use basalt_mutate::{
    mutate_file_row_property, mutate_frontmatter_property, mutate_row_property,
    mutate_row_property_guarded, mutate_row_property_request, parse_row_id,
    resolve_mutable_property_key, MutatorError, NotePropertyEdit, PropertyMutationOp,
    PropertyTarget, PropertyUndoPayload, RowPropertyRequest, TASK_INTERNAL_KEYS,
};

#[cfg(test)]
mod tests;
