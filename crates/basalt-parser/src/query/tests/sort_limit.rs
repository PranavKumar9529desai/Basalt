use super::super::ast::*;
use super::super::plan::parse_query;

#[test]
fn parse_sort() {
    let plan = parse_query("TABLE SORT file.name DESC").unwrap();
    assert_eq!(plan.commands.len(), 1);
    match &plan.commands[0] {
        DataCommand::Sort { expr, direction } => {
            assert_eq!(
                *expr,
                Expr::Field(FieldRef(vec!["file".into(), "name".into()]))
            );
            assert_eq!(*direction, SortDirection::Desc);
        }
        _ => panic!("Expected sort"),
    }
}

#[test]
fn parse_sort_expression() {
    let plan = parse_query("TABLE GROUP BY file.folder SORT count(rows) DESC LIMIT 5").unwrap();
    assert_eq!(plan.commands.len(), 3);
    match &plan.commands[1] {
        DataCommand::Sort { expr, direction } => {
            assert_eq!(
                *expr,
                Expr::Func {
                    name: "count".into(),
                    args: vec![Expr::Field(FieldRef(vec!["rows".into()]))],
                }
            );
            assert_eq!(*direction, SortDirection::Desc);
        }
        _ => panic!("Expected sort"),
    }
}

#[test]
fn parse_limit() {
    let plan = parse_query("LIST LIMIT 10").unwrap();
    assert_eq!(plan.commands.len(), 1);
    assert_eq!(plan.commands[0], DataCommand::Limit(10));
}

#[test]
fn parse_list_query() {
    let plan = parse_query("LIST FROM #todo").unwrap();
    assert_eq!(plan.query_type, QueryType::List);
}

#[test]
fn parse_task_query() {
    let plan = parse_query("TASK FROM #project").unwrap();
    assert_eq!(plan.query_type, QueryType::Task);
}
