use std::collections::HashSet;

use basalt_parser::query::{Expr, FieldRef};
use basalt_vault::Vault;

use crate::catalog::resolve_order;
use crate::config::BaseConfig;
use crate::filter::lower_expression;
use crate::formula::FormulaSet;

use super::eval::effective_sort_specs;

/// Frontmatter/file-field projection for a stateless Bases query. Rows decode
/// only the keys referenced by filters, formulas, sort, grouping, and output
/// columns; the catalog itself comes from the metadata-blob scan.
pub(crate) struct RowProjection {
    pub(crate) keys: HashSet<String>,
    pub(crate) ids: HashSet<u32>,
    pub(crate) needs_tags: bool,
    pub(crate) needs_links: bool,
    pub(crate) needs_stats: bool,
}

fn add_projection_field(
    parts: &[String],
    keys: &mut HashSet<String>,
    needs_tags: &mut bool,
    needs_links: &mut bool,
    needs_stats: &mut bool,
) -> bool {
    if parts.is_empty() {
        return false;
    }
    let mut index = 0;
    if parts[0] == "this" {
        if parts.len() == 1 {
            return false;
        }
        index = 1;
    }
    match parts[index].as_str() {
        "file" => {
            let Some(second) = parts.get(index + 1).map(String::as_str) else {
                return false;
            };
            match second {
                "tags" | "etags" => *needs_tags = true,
                "links" | "outlinks" => *needs_links = true,
                "embeds" | "size" | "mtime" | "ctime" | "mday" | "cday" => {
                    *needs_stats = true;
                }
                "day" => {
                    keys.insert("date".to_string());
                    keys.insert("day".to_string());
                }
                "frontmatter" => {
                    if index + 2 >= parts.len() {
                        return false;
                    }
                    keys.insert(parts[index + 2..].join("."));
                }
                "name" | "basename" | "fullname" | "path" | "folder" | "ext" | "link"
                | "backlinks" | "inlinks" | "lists" | "tasks" | "aliases" => {}
                _ => return false,
            }
        }
        "frontmatter" => {
            if index + 1 >= parts.len() {
                return false;
            }
            keys.insert(parts[index + 1..].join("."));
        }
        "tags" | "etags" => *needs_tags = true,
        "links" | "outlinks" => *needs_links = true,
        "formula" => {}
        "note" => {
            if index + 1 >= parts.len()
                || matches!(parts[index + 1].as_str(), "file" | "formula" | "note")
            {
                return false;
            }
            keys.insert(parts[index + 1..].join("."));
            if parts.len() > index + 2 {
                keys.insert(parts[index + 1].clone());
            }
        }
        "rows" => return false,
        _ => {
            keys.insert(parts[index..].join("."));
            if parts.len() > index + 1 {
                keys.insert(parts[index].clone());
            }
        }
    }
    true
}

fn collect_projection_expr(
    expr: &Expr,
    fields: &mut Vec<FieldRef>,
    needs_tags: &mut bool,
    needs_links: &mut bool,
) -> bool {
    match expr {
        Expr::Field(field) => fields.push(field.clone()),
        Expr::Literal(_) => {}
        Expr::Comparison { left, right, .. }
        | Expr::Binary { left, right, .. }
        | Expr::And(left, right)
        | Expr::Or(left, right) => {
            if !collect_projection_expr(left, fields, needs_tags, needs_links)
                || !collect_projection_expr(right, fields, needs_tags, needs_links)
            {
                return false;
            }
        }
        Expr::Not(inner) | Expr::Negate(inner) | Expr::Lambda { body: inner, .. } => {
            if !collect_projection_expr(inner, fields, needs_tags, needs_links) {
                return false;
            }
        }
        Expr::Func { name, args } => {
            match name.to_ascii_lowercase().as_str() {
                "hastag" => *needs_tags = true,
                "haslink" => *needs_links = true,
                "hasproperty" => return false,
                _ => {}
            }
            for arg in args {
                if !collect_projection_expr(arg, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
        Expr::Call { target, args } => {
            if !collect_projection_expr(target, fields, needs_tags, needs_links) {
                return false;
            }
            for arg in args {
                if !collect_projection_expr(arg, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
        Expr::Index { target, index } => {
            if !collect_projection_expr(target, fields, needs_tags, needs_links)
                || !collect_projection_expr(index, fields, needs_tags, needs_links)
            {
                return false;
            }
        }
        Expr::Object { entries } => {
            for (_, value) in entries {
                if !collect_projection_expr(value, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
        Expr::List { items } => {
            for item in items {
                if !collect_projection_expr(item, fields, needs_tags, needs_links) {
                    return false;
                }
            }
        }
    }
    true
}

pub(crate) fn build_row_projection(
    vault: &Vault,
    config: &BaseConfig,
    view: &crate::config::BaseViewConfig,
    filter: Option<&Expr>,
    formulas: &FormulaSet,
) -> Option<RowProjection> {
    let mut fields: Vec<FieldRef> = Vec::new();
    let mut needs_tags = false;
    let mut needs_links = false;
    let mut needs_stats = false;
    if let Some(expr) = filter {
        if !collect_projection_expr(expr, &mut fields, &mut needs_tags, &mut needs_links) {
            return None;
        }
    }
    for expression in formulas.expressions() {
        if !collect_projection_expr(expression, &mut fields, &mut needs_tags, &mut needs_links) {
            return None;
        }
    }
    let specs = effective_sort_specs(view);
    if specs.is_empty() {
        fields.push(FieldRef(vec!["file".to_string(), "name".to_string()]));
    } else {
        for spec in &specs {
            let expression = lower_expression(&spec.property).ok()?;
            if !collect_projection_expr(&expression, &mut fields, &mut needs_tags, &mut needs_links)
            {
                return None;
            }
        }
    }
    let source = config.effective_source(view);
    for id in resolve_order(source, view.order.as_ref()) {
        fields.push(FieldRef(id.split('.').map(str::to_string).collect()));
    }
    if let Some(group_by) = &view.group_by {
        let expression = lower_expression(&group_by.property).ok()?;
        if !collect_projection_expr(&expression, &mut fields, &mut needs_tags, &mut needs_links) {
            return None;
        }
    }
    let mut keys = HashSet::new();
    for field in &fields {
        if !add_projection_field(
            &field.0,
            &mut keys,
            &mut needs_tags,
            &mut needs_links,
            &mut needs_stats,
        ) {
            return None;
        }
    }
    let pool = vault.frontmatter_pool();
    let ids = keys.iter().filter_map(|key| pool.get(key)).collect();
    Some(RowProjection {
        keys,
        ids,
        needs_tags,
        needs_links,
        needs_stats,
    })
}
