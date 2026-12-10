//! Rendered column types. Which properties exist, in what order, and how
//! a persisted column order resolves is the property catalog's job
//! (`catalog.rs`); this module only defines the column shape.

use basalt_parser::query::{Expr, FieldRef};
use basalt_types::TypedValue;

/// A rendered table column.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
pub struct BaseColumn {
    /// Stable property id used as the cell key (`file.name`, `status`, …).
    pub id: String,
    /// Human-facing label, honoring `displayName` when configured.
    pub name: String,
    pub kind: ColumnKind,
    /// Catalog editability: whether cell editors may mutate this property.
    pub editable: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
pub enum ColumnKind {
    Text,
    Number,
    Date,
    Bool,
    Link,
    List,
    Other,
}

impl ColumnKind {
    pub fn of(value: &TypedValue) -> Self {
        match value {
            TypedValue::Text { .. } => Self::Text,
            TypedValue::Number { .. } => Self::Number,
            TypedValue::Date { .. } | TypedValue::DateTime { .. } => Self::Date,
            TypedValue::Checkbox { .. } => Self::Bool,
            TypedValue::Link { .. } => Self::Link,
            TypedValue::List { .. } => Self::List,
            TypedValue::Duration { .. } | TypedValue::Object { .. } | TypedValue::Null => {
                Self::Other
            }
        }
    }
}

impl BaseColumn {
    /// The expression used to evaluate this column against a row.
    pub fn expr(&self) -> Expr {
        Expr::Field(FieldRef(self.id.split('.').map(str::to_string).collect()))
    }
}
