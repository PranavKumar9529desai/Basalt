use super::super::ast::*;
use super::super::plan::parse_query;

#[test]
fn parse_sort() {
    let plan = parse_query("TABLE SORT file.name DESC").unwrap();
    assert_eq!(plan.commands.len(), 1);
    match &plan.commands[0] {
        DataCommand::Sort(fields) => {
            assert_eq!(fields.len(), 1);
            assert_eq!(
                fields[0].expr,
                Expr::Field(FieldRef(vec!["file".into(), "name".into()]))
            );
            assert_eq!(fields[0].direction, SortDirection::Desc);
        }
        _ => panic!("Expected sort"),
    }
}

#[test]
fn parse_sort_expression() {
    let plan = parse_query("TABLE GROUP BY file.folder SORT count(rows) DESC LIMIT 5").unwrap();
    assert_eq!(plan.commands.len(), 3);
    match &plan.commands[1] {
        DataCommand::Sort(fields) => {
            assert_eq!(fields.len(), 1);
            assert_eq!(
                fields[0].expr,
                Expr::Func {
                    name: "count".into(),
                    args: vec![Expr::Field(FieldRef(vec!["rows".into()]))],
                }
            );
            assert_eq!(fields[0].direction, SortDirection::Desc);
        }
        _ => panic!("Expected sort"),
    }
}

#[test]
fn parse_multi_column_sort() {
    let plan = parse_query("TABLE SORT file.folder ASC, file.name DESC, rating").unwrap();
    assert_eq!(plan.commands.len(), 1);
    match &plan.commands[0] {
        DataCommand::Sort(fields) => {
            assert_eq!(fields.len(), 3);
            assert_eq!(
                fields[0].expr,
                Expr::Field(FieldRef(vec!["file".into(), "folder".into()]))
            );
            assert_eq!(fields[0].direction, SortDirection::Asc);
            assert_eq!(
                fields[1].expr,
                Expr::Field(FieldRef(vec!["file".into(), "name".into()]))
            );
            assert_eq!(fields[1].direction, SortDirection::Desc);
            assert_eq!(fields[2].expr, Expr::Field(FieldRef(vec!["rating".into()])));
            assert_eq!(fields[2].direction, SortDirection::Asc);
        }
        _ => panic!("Expected multi-column sort"),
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

#[test]
fn sort_without_direction_then_limit() {
    let plan = parse_query("TABLE file.name SORT file.name LIMIT 5").unwrap();
    assert_eq!(plan.commands.len(), 2);
    assert!(matches!(
        &plan.commands[0],
        DataCommand::Sort(fields)
            if fields.len() == 1 && fields[0].direction == SortDirection::Asc
    ));
    assert_eq!(plan.commands[1], DataCommand::Limit(5));
}

#[test]
fn sort_without_direction_then_where() {
    let plan = parse_query("TABLE file.name SORT file.name WHERE file.name = \"a\"").unwrap();
    assert_eq!(plan.commands.len(), 2);
    assert!(matches!(plan.commands[1], DataCommand::Where(_)));
}

#[test]
fn multi_column_sort_then_limit() {
    let plan = parse_query("TABLE SORT file.folder ASC, file.name LIMIT 3").unwrap();
    assert_eq!(plan.commands.len(), 2);
    assert!(matches!(
        &plan.commands[0],
        DataCommand::Sort(fields) if fields.len() == 2
    ));
    assert_eq!(plan.commands[1], DataCommand::Limit(3));
}

#[test]
fn sort_direction_requires_a_boundary() {
    // `DESCENDING` is a real direction, not `DESC` + trailing text.
    let plan = parse_query("TABLE SORT file.name DESCENDING").unwrap();
    assert!(matches!(
        &plan.commands[0],
        DataCommand::Sort(fields) if fields[0].direction == SortDirection::Desc
    ));
    // A longer identifier must not be mistaken for a direction.
    assert!(parse_query("TABLE SORT file.name DESCENDINGLY").is_err());
}
