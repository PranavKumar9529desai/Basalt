use basalt_tables::QueryResult;
use basalt_types::TypedValue;

pub fn row_str(v: &TypedValue) -> String {
    match v {
        TypedValue::Text { value } => value.to_string(),
        TypedValue::Number { value } => format!("{:?}", value),
        TypedValue::Checkbox { value } => format!("{}", value),
        TypedValue::Link { name, .. } => name.as_ref().clone(),
        TypedValue::Null => "null".into(),
        TypedValue::Date { value } => value.to_string(),
        TypedValue::DateTime { value } => value.to_string(),
        TypedValue::List { items } => {
            let parts: Vec<String> = items.iter().map(row_str).collect();
            format!("[{}]", parts.join(", "))
        }
        TypedValue::Duration { value } => value.to_text(),
        TypedValue::Object { value } => {
            let parts: Vec<String> = value
                .iter()
                .map(|(key, value)| format!("{key}: {}", row_str(value)))
                .collect();
            format!("{{ {} }}", parts.join(", "))
        }
    }
}

pub fn print_result(_label: &str, dql: &str, result: &QueryResult) {
    let cols: Vec<&str> = result.columns.iter().map(|c| c.name.as_str()).collect();
    println!("  Q: {}", dql);
    println!("  cols: {:?}", cols);
    for row in &result.rows {
        let cells: Vec<String> = row.iter().map(row_str).collect();
        println!("  row: {:?}", cells);
    }
    println!("  total={}, shown={}", result.total, result.rows.len());
    println!();
}
