//! Derive a new note's folder and frontmatter from a Base's filters.
//!
//! This is the Rust half of Obsidian's `uf` rule: properties implied by the
//! flattened filters are written into the new file so it immediately belongs
//! to the view. Negated rules are skipped because they cannot imply a value.

use std::collections::BTreeMap;

use basalt_parser::query::{CompareOp, Expr, Literal};
use basalt_tables::{eval_to_typed, EvalCtx, PageRow};
use basalt_types::TypedValue;
use serde_yaml_ng::Value as Yaml;

use crate::config::BaseConfig;
use crate::filter::{lower_expression, FilterError};

#[derive(Debug, Clone, Default, PartialEq)]
pub struct NewItemPlan {
    /// Folder implied by `file.inFolder` / `file.folder ==`, if any.
    pub folder: Option<String>,
    pub properties: BTreeMap<String, TypedValue>,
    /// True when a filter could not be lowered and the plan is partial.
    pub skipped: bool,
}

/// Derive the plan for `view_name` (or the first view).
pub fn derive_new_item(
    config: &BaseConfig,
    view_name: Option<&str>,
) -> Result<NewItemPlan, FilterError> {
    let view = match view_name {
        Some(name) => config
            .views()
            .iter()
            .find(|view| view.name == name)
            .ok_or_else(|| FilterError::Shape(format!("view not found: {name}")))?,
        None => config.views().first().ok_or_else(|| {
            FilterError::Shape("a base needs at least one view to create an item".into())
        })?,
    };
    let mut plan = NewItemPlan::default();
    if let Some(filters) = config.global_filters() {
        collect(filters, &mut plan);
    }
    if let Some(filters) = &view.filters {
        collect(filters, &mut plan);
    }
    Ok(plan)
}

fn collect(filter: &Yaml, plan: &mut NewItemPlan) {
    match filter {
        Yaml::String(source) => match lower_expression(source) {
            Ok(expr) => collect_expr(&expr, plan),
            Err(_) => plan.skipped = true,
        },
        Yaml::Mapping(mapping) => {
            for (key, value) in mapping {
                if key.as_str() != Some("not") {
                    if let Some(children) = value.as_sequence() {
                        for child in children {
                            collect(child, plan);
                        }
                    }
                }
            }
        }
        _ => plan.skipped = true,
    }
}

fn literal(expr: &Expr) -> Option<TypedValue> {
    match expr {
        Expr::Literal(literal) => Some(literal_value(literal)),
        _ => None,
    }
}

fn literal_value(literal: &Literal) -> TypedValue {
    let page = PageRow::default();
    let ctx = EvalCtx::Page(&page);
    eval_to_typed(&Expr::Literal(literal.clone()), &ctx)
}

fn collect_expr(expr: &Expr, plan: &mut NewItemPlan) {
    match expr {
        Expr::And(left, right) | Expr::Or(left, right) => {
            collect_expr(left, plan);
            collect_expr(right, plan);
        }
        Expr::Comparison { left, op, right } => collect_comparison(left, *op, right, plan),
        Expr::Func { name, args } => {
            let values: Vec<Option<TypedValue>> = args.iter().map(literal).collect();
            match name.as_str() {
                "hastag" => {
                    let tags: Vec<TypedValue> = values.into_iter().flatten().collect();
                    if !tags.is_empty() {
                        plan.properties.insert("tags".into(), TypedValue::List { items: tags });
                    }
                }
                "hasproperty" => {
                    if let Some(Some(TypedValue::Text { value })) = values.first() {
                        plan.properties.insert(value.clone(), TypedValue::Null);
                    }
                }
                "infolder" => {
                    if let Some(Some(TypedValue::Text { value })) = values.first() {
                        plan.folder = Some(value.clone());
                    }
                }
                _ => {}
            }
        }
        Expr::Not(inner) => {
            // A negated rule cannot imply a positive value.
            let _ = inner;
        }
        _ => {}
    }
}

fn collect_comparison(left: &Expr, op: CompareOp, right: &Expr, plan: &mut NewItemPlan) {
    let Expr::Field(path) = left else {
        return;
    };
    if path.0.first().is_some_and(|first| first == "file" || first == "formula") {
        if path.0.get(1).is_some_and(|part| part == "folder") {
            if matches!(op, CompareOp::Eq) {
                if let Some(TypedValue::Text { value }) = literal(right) {
                    plan.folder = Some(value);
                }
            }
        }
        return;
    }
    let property = path.0.join(".");
    if property.is_empty() {
        return;
    }
    if let Some(value) = literal(right) {
        plan.properties.insert(property, value);
    }
}

/// Would a note with these derived properties pass the view's filters? Used
/// to warn the user when `+ New` creates a file the view will not show.
pub fn plan_matches(
    config: &BaseConfig,
    view_name: Option<&str>,
    path: &str,
    properties: &BTreeMap<String, TypedValue>,
) -> Result<bool, FilterError> {
    let view = match view_name {
        Some(name) => config
            .views()
            .iter()
            .find(|view| view.name == name)
            .ok_or_else(|| FilterError::Shape(format!("view not found: {name}")))?,
        None => config.views().first().ok_or_else(|| {
            FilterError::Shape("a base needs at least one view to create an item".into())
        })?,
    };
    let expr = match (config.global_filters(), &view.filters) {
        (None, None) => return Ok(true),
        (Some(global), Some(local)) => Expr::And(
            Box::new(crate::filter::lower_filter(global)?),
            Box::new(crate::filter::lower_filter(local)?),
        ),
        (Some(global), None) => crate::filter::lower_filter(global)?,
        (None, Some(local)) => crate::filter::lower_filter(local)?,
    };
    let frontmatter = properties
        .iter()
        .map(|(key, value)| basalt_types::DecodedFrontmatterProperty {
            key_id: None,
            key: key.clone(),
            value: value.clone(),
        })
        .collect();
    let row = PageRow {
        path: path.to_string(),
        frontmatter,
        ..PageRow::default()
    };
    Ok(basalt_tables::eval_expr(&expr, &EvalCtx::Page(&row)))
}

/// Render derived properties as a YAML frontmatter block (without the `---`
/// delimiters). `TypedValue` is wire-tagged, so convert to plain scalars first.
pub fn frontmatter_yaml(properties: &BTreeMap<String, TypedValue>) -> Result<String, FilterError> {
    let mut mapping = serde_yaml_ng::Mapping::new();
    for (name, value) in properties {
        mapping.insert(Yaml::String(name.clone()), plain(value));
    }
    serde_yaml_ng::to_string(&Yaml::Mapping(mapping))
        .map_err(|error| FilterError::Shape(error.to_string()))
}

fn plain(value: &TypedValue) -> Yaml {
    match value {
        TypedValue::Text { value } => Yaml::String(value.clone()),
        TypedValue::Number { value } => Yaml::Number(serde_yaml_ng::Number::from(*value as i64)),
        TypedValue::Checkbox { value } => Yaml::Bool(*value),
        TypedValue::Date { value } | TypedValue::DateTime { value } => Yaml::String(value.clone()),
        TypedValue::Link { name, path } => {
            Yaml::String(if name.is_empty() {
                format!("[[{path}]]")
            } else {
                format!("[[{path}|{name}]]")
            })
        }
        TypedValue::List { items } => Yaml::Sequence(items.iter().map(plain).collect()),
        TypedValue::Object { value } => Yaml::Mapping(
            value
                .iter()
                .map(|(key, item)| (Yaml::String(key.clone()), plain(item)))
                .collect(),
        ),
        TypedValue::Duration { .. } | TypedValue::Null => Yaml::Null,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derives_properties_and_folder_from_filters() {
        let config = BaseConfig::parse(
            "views:\n  - name: T\n    type: table\n    filters:\n      and:\n        - 'status == \"done\"'\n        - 'file.hasProperty(\"priority\")'\n        - 'file.hasTag(\"work\")'\n        - 'file.inFolder(\"Projects\")'\n",
        )
        .unwrap();
        let plan = derive_new_item(&config, None).unwrap();
        assert_eq!(plan.folder.as_deref(), Some("Projects"));
        assert!(matches!(
            plan.properties.get("status"),
            Some(TypedValue::Text { value }) if value == "done"
        ));
        assert!(plan.properties.contains_key("priority"));
        assert!(plan.properties.contains_key("tags"));
    }

    #[test]
    fn negated_rules_do_not_imply_values() {
        let config = BaseConfig::parse(
            "views:\n  - name: T\n    type: table\n    filters:\n      not:\n        - 'status == \"done\"'\n",
        )
        .unwrap();
        let plan = derive_new_item(&config, None).unwrap();
        assert!(plan.properties.is_empty());
    }

    #[test]
    fn frontmatter_yaml_is_plain() {
        let mut properties = BTreeMap::new();
        properties.insert("status".to_string(), TypedValue::Text { value: "done".into() });
        let yaml = frontmatter_yaml(&properties).unwrap();
        assert_eq!(yaml, "status: done\n");
    }
}
