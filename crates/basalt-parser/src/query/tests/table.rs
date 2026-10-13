use super::super::ast::*;
use super::super::plan::parse_query;

#[test]
fn parse_simple_table() {
    let plan = parse_query("TABLE").unwrap();
    assert_eq!(plan.query_type, QueryType::Table);
    assert!(plan.fields.is_empty());
    assert!(plan.from.is_none());
}

#[test]
fn parse_table_with_fields() {
    let plan = parse_query("TABLE file.name, rating").unwrap();
    assert_eq!(plan.fields.len(), 2);
    assert_eq!(
        plan.fields[0].expr,
        Expr::Field(FieldRef(vec!["file".into(), "name".into()]))
    );
    assert_eq!(
        plan.fields[1].expr,
        Expr::Field(FieldRef(vec!["rating".into()]))
    );
}

#[test]
fn parse_table_with_alias() {
    let plan = parse_query(r#"TABLE file.name AS "Name", rating AS "Score""#).unwrap();
    assert_eq!(plan.fields[0].alias, Some("Name".to_string()));
    assert_eq!(plan.fields[1].alias, Some("Score".to_string()));
    assert!(!plan.without_id);
}

#[test]
fn parse_table_without_id() {
    let plan = parse_query("TABLE WITHOUT ID rating, status FROM #project").unwrap();
    assert_eq!(plan.query_type, QueryType::Table);
    assert!(plan.without_id);
    assert_eq!(plan.fields.len(), 2);
    assert_eq!(
        plan.fields[0].expr,
        Expr::Field(FieldRef(vec!["rating".into()]))
    );
    assert_eq!(
        plan.fields[1].expr,
        Expr::Field(FieldRef(vec!["status".into()]))
    );
}

#[test]
fn parse_calendar_queries() {
    let bare = parse_query("CALENDAR FROM \"Daily\"").unwrap();
    assert_eq!(bare.query_type, QueryType::Calendar(None));

    let with_expr = parse_query("CALENDAR file.day FROM \"Daily\"").unwrap();
    assert_eq!(
        with_expr.query_type,
        QueryType::Calendar(Some(Box::new(Expr::Field(FieldRef(vec![
            "file".into(),
            "day".into()
        ])))))
    );
}
