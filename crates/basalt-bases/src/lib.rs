//! Obsidian Bases (`.base`) engine.
//!
//! One job per module:
//! - [`config`] parses the YAML document, preserves unknown keys and order, and
//!   exposes the typed view shape the query needs.
//! - [`filter`] lowers a filter tree into the existing DQL [`basalt_parser`]
//!   expression AST; there is no second expression language.
//! - [`formula`] lowers and evaluates `.base` formulas in dependency order,
//!   exposing results as `formula.<name>` to every other stage.
//! - [`query`] builds full vault rows, evaluates, sorts, pages, and projects the
//!   table in Rust so the renderer receives one page.
//! - [`groups`] implements single-level grouping (property, direction, order).
//!
//! A `.base` file is a vault asset, not a note: it never enters the graph or the
//! search index. It only gains a workbench surface through the frontend leaf
//! registry.

mod catalog;
mod columns;
mod config;
mod filter;
mod formula;
mod groups;
mod mutator;
mod new_item;
mod query;
mod summaries;

pub use catalog::{
    build_catalog, default_order, identity_property, is_source_compatible, resolve_order,
    seed_order, transition_view_for_source, PropertyDescriptor, PropertyGroup, PropertyOrigin,
};
pub use columns::{BaseColumn, ColumnKind};
pub use config::{
    de_canonicalize, BaseConfig, BaseConfigError, BaseConfigPatch, BaseGroupBy, BaseSort,
    BaseSource, BaseViewConfig, PatchValue, SortDirection, BASE_FORMAT_VERSION,
};
pub use filter::{lower_expression, lower_filter, FilterError};
pub use formula::{FormulaError, FormulaSet};
pub use groups::BaseGroup;
pub use mutator::{
    mutate_file_row_property, mutate_frontmatter_property, mutate_row_property,
    mutate_row_property_guarded, mutate_row_property_request, parse_row_id,
    resolve_mutable_property_key, MutatorError, NotePropertyEdit, PropertyMutationOp,
    PropertyTarget, PropertyUndoPayload, RowPropertyRequest,
};
pub use new_item::{derive_new_item, frontmatter_yaml, plan_matches, NewItemPlan};
pub use query::{
    is_supported_view_type, run_base, run_base_window, run_base_with_search, BaseError,
    BaseQuerySession, BaseResult, BaseRow, BaseRowError, BaseViewState, DEFAULT_PAGE_LIMIT,
    MAX_PAGE_LIMIT,
};
