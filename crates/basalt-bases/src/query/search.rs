use basalt_tables::{PageRow, Value};

fn fold_accents(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => 'a',
            'ç' => 'c',
            'è' | 'é' | 'ê' | 'ë' => 'e',
            'ì' | 'í' | 'î' | 'ï' => 'i',
            'ñ' => 'n',
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o',
            'ù' | 'ú' | 'û' | 'ü' => 'u',
            'ý' | 'ÿ' => 'y',
            'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' => 'A',
            'Ç' => 'C',
            'È' | 'É' | 'Ê' | 'Ë' => 'E',
            'Ì' | 'Í' | 'Î' | 'Ï' => 'I',
            'Ñ' => 'N',
            'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' => 'O',
            'Ù' | 'Ú' | 'Û' | 'Ü' => 'U',
            'Ý' => 'Y',
            other => other,
        })
        .collect()
}

pub(crate) fn search_tokens(search: Option<&str>) -> Option<Vec<String>> {
    let tokens: Vec<String> = search
        .unwrap_or("")
        .split_whitespace()
        .map(|token| fold_accents(token).to_lowercase())
        .filter(|token| !token.is_empty())
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens)
    }
}

fn formula_map_from_scope(scope: &basalt_tables::Scope) -> Option<Vec<(String, Value)>> {
    match scope.get("formula") {
        Some(Value::Object(entries)) => Some(entries),
        _ => None,
    }
}

pub(crate) fn searchable_values(
    row: &PageRow,
    scope: &basalt_tables::Scope,
    formula_names: &[String],
) -> Vec<String> {
    let mut parts = vec![row.path.clone(), row.name().to_string()];
    for property in &row.frontmatter {
        parts.push(Value::from_typed(&property.value).to_text());
    }
    let formula_entries = formula_map_from_scope(scope);
    for name in formula_names {
        if let Some(value) = formula_entries
            .as_deref()
            .and_then(|entries| {
                entries
                    .iter()
                    .find(|(k, _)| k == name)
                    .map(|(_, v)| v.clone())
            })
            .or_else(|| scope.get(name))
        {
            parts.push(value.to_text());
        }
    }
    parts
        .iter()
        .map(|value| fold_accents(value).to_lowercase())
        .collect()
}
