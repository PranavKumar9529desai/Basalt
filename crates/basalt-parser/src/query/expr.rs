use std::cell::Cell;

use nom::{
    branch::alt,
    bytes::complete::{tag, tag_no_case, take_while1},
    character::complete::{char, multispace0, multispace1},
    combinator::{map, opt, value, verify},
    multi::{many0, separated_list0},
    number::complete::double,
    sequence::{delimited, pair, preceded, tuple},
    IResult,
};

use super::ast::*;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DQL_KEYWORDS: &[&str] = &[
    "from", "where", "sort", "limit", "group", "flatten", "asc", "desc", "as", "table", "list",
    "task", "calendar", "and", "or", "not", "contains", "true", "false", "null", "in", "without",
    "id",
];

fn is_keyword(s: &str) -> bool {
    DQL_KEYWORDS
        .iter()
        .copied()
        .any(|kw| s.eq_ignore_ascii_case(kw))
}

/// An identifier: alphanumeric, underscore, hyphen. No dots — dots are field separators.
pub(super) fn is_ident_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '-'
}

/// Max expression nesting depth. Far beyond any real query, and small enough
/// that the recursive descent cannot exhaust the ~2 MB blocking-thread stack.
const MAX_EXPR_DEPTH: u32 = 64;

thread_local! {
    static EXPR_DEPTH: Cell<u32> = const { Cell::new(0) };
}

/// RAII recursion counter: `Drop` restores the depth on every early return,
/// including nom's backtracking paths.
struct DepthGuard;

impl DepthGuard {
    fn enter(input: &str) -> Result<Self, nom::Err<nom::error::Error<&str>>> {
        EXPR_DEPTH.with(|d| {
            let next = d.get() + 1;
            if next > MAX_EXPR_DEPTH {
                Err(nom::Err::Failure(nom::error::Error::new(
                    input,
                    nom::error::ErrorKind::TooLarge,
                )))
            } else {
                d.set(next);
                Ok(Self)
            }
        })
    }
}

impl Drop for DepthGuard {
    fn drop(&mut self) {
        EXPR_DEPTH.with(|d| d.set(d.get().saturating_sub(1)));
    }
}

// ---------------------------------------------------------------------------
// Expression parsers
// ---------------------------------------------------------------------------

pub(super) fn field_ref(input: &str) -> IResult<&str, FieldRef> {
    let (input, first) = field_first_segment(input)?;
    let (input, rest) = many0(map(
        preceded(char('.'), take_while1(is_ident_char)),
        |s: &str| s.to_string(),
    ))(input)?;
    let mut parts = Vec::with_capacity(rest.len() + 1);
    parts.push(first);
    parts.extend(rest);
    Ok((input, FieldRef(parts)))
}

/// The first segment of a field path. A non-keyword ident is always valid; a
/// DQL keyword is valid only when it begins a dotted path (`task.complete`),
/// so a standalone command keyword (`FROM` in `TABLE FROM #x`) is still
/// rejected as a field and command detection is unaffected.
fn field_first_segment(input: &str) -> IResult<&str, String> {
    let (rest, name) = take_while1(is_ident_char)(input)?;
    if is_keyword(name) && !rest.starts_with('.') {
        return Err(nom::Err::Error(nom::error::Error::new(
            input,
            nom::error::ErrorKind::Fail,
        )));
    }
    Ok((rest, name.to_string()))
}
// Function-call names: alphanumeric + underscore, must start with a letter or
// underscore. Unlike `ident`, keywords are allowed — `contains` is a DQL
// keyword but a legal function name here.
fn fn_name(input: &str) -> IResult<&str, String> {
    map(
        verify(
            take_while1(|c: char| c.is_alphanumeric() || c == '_'),
            |s: &str| {
                s.chars()
                    .next()
                    .is_some_and(|c| c.is_alphabetic() || c == '_')
            },
        ),
        |s: &str| s.to_string(),
    )(input)
}

/// A function call like `contains(field, "needle")` or `sum(rows.priority)`.
/// Arguments are expressions, so calls nest. Names are normalized to
/// lowercase so engine dispatch is case-stable.
fn call(input: &str) -> IResult<&str, Expr> {
    let _guard = DepthGuard::enter(input)?;
    map(
        pair(
            fn_name,
            delimited(
                char('('),
                separated_list0(tuple((multispace0, char(','), multispace0)), simple_expr),
                char(')'),
            ),
        ),
        |(name, args)| Expr::Func {
            name: name.to_ascii_lowercase(),
            args,
        },
    )(input)
}

pub(super) fn quoted_string(input: &str) -> IResult<&str, String> {
    let mut chars = input.char_indices();
    let delim = match chars.next() {
        Some((_, c)) if c == '"' || c == '\'' => c,
        _ => {
            return Err(nom::Err::Error(nom::error::Error::new(
                input,
                nom::error::ErrorKind::Tag,
            )))
        }
    };

    let mut out = String::new();
    let mut escaping = false;
    let mut end_idx = None;

    for (idx, c) in chars {
        if escaping {
            match c {
                'n' => out.push('\n'),
                't' => out.push('\t'),
                'r' => out.push('\r'),
                '\\' => out.push('\\'),
                '"' => out.push('"'),
                '\'' => out.push('\''),
                other => {
                    out.push('\\');
                    out.push(other);
                }
            }
            escaping = false;
        } else if c == '\\' {
            escaping = true;
        } else if c == delim {
            end_idx = Some(idx + c.len_utf8());
            break;
        } else {
            out.push(c);
        }
    }

    match end_idx {
        Some(len) => Ok((&input[len..], out)),
        None => Err(nom::Err::Error(nom::error::Error::new(
            input,
            nom::error::ErrorKind::Tag,
        ))),
    }
}

fn list_literal(input: &str) -> IResult<&str, Literal> {
    delimited(
        char('['),
        delimited(
            multispace0,
            map(
                separated_list0(tuple((multispace0, char(','), multispace0)), literal),
                Literal::List,
            ),
            multispace0,
        ),
        char(']'),
    )(input)
}

fn literal(input: &str) -> IResult<&str, Literal> {
    alt((
        value(Literal::Bool(true), tag_no_case("true")),
        value(Literal::Bool(false), tag_no_case("false")),
        value(Literal::Null, tag_no_case("null")),
        map(quoted_string, Literal::Text),
        map(double, Literal::Number),
        list_literal,
    ))(input)
}

fn in_op(input: &str) -> IResult<&str, CompareOp> {
    let (rest, _) = tag_no_case("in")(input)?;
    if let Some(c) = rest.chars().next() {
        if is_ident_char(c) {
            return Err(nom::Err::Error(nom::error::Error::new(
                input,
                nom::error::ErrorKind::Tag,
            )));
        }
    }
    Ok((rest, CompareOp::In))
}

fn compare_op(input: &str) -> IResult<&str, CompareOp> {
    alt((
        value(CompareOp::Le, tag("<=")),
        value(CompareOp::Ge, tag(">=")),
        value(CompareOp::Ne, tag("!=")),
        value(CompareOp::Eq, tag("=")),
        value(CompareOp::Lt, char('<')),
        value(CompareOp::Gt, char('>')),
        in_op,
    ))(input)
}

pub(super) fn simple_expr(input: &str) -> IResult<&str, Expr> {
    alt((
        map(literal, Expr::Literal),
        // Call must precede field_ref: a non-keyword name like `length`
        // would otherwise parse as a field and leave the `(` unconsumed.
        call,
        paren_expr,
        map(field_ref, Expr::Field),
    ))(input)
}

fn where_comparison(input: &str) -> IResult<&str, Expr> {
    let (input, left) = simple_expr(input)?;
    match opt(compare_clause)(input)? {
        (input, Some((op, right))) => Ok((
            input,
            Expr::Comparison {
                left: Box::new(left),
                op,
                right: Box::new(right),
            },
        )),
        (input, None) => Ok((input, left)),
    }
}

fn keyword_with_ws<'a>(input: &'a str, kw: &'a str) -> IResult<&'a str, (&'a str, &'a str)> {
    tuple((tag_no_case(kw), multispace1))(input)
}

fn where_not(input: &str) -> IResult<&str, Expr> {
    let _guard = DepthGuard::enter(input)?;
    let trimmed = input.trim_start();
    if let Ok((rest, _)) = keyword_with_ws(trimmed, "NOT") {
        let (rest, expr) = where_not(rest)?;
        return Ok((rest, Expr::Not(Box::new(expr))));
    }
    if let Some(rest) = trimmed.strip_prefix('!') {
        let (rest, expr) = where_not(rest.trim_start())?;
        return Ok((rest, Expr::Not(Box::new(expr))));
    }
    where_comparison(input)
}

fn where_and(input: &str) -> IResult<&str, Expr> {
    let (mut rest, mut left) = where_not(input)?;
    while let Ok((after, _)) = keyword_with_ws(rest.trim_start(), "AND") {
        let (after, right) = where_not(after)?;
        left = Expr::And(Box::new(left), Box::new(right));
        rest = after;
    }
    Ok((rest, left))
}

pub(super) fn where_expr(input: &str) -> IResult<&str, Expr> {
    let (mut rest, mut left) = where_and(input)?;
    while let Ok((after, _)) = keyword_with_ws(rest.trim_start(), "OR") {
        let (after, right) = where_and(after)?;
        left = Expr::Or(Box::new(left), Box::new(right));
        rest = after;
    }
    Ok((rest, left))
}

fn compare_clause(input: &str) -> IResult<&str, (CompareOp, Expr)> {
    let (input, _) = multispace0(input)?;
    let (input, op) = compare_op(input)?;
    let (input, _) = multispace0(input)?;
    let (input, right) = simple_expr(input)?;
    Ok((input, (op, right)))
}
/// A parenthesized expression: `(expr)` — the shape needed for computed
/// GROUP BY / FLATTEN keys, usable anywhere a simple expression is valid.
fn paren_expr(input: &str) -> IResult<&str, Expr> {
    let _guard = DepthGuard::enter(input)?;
    delimited(
        preceded(char('('), multispace0),
        where_expr,
        preceded(multispace0, char(')')),
    )(input)
}
