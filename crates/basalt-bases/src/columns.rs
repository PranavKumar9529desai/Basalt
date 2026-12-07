//! Table column inference: the `file.name` anchor plus the case-insensitive
//! union of frontmatter keys across the result rows.

use basalt_parser::query::{Expr, FieldRef};
use basalt_types::TypedValue;

use crate::config::BaseConfig;

/// A rendered table column.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, ts_rs::TS)]
pub struct BaseColumn {
    /// Stable property id used as the cell key (`file.name`, `status`, …).
    pub id: String,
    /// Human-facing label, honoring `displayName` when configured.
    pub name: String,
    pub kind: ColumnKind,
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

/// Built-in `file.*` properties the expression engine resolves, with their
/// stable kinds. They must be exposed as available columns: otherwise a view
/// can never add a creation-date column, even though `file.ctime` evaluates
/// fine, because column inference only sees frontmatter keys.
pub const FILE_PROPERTIES: &[(&str, ColumnKind)] = &[
    ("file.file", ColumnKind::Other),
    ("file.name", ColumnKind::Text),
    ("file.basename", ColumnKind::Text),
    ("file.fullname", ColumnKind::Text),
    ("file.path", ColumnKind::Text),
    ("file.folder", ColumnKind::Text),
    ("file.ext", ColumnKind::Text),
    ("file.link", ColumnKind::Link),
    ("file.size", ColumnKind::Number),
    ("file.ctime", ColumnKind::Date),
    ("file.mtime", ColumnKind::Date),
    ("file.cday", ColumnKind::Date),
    ("file.mday", ColumnKind::Date),
    ("file.tags", ColumnKind::List),
    ("file.links", ColumnKind::List),
    ("file.backlinks", ColumnKind::List),
    ("file.embeds", ColumnKind::List),
];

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

/// Infer the displayed columns and the full property list.
///
/// Obsidian shows only the view's `order` (default: `file.name`); the other
/// frontmatter keys are *available* properties offered by the Properties menu,
/// not rendered columns. Returning both keeps that distinction honest.
pub fn infer_columns<'a>(
    config: &BaseConfig,
    order: Option<&Vec<String>>,
    rows: impl Iterator<Item = &'a basalt_tables::PageRow>,
) -> (Vec<BaseColumn>, Vec<String>) {
    // Obsidian orders the inferred columns by first encounter across the
    // result rows (`file.name` first), never alphabetically. Lowercase key ->
    // first spelling seen.
    let mut spellings: Vec<String> = Vec::new();
    let mut seen: std::collections::HashMap<String, ()> = std::collections::HashMap::new();
    for row in rows {
        for property in &row.frontmatter {
            let lower = property.key.to_ascii_lowercase();
            if seen.insert(lower, ()).is_none() {
                spellings.push(property.key.clone());
            }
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
    for spelling in spellings {
        // `file.name` may also appear as a frontmatter key; never duplicate it.
        if spelling.eq_ignore_ascii_case("file.name") {
            continue;
        }
        let lower = spelling.to_ascii_lowercase();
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

    // File properties are available to every row, including notes with no
    // frontmatter. Skip `file.name`, which is already the anchor column.
    for (id, kind) in FILE_PROPERTIES {
        if *id == "file.name" {
            continue;
        }
        columns.push(BaseColumn {
            id: (*id).to_string(),
            name: config.display_name(id).unwrap_or(id).to_string(),
            kind: *kind,
        });
    }

    let all_properties: Vec<String> = columns.iter().map(|column| column.id.clone()).collect();
    apply_order(&mut columns, order);
    (columns, all_properties)
}

/// Put listed columns first in view order, keeping the default `file.name`
/// anchor when the view has no explicit order.
pub fn apply_order(columns: &mut Vec<BaseColumn>, order: Option<&Vec<String>>) {
    match order {
        Some(order) if !order.is_empty() => {
            let mut ordered = Vec::with_capacity(order.len());
            for id in order {
                if let Some(index) = columns.iter().position(|column| &column.id == id) {
                    ordered.push(columns.remove(index));
                }
            }
            *columns = ordered;
        }
        _ => {
            columns.truncate(1);
        }
    }
}
