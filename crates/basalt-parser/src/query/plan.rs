use super::ast::*;
use super::expr::{expr, ident, quoted_string};
use super::source::from_clause;
use nom::{
    branch::alt,
    bytes::complete::{tag_no_case, take_while1},
    character::complete::{char, multispace0, multispace1},
    combinator::{map, map_res, opt, value, verify},
    multi::{separated_list0, separated_list1},
    sequence::{pair, preceded, tuple},
    IResult,
};

fn query_header(input: &str) -> IResult<&str, (QueryType, bool)> {
    alt((
        map(
            pair(
                tag_no_case("TABLE"),
                opt(preceded(
                    multispace1,
                    tuple((tag_no_case("WITHOUT"), multispace1, tag_no_case("ID"))),
                )),
            ),
            |(_, without_id)| (QueryType::Table, without_id.is_some()),
        ),
        map(
            pair(
                tag_no_case("LIST"),
                opt(preceded(
                    multispace1,
                    tuple((tag_no_case("WITHOUT"), multispace1, tag_no_case("ID"))),
                )),
            ),
            |(_, without_id)| (QueryType::List, without_id.is_some()),
        ),
        value((QueryType::Task, false), tag_no_case("TASK")),
        map(
            pair(
                tag_no_case("CALENDAR"),
                opt(preceded(multispace1, map(expr, Box::new))),
            ),
            |(_, expr)| (QueryType::Calendar(expr), false),
        ),
    ))(input)
}

/// Command keywords cannot be used as a bare alias; otherwise `TABLE x AS
/// WHERE ...` would consume the next clause as the alias.
fn is_command_keyword(s: &str) -> bool {
    ["from", "where", "sort", "limit", "group", "flatten", "as"]
        .iter()
        .any(|kw| s.eq_ignore_ascii_case(kw))
}

/// A bare alias must be a single identifier and must not be a command keyword.
fn bare_alias(input: &str) -> IResult<&str, String> {
    verify(ident, |s: &str| !is_command_keyword(s))(input)
}

/// An optional `AS <alias>` clause, shared by TABLE/LIST fields, GROUP BY and
/// FLATTEN. DataView accepts both quoted and bare aliases.
fn alias_clause(input: &str) -> IResult<&str, String> {
    preceded(
        tuple((multispace1, tag_no_case("AS"), multispace1)),
        alt((quoted_string, bare_alias)),
    )(input)
}

fn query_field(input: &str) -> IResult<&str, QueryField> {
    let (input, expr) = expr(input)?;
    let (input, alias) = opt(alias_clause)(input)?;
    Ok((input, QueryField { expr, alias }))
}

fn sort_direction(input: &str) -> IResult<&str, SortDirection> {
    let (rest, dir) = alt((
        value(SortDirection::Desc, tag_no_case("DESCENDING")),
        value(SortDirection::Asc, tag_no_case("ASCENDING")),
        value(SortDirection::Desc, tag_no_case("DESC")),
        value(SortDirection::Asc, tag_no_case("ASC")),
    ))(input)?;
    // A direction must be a whole token (`DESCENDING` must not parse as
    // `DESC` + trailing text, and `SORT descx` is a field, not a direction).
    if rest.chars().next().is_some_and(super::expr::is_ident_char) {
        return Err(nom::Err::Error(nom::error::Error::new(
            input,
            nom::error::ErrorKind::Tag,
        )));
    }
    Ok((rest, dir))
}

fn sort_field(input: &str) -> IResult<&str, SortField> {
    map(
        // The whitespace belongs to the direction, not the field: a trailing
        // `multispace0` swallows the separator before the next command.
        pair(expr, opt(preceded(multispace1, sort_direction))),
        |(expr, dir)| SortField {
            expr,
            direction: dir.unwrap_or(SortDirection::Asc),
        },
    )(input)
}

fn data_command(input: &str) -> IResult<&str, DataCommand> {
    alt((
        preceded(
            tuple((tag_no_case("WHERE"), multispace1)),
            map(expr, DataCommand::Where),
        ),
        preceded(
            tuple((tag_no_case("SORT"), multispace1)),
            map(
                separated_list1(tuple((multispace0, char(','), multispace0)), sort_field),
                DataCommand::Sort,
            ),
        ),
        preceded(
            tuple((
                tag_no_case("GROUP"),
                multispace1,
                tag_no_case("BY"),
                multispace1,
            )),
            map(pair(expr, opt(alias_clause)), |(expr, alias)| {
                DataCommand::GroupBy { expr, alias }
            }),
        ),
        preceded(
            tuple((tag_no_case("FLATTEN"), multispace1)),
            map(pair(expr, opt(alias_clause)), |(expr, alias)| {
                DataCommand::Flatten { expr, alias }
            }),
        ),
        preceded(
            tuple((tag_no_case("LIMIT"), multispace1)),
            map(
                map_res(take_while1(|c: char| c.is_ascii_digit()), |s: &str| {
                    s.parse::<u64>()
                }),
                DataCommand::Limit,
            ),
        ),
    ))(input)
}

fn query_plan(input: &str) -> IResult<&str, QueryPlan> {
    let (input, (qt, without_id)) = query_header(input)?;
    let (input, _) = multispace0(input)?;

    // TABLE and LIST carry an optional comma-separated field list; `ident`
    // rejects keywords, so the list stops naturally at FROM/WHERE/SORT/...
    let (input, fields) = if matches!(qt, QueryType::Table | QueryType::List) {
        separated_list0(tuple((multispace0, char(','), multispace0)), query_field)(input)?
    } else {
        (input, vec![])
    };

    let (input, _) = multispace0(input)?;

    // Optional FROM
    let (input, from) = opt(from_clause)(input)?;
    let (input, _) = multispace0(input)?;

    // Zero or more data commands
    let (input, commands) = separated_list0(multispace1, data_command)(input)?;

    Ok((
        input,
        QueryPlan {
            query_type: qt,
            fields,
            from,
            commands,
            without_id,
        },
    ))
}

/// Strip `//` line comments, leaving quoted strings untouched.
pub(super) fn strip_comments(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_string = false;
    let mut escaped = false;
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if in_string {
            out.push(c);
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        if c == '"' {
            in_string = true;
            out.push(c);
            continue;
        }
        if c == '/' && chars.peek() == Some(&'/') {
            for next in chars.by_ref() {
                if next == '\n' {
                    out.push('\n');
                    break;
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// Parse a DQL query string into a QueryPlan.
pub fn parse_query(input: &str) -> Result<QueryPlan, ParseError> {
    let stripped = strip_comments(input);
    let input = stripped.trim();
    match query_plan(input) {
        Ok((rest, plan)) => {
            let rest = rest.trim();
            if rest.is_empty() {
                Ok(plan)
            } else {
                Err(ParseError::Trailing(rest.to_string()))
            }
        }
        Err(nom::Err::Error(e)) | Err(nom::Err::Failure(e)) => {
            Err(ParseError::Syntax(format!("Parsing Error: {e:?}")))
        }
        Err(nom::Err::Incomplete(_)) => Err(ParseError::Syntax("incomplete input".to_string())),
    }
}

/// Parse a standalone expression, as used by `.base` filter strings.
///
/// The grammar is the same one that powers `WHERE` and computed TABLE fields;
/// this entry point exists because those expressions are normally reached
/// through the query header, while a Bases filter is just the expression.
pub fn parse_expression(input: &str) -> Result<Expr, ParseError> {
    let stripped = strip_comments(input);
    let input = stripped.trim();
    match expr(input) {
        Ok((rest, parsed)) => {
            let rest = rest.trim();
            if rest.is_empty() {
                Ok(parsed)
            } else {
                Err(ParseError::Trailing(rest.to_string()))
            }
        }
        Err(nom::Err::Error(e)) | Err(nom::Err::Failure(e)) => {
            Err(ParseError::Syntax(format!("Parsing Error: {e:?}")))
        }
        Err(nom::Err::Incomplete(_)) => Err(ParseError::Syntax("incomplete input".to_string())),
    }
}
