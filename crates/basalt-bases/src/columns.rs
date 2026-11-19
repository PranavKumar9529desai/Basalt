//! Table column inference: the `file.name` anchor plus the case-insensitive
//! union of frontmatter keys across the result rows.

use std::collections::BTreeMap;

use basalt_parser::query::{Expr, FieldRef};
use basalt_types::TypedValue;

use crate::config::BaseConfig;

/// A rendered table column.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BaseColumn {
    /// Stable property id used as the cell key (`file.name`, `status`, …).
    pub id: String,
    /// Human-facing label, honoring `displayName` when configured.
    pub name: String,
    pub kind: ColumnKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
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
            TypedValue::Duration { .. } | TypedValue::Object { .. } | TypedValue::Null => Self::Other,
        }
    }
}

impl BaseColumn {
    /// The expression used to evaluate this column against a row.
    pub fn expr(&self) -> Expr {
        Expr::Field(FieldRef(
            self.id.split('.').map(str::to_string).collect(),
        ))
    }
}

/// Infer the ordered column set. `file.name` is always first; the rest are the
/// distinct frontmatter keys of the rows (case-insensitive, first spelling
/// wins). An explicit view `order` puts listed columns first in that order.
pub fn infer_columns<'a>(
    config: &BaseConfig,
    order: Option<&Vec<String>>,
    rows: impl Iterator<Item = &'a basalt_tables::PageRow>,
) -> Vec<BaseColumn> {
    // Lowercase key -> (first spelling seen, column kind placeholder).
    let mut keys: BTreeMap<String, String> = BTreeMap::new();
    for row in rows {
        for property in &row.frontmatter {
            keys
                .entry(property.key.to_ascii_lowercase())
                .or_insert_with(|| property.key.clone());
        }
    }

    let mut columns = vec![BaseColumn {
        id: "file.name".to_string(),
        name: config
            .display_name("file.name")
            .unwrap_or("File name")
            .to_string(),
        kind: ColumnKind::Text,
    }];
    for (lower, spelling) in keys {
        // `file.name` may also appear as a frontmatter key; never duplicate it.
        if lower == "file.name" {
            continue;
        }
        let name = config
            .display_name(&spelling)
            .or_else(|| config.display_name(&lower))
            .unwrap_or(&spelling)
            .to_string();
        columns.push(BaseColumn {
            id: spelling,
            name,
            kind: ColumnKind::Other,
        });
    }

    if let Some(order) = order {
        let mut ordered = Vec::with_capacity(columns.len());
        for id in order {
            if let Some(index) = columns.iter().position(|column| &column.id == id) {
                let column = columns.remove(index);
                ordered.push(column);
            }
        }
        ordered.extend(columns);
        columns = ordered;
    }
    columns
}
