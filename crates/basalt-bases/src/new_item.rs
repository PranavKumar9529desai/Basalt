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

/// Derive the plan for `view_name` (or the first view) using the shared `uf` rule.
pub fn derive_new_item(
    config: &BaseConfig,
    view_name: Option<&str>,
) -> Result<NewItemPlan, FilterError> {
    derive_uf_plan(config, view_name)
}

/// Derive frontmatter defaults and target folder for drag-adoption into a Base
/// view (and optionally a target group property/value).
#[allow(dead_code)]
pub fn derive_adoption_plan(
    config: &BaseConfig,
    view_name: Option<&str>,
    group_property: Option<&str>,
    group_value: Option<TypedValue>,
) -> Result<NewItemPlan, FilterError> {
    let mut plan = derive_uf_plan(config, view_name)?;
    if let (Some(prop), Some(val)) = (group_property, group_value) {
        let key = crate::config::de_canonicalize(prop);
        if !key.is_empty() && !key.starts_with("file.") && !key.starts_with("formula.") {
            plan.properties.insert(key, val);
        }
    }
    Ok(plan)
}

/// Shared `uf` filter-derivation helper for `+ New` and drag-adoption.
pub fn derive_uf_plan(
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
                match key.as_str() {
                    Some("not") => {}
                    Some("or") => {
                        if let Some(children) = value.as_sequence() {
                            if children.len() == 1 {
                                collect(&children[0], plan);
                            } else if !children.is_empty() {
                                plan.skipped = true;
                            }
                        }
                    }
                    _ => {
                        if let Some(children) = value.as_sequence() {
                            for child in children {
                                collect(child, plan);
                            }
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
    let ctx = EvalCtx::page(&page);
    eval_to_typed(&Expr::Literal(literal.clone()), &ctx)
}

fn collect_expr(expr: &Expr, plan: &mut NewItemPlan) {
    match expr {
        Expr::And(left, right) => {
            collect_expr(left, plan);
            collect_expr(right, plan);
        }
        Expr::Or(_, _) => {
            plan.skipped = true;
        }
        Expr::Comparison { left, op, right } => collect_comparison(left, *op, right, plan),
        Expr::Func { name, args } => {
            let values: Vec<Option<TypedValue>> = args.iter().map(literal).collect();
            match name.as_str() {
                "hastag" => {
                    let tags: Vec<TypedValue> = values.into_iter().flatten().collect();
                    merge_list_items(plan, "tags", tags);
                }
                "hasproperty" => {
                    if let Some(Some(TypedValue::Text { value })) = values.first() {
                        plan.properties
                            .entry(value.to_string())
                            .or_insert(TypedValue::Null);
                    }
                }
                "infolder" => {
                    if let Some(Some(TypedValue::Text { value })) = values.first() {
                        plan.folder = Some(value.to_string());
                    }
                }
                "basecontains" | "contains" => {
                    if let (Some(Expr::Field(path)), Some(Some(val))) =
                        (args.first(), values.get(1))
                    {
                        let prop = path.0.join(".");
                        if prop == "file.tags" || prop == "tags" {
                            merge_list_items(plan, "tags", vec![val.clone()]);
                        } else if !prop.is_empty()
                            && !prop.starts_with("file.")
                            && !prop.starts_with("formula.")
                        {
                            merge_list_items(plan, &prop, vec![val.clone()]);
                        }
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

fn merge_list_items(plan: &mut NewItemPlan, key: &str, items: Vec<TypedValue>) {
    if items.is_empty() {
        return;
    }
    match plan.properties.get_mut(key) {
        Some(TypedValue::List { items: existing }) => {
            for item in items {
                if !existing.contains(&item) {
                    existing.push(item);
                }
            }
        }
        _ => {
            plan.properties
                .insert(key.to_string(), TypedValue::List { items });
        }
    }
}

fn collect_comparison(left: &Expr, op: CompareOp, right: &Expr, plan: &mut NewItemPlan) {
    if !matches!(op, CompareOp::Eq) {
        return;
    }
    let (path, value_expr) = match (left, right) {
        (Expr::Field(path), other) => (path, other),
        (other, Expr::Field(path)) => (path, other),
        _ => return,
    };
    if path
        .0
        .first()
        .is_some_and(|first| first == "file" || first == "formula")
    {
        if path.0.get(1).is_some_and(|part| part == "folder") {
            if let Some(TypedValue::Text { value }) = literal(value_expr) {
                plan.folder = Some(value.to_string());
            }
        }
        return;
    }
    let property = path.0.join(".");
    if property.is_empty() {
        return;
    }
    if let Some(value) = literal(value_expr) {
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
    Ok(basalt_tables::eval_expr(&expr, &EvalCtx::page(&row)))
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
        TypedValue::Text { value } => Yaml::String(value.to_string()),
        TypedValue::Number { value } => Yaml::Number(serde_yaml_ng::Number::from(*value as i64)),
        TypedValue::Checkbox { value } => Yaml::Bool(*value),
        TypedValue::Date { value } | TypedValue::DateTime { value } => Yaml::String(value.to_string()),
        TypedValue::Link { name, path } => Yaml::String(if name.is_empty() {
            format!("[[{path}]]")
        } else {
            format!("[[{path}|{name}]]")
        }),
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
        properties.insert(
            "status".to_string(),
            TypedValue::Text {
                value: "done".into(),
            },
        );
        let yaml = frontmatter_yaml(&properties).unwrap();
        assert_eq!(yaml, "status: done\n");
    }

    #[test]
    fn uf_only_derives_equality_merges_tags_and_supports_drag_adoption() {
        let config = BaseConfig::parse(
            "filters:\n  and:\n    - 'file.hasTag(\"work\")'\nviews:\n  - name: T\n    type: cards\n    filters:\n      and:\n        - 'status != \"archived\"'\n        - 'priority > 1'\n        - '\"active\" == state'\n        - 'file.hasTag(\"urgent\")'\n",
        )
        .unwrap();
        let plan = derive_new_item(&config, None).unwrap();
        assert!(!plan.properties.contains_key("status"));
        assert!(!plan.properties.contains_key("priority"));
        assert!(matches!(
            plan.properties.get("state"),
            Some(TypedValue::Text { value }) if value == "active"
        ));
        assert_eq!(
            plan.properties.get("tags"),
            Some(&TypedValue::List {
                items: vec![
                    TypedValue::Text {
                        value: "work".into()
                    },
                    TypedValue::Text {
                        value: "urgent".into()
                    },
                ]
            })
        );

        let adopted = derive_adoption_plan(
            &config,
            None,
            Some("bucket"),
            Some(TypedValue::Text {
                value: "today".into(),
            }),
        )
        .unwrap();
        assert!(matches!(
            adopted.properties.get("bucket"),
            Some(TypedValue::Text { value }) if value == "today"
        ));
        assert_eq!(adopted.properties.get("tags"), plan.properties.get("tags"));
    }
}
