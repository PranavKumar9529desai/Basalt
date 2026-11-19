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

mod columns;
mod config;
mod filter;
mod formula;
mod groups;
mod query;
mod summaries;

pub use columns::{BaseColumn, ColumnKind};
pub use config::{
    de_canonicalize, BaseConfig, BaseConfigError, BaseGroupBy, BaseSort, BaseViewConfig,
    SortDirection, BASE_FORMAT_VERSION,
};
pub use filter::{lower_expression, lower_filter, FilterError};
pub use formula::{FormulaError, FormulaSet};
pub use groups::BaseGroup;
pub use query::{
    run_base, BaseError, BaseResult, BaseRow, BaseRowError, DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT,
};
