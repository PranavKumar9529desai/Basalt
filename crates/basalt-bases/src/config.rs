//! `.base` YAML parsing.
//!
//! The raw document is kept intact: `to_string` returns the exact source text,
//! so parse → save cannot churn unknown keys, ordering, quoting, or comments.
//! Typed views are a read-only projection for the query engine.

use std::collections::BTreeMap;

use serde_yaml_ng::{Mapping, Value};

/// Errors raised while reading a `.base` document.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum BaseConfigError {
    #[error("invalid .base YAML: {0}")]
    Yaml(String),
    #[error("invalid .base config: {0}")]
    Shape(String),
}

fn shape(message: impl Into<String>) -> BaseConfigError {
    BaseConfigError::Shape(message.into())
}

/// A parsed `.base` document.
#[derive(Debug, Clone)]
pub struct BaseConfig {
    source: String,
    raw: Mapping,
    views: Vec<BaseViewConfig>,
    global_filters: Option<Value>,
    display_names: BTreeMap<String, String>,
    formulas: BTreeMap<String, String>,
}

/// One view entry. Only the keys the table engine consumes are typed; every
/// other key stays in the raw document for round-trip fidelity.
#[derive(Debug, Clone, Default)]
pub struct BaseViewConfig {
    pub name: String,
    pub view_type: String,
    pub filters: Option<Value>,
    pub sort: Vec<BaseSort>,
    pub order: Option<Vec<String>>,
    pub limit: usize,
    pub group_by: Option<BaseGroupBy>,
    /// Explicit group order/visibility. Values are kept as YAML scalars so a
    /// group key can be matched by its typed value; `[]` hides all groups.
    pub group_order: Option<Vec<Value>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BaseSort {
    pub property: String,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BaseGroupBy {
    pub property: String,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortDirection {
    Asc,
    Desc,
}

impl BaseConfig {
    /// Parse a `.base` document. An empty file is the documented default: one
    /// table view named "Default view".
    pub fn parse(source: &str) -> Result<Self, BaseConfigError> {
        if source.trim().is_empty() {
            return Ok(Self {
                source: source.to_string(),
                raw: Mapping::new(),
                views: vec![default_view()],
                global_filters: None,
                display_names: BTreeMap::new(),
                formulas: BTreeMap::new(),
            });
        }

        let value: Value = serde_yaml_ng::from_str(source)
            .map_err(|error| BaseConfigError::Yaml(error.to_string()))?;
        let raw = match value {
            Value::Mapping(mapping) => mapping,
            Value::Null => Mapping::new(),
            _ => return Err(shape("the document root must be an object")),
        };

        let views = parse_views(&raw)?;
        let global_filters = match get(&raw, "filters") {
            None | Some(Value::Null) => None,
            Some(value) => {
                validate_filter(value, "filters")?;
                Some(value.clone())
            }
        };
        let display_names = parse_display_names(&raw)?;
        let formulas = parse_formulas(&raw)?;

        Ok(Self {
            source: source.to_string(),
            raw,
            views,
            global_filters,
            display_names,
            formulas,
        })
    }

    /// Serialize the parsed document through YAML (for callers that build a
    /// config programmatically rather than editing source text).
    pub fn to_yaml(&self) -> Result<String, BaseConfigError> {
        serde_yaml_ng::to_string(&self.raw)
            .map_err(|error| BaseConfigError::Yaml(error.to_string()))
    }

    pub fn views(&self) -> &[BaseViewConfig] {
        &self.views
    }

    pub fn global_filters(&self) -> Option<&Value> {
        self.global_filters.as_ref()
    }

    pub fn display_name(&self, property: &str) -> Option<&str> {
        self.display_names.get(property).map(String::as_str)
    }

    pub fn formulas(&self) -> &BTreeMap<String, String> {
        &self.formulas
    }

    pub fn raw(&self) -> &Mapping {
        &self.raw
    }
}

/// The document as written. Byte-identical to the input, which is the
/// round-trip contract for unknown keys and key order.
impl std::fmt::Display for BaseConfig {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.source)
    }
}

fn default_view() -> BaseViewConfig {
    BaseViewConfig {
        name: "Default view".to_string(),
        view_type: "table".to_string(),
        ..BaseViewConfig::default()
    }
}

fn get<'a>(mapping: &'a Mapping, key: &str) -> Option<&'a Value> {
    mapping.get(Value::String(key.to_string()))
}

fn parse_views(raw: &Mapping) -> Result<Vec<BaseViewConfig>, BaseConfigError> {
    let Some(value) = get(raw, "views") else {
        return Ok(vec![default_view()]);
    };
    if value.is_null() {
        return Ok(vec![default_view()]);
    }
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape("`views` must be an array"))?;
    if sequence.is_empty() {
        return Ok(vec![default_view()]);
    }
    sequence
        .iter()
        .enumerate()
        .map(|(index, view)| parse_view(view, index))
        .collect()
}

fn parse_view(value: &Value, index: usize) -> Result<BaseViewConfig, BaseConfigError> {
    let mapping = value
        .as_mapping()
        .ok_or_else(|| shape(format!("views[{index}] must be an object")))?;
    let name = required_string(mapping, "name", index)?;
    let view_type = required_string(mapping, "type", index)?;

    let filters = match get(mapping, "filters") {
        None | Some(Value::Null) => None,
        Some(value) => {
            validate_filter(value, &format!("views[{index}].filters"))?;
            Some(value.clone())
        }
    };
    let sort = parse_sort(mapping, index)?;
    let order = parse_order(mapping, index)?;
    let limit = parse_limit(mapping, index)?;
    let group_by = parse_group_by(mapping, index)?;
    let group_order = parse_group_order(mapping, index)?;

    Ok(BaseViewConfig {
        name,
        view_type,
        filters,
        sort,
        order,
        limit,
        group_by,
        group_order,
    })
}

fn required_string(mapping: &Mapping, key: &str, index: usize) -> Result<String, BaseConfigError> {
    get(mapping, key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| shape(format!("views[{index}].{key} must be a string")))
}

fn parse_sort(mapping: &Mapping, index: usize) -> Result<Vec<BaseSort>, BaseConfigError> {
    let Some(value) = get(mapping, "sort") else {
        return Ok(Vec::new());
    };
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape(format!("views[{index}].sort must be an array")))?;
    sequence
        .iter()
        .enumerate()
        .map(|(sort_index, entry)| {
            let entry = entry.as_mapping().ok_or_else(|| {
                shape(format!(
                    "views[{index}].sort[{sort_index}] must be an object"
                ))
            })?;
            let property = get(entry, "property")
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    shape(format!(
                        "views[{index}].sort[{sort_index}].property must be a string"
                    ))
                })?;
            let direction = parse_direction(entry, index, sort_index)?;
            Ok(BaseSort {
                property: property.to_string(),
                direction,
            })
        })
        .collect()
}

fn parse_direction(
    mapping: &Mapping,
    index: usize,
    sort_index: usize,
) -> Result<SortDirection, BaseConfigError> {
    match get(mapping, "direction") {
        None | Some(Value::Null) => Ok(SortDirection::Asc),
        Some(value) => {
            let raw = value.as_str().ok_or_else(|| {
                shape(format!(
                    "views[{index}].sort[{sort_index}].direction must be ASC or DESC"
                ))
            })?;
            direction_from(raw)
        }
    }
}

fn direction_from(raw: &str) -> Result<SortDirection, BaseConfigError> {
    if raw.eq_ignore_ascii_case("asc") {
        Ok(SortDirection::Asc)
    } else if raw.eq_ignore_ascii_case("desc") {
        Ok(SortDirection::Desc)
    } else {
        Err(shape(format!(
            "sort direction must be ASC or DESC, got {raw}"
        )))
    }
}

fn parse_order(mapping: &Mapping, index: usize) -> Result<Option<Vec<String>>, BaseConfigError> {
    let Some(value) = get(mapping, "order") else {
        return Ok(None);
    };
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape(format!("views[{index}].order must be an array")))?;
    let mut order = Vec::with_capacity(sequence.len());
    for entry in sequence {
        let property = entry
            .as_str()
            .ok_or_else(|| shape(format!("views[{index}].order entries must be strings")))?;
        order.push(property.to_string());
    }
    Ok(Some(order))
}

fn parse_limit(mapping: &Mapping, index: usize) -> Result<usize, BaseConfigError> {
    match get(mapping, "limit") {
        None | Some(Value::Null) => Ok(0),
        Some(value) => value.as_u64().map(|limit| limit as usize).ok_or_else(|| {
            shape(format!(
                "views[{index}].limit must be a non-negative integer"
            ))
        }),
    }
}

fn parse_group_by(mapping: &Mapping, index: usize) -> Result<Option<BaseGroupBy>, BaseConfigError> {
    let Some(value) = get(mapping, "groupBy") else {
        return Ok(None);
    };
    let group = value
        .as_mapping()
        .ok_or_else(|| shape(format!("views[{index}].groupBy must be an object")))?;
    let property = get(group, "property")
        .and_then(Value::as_str)
        .ok_or_else(|| shape(format!("views[{index}].groupBy.property must be a string")))?;
    let direction = match get(group, "direction") {
        None | Some(Value::Null) => SortDirection::Asc,
        Some(value) => direction_from(
            value
                .as_str()
                .ok_or_else(|| shape(format!("views[{index}].groupBy.direction is invalid")))?,
        )?,
    };
    Ok(Some(BaseGroupBy {
        property: property.to_string(),
        direction,
    }))
}

/// `groupOrder` is a list of scalar group values. The raw YAML nodes are kept
/// so numbers, booleans and the `null` (no-value) marker stay distinguishable.
fn parse_group_order(
    mapping: &Mapping,
    index: usize,
) -> Result<Option<Vec<Value>>, BaseConfigError> {
    let Some(value) = get(mapping, "groupOrder") else {
        return Ok(None);
    };
    if value.is_null() {
        return Ok(None);
    }
    let sequence = value
        .as_sequence()
        .ok_or_else(|| shape(format!("views[{index}].groupOrder must be an array")))?;
    Ok(Some(sequence.clone()))
}

fn parse_display_names(raw: &Mapping) -> Result<BTreeMap<String, String>, BaseConfigError> {
    let mut names = BTreeMap::new();
    // Legacy `display` map migrates into property display names; an explicit
    // `properties.<id>.displayName` wins.
    if let Some(display) = get(raw, "display") {
        let display = display
            .as_mapping()
            .ok_or_else(|| shape("`display` must be an object"))?;
        for (key, value) in display {
            let (Some(key), Some(value)) = (key.as_str(), value.as_str()) else {
                return Err(shape("`display` values must be strings"));
            };
            names.insert(key.to_string(), value.to_string());
        }
    }
    if let Some(properties) = get(raw, "properties") {
        let properties = properties
            .as_mapping()
            .ok_or_else(|| shape("`properties` must be an object"))?;
        for (key, value) in properties {
            let Some(key) = key.as_str() else {
                return Err(shape("`properties` keys must be strings"));
            };
            if value.is_null() {
                continue;
            }
            let property = value
                .as_mapping()
                .ok_or_else(|| shape(format!("properties.{key} must be an object")))?;
            if let Some(display) = get(property, "displayName") {
                let display = display.as_str().ok_or_else(|| {
                    shape(format!("properties.{key}.displayName must be a string"))
                })?;
                names.insert(key.to_string(), display.to_string());
            }
        }
    }
    Ok(names)
}

fn parse_formulas(raw: &Mapping) -> Result<BTreeMap<String, String>, BaseConfigError> {
    let mut formulas = BTreeMap::new();
    let Some(value) = get(raw, "formulas") else {
        return Ok(formulas);
    };
    let mapping = value
        .as_mapping()
        .ok_or_else(|| shape("`formulas` must be an object"))?;
    for (key, value) in mapping {
        let (Some(key), Some(value)) = (key.as_str(), value.as_str()) else {
            return Err(shape("`formulas` values must be strings"));
        };
        formulas.insert(key.to_string(), value.to_string());
    }
    Ok(formulas)
}

/// A filter is a string expression or an object with **exactly one** of
/// `and`/`or`/`not`; the conjunction's value is an array of filters.
fn validate_filter(value: &Value, path: &str) -> Result<(), BaseConfigError> {
    match value {
        Value::String(_) => Ok(()),
        Value::Mapping(mapping) => {
            if mapping.len() != 1 {
                return Err(shape(format!(
                    "{path} must contain exactly one of `and`, `or`, or `not`"
                )));
            }
            let (key, value) = mapping.iter().next().expect("length checked");
            let key = key
                .as_str()
                .ok_or_else(|| shape(format!("{path} keys must be strings")))?;
            if !matches!(key, "and" | "or" | "not") {
                return Err(shape(format!(
                    "{path} may only use `and`, `or`, or `not`, got `{key}`"
                )));
            }
            let children = value
                .as_sequence()
                .ok_or_else(|| shape(format!("{path}.{key} must be an array of filters")))?;
            for (index, child) in children.iter().enumerate() {
                validate_filter(child, &format!("{path}.{key}[{index}]"))?;
            }
            Ok(())
        }
        _ => Err(shape(format!(
            "{path} must be an expression string or an object"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOURCE: &str = "\
# a comment that must survive
futureKey: keep me
filters:
  and:
    - 'file.ext == \"md\"'
    - or:
        - 'status == \"done\"'
        - not:
            - 'file.hasTag(\"draft\")'
views:
  - name: My table
    type: table
    futureViewOption: 42
    order:
      - status
    sort:
      - property: status
        direction: DESC
    limit: 25
properties:
  status:
    displayName: State
    futurePropertyOption: true
";

    #[test]
    fn round_trip_preserves_source_bytes() {
        let config = BaseConfig::parse(SOURCE).expect("parse");
        assert_eq!(config.to_string(), SOURCE);
        assert_eq!(config.views().len(), 1);
        assert_eq!(config.views()[0].name, "My table");
        assert_eq!(config.views()[0].limit, 25);
        assert_eq!(config.display_name("status"), Some("State"));
    }

    #[test]
    fn empty_document_gets_default_view() {
        let config = BaseConfig::parse("").expect("parse");
        assert_eq!(config.views().len(), 1);
        assert_eq!(config.views()[0].name, "Default view");
        assert_eq!(config.views()[0].view_type, "table");
    }

    #[test]
    fn rejects_filters_with_two_conjunction_keys() {
        let source = "filters:\n  and: []\n  or: []\n";
        assert!(BaseConfig::parse(source).is_err());
    }

    #[test]
    fn parses_group_order_scalars_without_churning_source() {
        let source =
            "views:\n  - name: Board\n    type: kanban\n    groupOrder: [todo, done, null, 3]\n";
        let config = BaseConfig::parse(source).expect("parse");
        let order = config.views()[0].group_order.as_ref().expect("groupOrder");
        assert_eq!(order.len(), 4);
        assert_eq!(config.to_string(), source);
    }
}
