use super::super::ast::*;
use super::super::plan::parse_query;

#[test]
fn parse_where_clause() {
    let plan = parse_query("TABLE FROM #tag WHERE rating > 7").unwrap();
    assert_eq!(plan.commands.len(), 1);
    match &plan.commands[0] {
        DataCommand::Where(Expr::Comparison { op, .. }) => {
            assert_eq!(*op, CompareOp::Gt);
        }
        _ => panic!("Expected comparison"),
    }
}

#[test]
fn parse_where_and_or_not_clauses() {
    let plan = parse_query("TABLE FROM #tag WHERE rating > 7 AND status = \"done\"").unwrap();
    match &plan.commands[0] {
        DataCommand::Where(Expr::And(left, right)) => {
            assert!(matches!(
                **left,
                Expr::Comparison {
                    op: CompareOp::Gt,
                    ..
                }
            ));
            assert!(matches!(
                **right,
                Expr::Comparison {
                    op: CompareOp::Eq,
                    ..
                }
            ));
        }
        _ => panic!("Expected Expr::And"),
    }

    let plan_or =
        parse_query("TABLE WHERE (rating > 7 OR status = \"active\") AND published").unwrap();
    match &plan_or.commands[0] {
        DataCommand::Where(Expr::And(left, right)) => {
            assert!(matches!(**left, Expr::Or(_, _)));
            assert!(matches!(**right, Expr::Field(_)));
        }
        _ => panic!("Expected Expr::And with nested Or"),
    }

    let plan_not = parse_query("TABLE WHERE NOT done AND rating >= 5").unwrap();
    match &plan_not.commands[0] {
        DataCommand::Where(Expr::And(left, right)) => {
            assert!(matches!(**left, Expr::Not(_)));
            assert!(matches!(
                **right,
                Expr::Comparison {
                    op: CompareOp::Ge,
                    ..
                }
            ));
        }
        _ => panic!("Expected Expr::And with Expr::Not"),
    }
}

#[test]
fn parse_where_empty_string_literal() {
    let plan = parse_query("TABLE FLATTEN file.tags AS \"tag\" WHERE tag != \"\" LIMIT 5").unwrap();
    assert_eq!(plan.commands.len(), 3);
    match &plan.commands[1] {
        DataCommand::Where(Expr::Comparison { left, op, right }) => {
            assert!(matches!(**left, Expr::Field(_)));
            assert_eq!(*op, CompareOp::Ne);
            assert_eq!(**right, Expr::Literal(Literal::Text("".into())));
        }
        _ => panic!("Expected comparison with empty string literal"),
    }
}

#[test]
fn parse_where_escaped_and_single_quoted_strings() {
    let plan_single = parse_query("TABLE WHERE status = 'in_progress'").unwrap();
    match &plan_single.commands[0] {
        DataCommand::Where(Expr::Comparison { right, .. }) => {
            assert_eq!(**right, Expr::Literal(Literal::Text("in_progress".into())));
        }
        _ => panic!("Expected single quoted string"),
    }

    let plan_escaped = parse_query(r#"TABLE WHERE note = "She said \"hello\"""#).unwrap();
    match &plan_escaped.commands[0] {
        DataCommand::Where(Expr::Comparison { right, .. }) => {
            assert_eq!(
                **right,
                Expr::Literal(Literal::Text("She said \"hello\"".into()))
            );
        }
        _ => panic!("Expected escaped double quotes in string"),
    }
}

#[test]
fn parse_where_in_operator_and_list_literal() {
    let plan = parse_query("TABLE WHERE status in [\"todo\", \"doing\"]").unwrap();
    match &plan.commands[0] {
        DataCommand::Where(Expr::Comparison { left, op, right }) => {
            assert!(matches!(**left, Expr::Field(_)));
            assert_eq!(*op, CompareOp::In);
            assert_eq!(
                **right,
                Expr::List {
                    items: vec![
                        Expr::Literal(Literal::Text("todo".into())),
                        Expr::Literal(Literal::Text("doing".into()))
                    ]
                }
            );
        }
        _ => panic!("Expected IN comparison with list literal"),
    }
}
