use super::super::plan::parse_query;

#[test]
fn parse_bad_syntax() {
    assert!(parse_query("BANANA").is_err());
}

#[test]
fn limit_overflow_is_an_error() {
    assert!(parse_query("LIST LIMIT 99999999999999999999").is_err());
}

#[test]
fn limit_zero_is_valid() {
    let plan = parse_query("LIST LIMIT 0").unwrap();
    assert_eq!(plan.commands, [super::super::ast::DataCommand::Limit(0)]);
}

#[test]
fn deep_nesting_errors_instead_of_aborting() {
    let query = format!("LIST WHERE {}x{}", "(".repeat(10_000), ")".repeat(10_000));
    assert!(parse_query(&query).is_err());
}
