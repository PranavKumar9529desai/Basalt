use std::cell::Cell;

use nom::{
    branch::alt,
    bytes::complete::{tag, tag_no_case, take_while1},
    character::complete::{char, multispace0, multispace1},
    combinator::{map, value},
    multi::{many0, separated_list0},
    number::complete::double,
    sequence::{delimited, pair, preceded, tuple},
    IResult,
};

use super::ast::*;
pub(super) use super::literal::quoted_string;
use super::literal::{
    date_literal, duration_literal, embed_link_literal, link_literal, tag_literal,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DQL_KEYWORDS: &[&str] = &[
    "from",
    "where",
    "sort",
    "limit",
    "group",
    "flatten",
    "asc",
    "desc",
    "ascending",
    "descending",
    "as",
    "table",
    "list",
    "task",
    "calendar",
    "and",
    "or",
    "not",
    "true",
    "false",
    "null",
    "in",
    "without",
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
const MAX_EXPR_DEPTH: u32 = 96;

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

pub(super) fn ident(input: &str) -> IResult<&str, String> {
    map(take_while1(is_ident_char), |s: &str| s.to_string())(input)
}

// ---------------------------------------------------------------------------
// String literals
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Expressions
//
// Precedence, lowest to highest:
//   boolean (`and`/`or`/`&`/`|`)  ->  comparison  ->  `+`/`-`  ->  `*`/`/`/`%`
//   ->  unary (`!`, `not`, `-`)  ->  postfix (`.x`, `[x]`, `(args)`)  ->  atom
// ---------------------------------------------------------------------------

pub(super) fn expr(input: &str) -> IResult<&str, Expr> {
    boolean_expr(input)
}

fn boolean_expr(input: &str) -> IResult<&str, Expr> {
    let _guard = DepthGuard::enter(input)?;
    let (mut rest, mut left) = not_expr(input)?;
    loop {
        let trimmed = rest.trim_start();
        let (after, is_and) = if let Ok((after, _)) = keyword_with_ws(trimmed, "AND") {
            (after, true)
        } else if let Ok((after, _)) = keyword_with_ws(trimmed, "OR") {
            (after, false)
        } else if let Some(after) = trimmed.strip_prefix('&') {
            (after, true)
        } else if let Some(after) = trimmed.strip_prefix('|') {
            (after, false)
        } else {
            return Ok((rest, left));
        };
        let (after, right) = not_expr(after.trim_start())?;
        left = if is_and {
            Expr::And(Box::new(left), Box::new(right))
        } else {
            Expr::Or(Box::new(left), Box::new(right))
        };
        rest = after;
    }
}

/// `NOT` is Basalt's SQL-style negation and applies to the following
/// comparison (`NOT a = b`). DataView's `!` is parsed in `unary_expr` and binds
/// to the atom, matching its grammar.
fn not_expr(input: &str) -> IResult<&str, Expr> {
    let trimmed = input.trim_start();
    if let Ok((rest, _)) = keyword_with_ws(trimmed, "NOT") {
        let (rest, inner) = not_expr(rest.trim_start())?;
        return Ok((rest, Expr::Not(Box::new(inner))));
    }
    compare_expr(input)
}

fn compare_expr(input: &str) -> IResult<&str, Expr> {
    let (mut rest, mut left) = addsub_expr(input)?;
    loop {
        let trimmed = rest.trim_start();
        let Some((op, len)) = compare_op_at(trimmed) else {
            return Ok((rest, left));
        };
        let after_op = &trimmed[len..];
        let (after, right) = addsub_expr(after_op.trim_start())?;
        left = Expr::Comparison {
            left: Box::new(left),
            op,
            right: Box::new(right),
        };
        rest = after;
    }
}

fn compare_op_at(input: &str) -> Option<(CompareOp, usize)> {
    let candidates = [
        ("!=", CompareOp::Ne),
        (">=", CompareOp::Ge),
        ("<=", CompareOp::Le),
        ("==", CompareOp::Eq),
        ("=", CompareOp::Eq),
        (">", CompareOp::Gt),
        ("<", CompareOp::Lt),
    ];
    for (text, op) in candidates {
        if input.starts_with(text) {
            return Some((op, text.len()));
        }
    }
    // The legacy `in` operator is kept; DataView itself uses `contains()`.
    if input
        .get(..2)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("in"))
        && !input.chars().nth(2).is_some_and(is_ident_char)
    {
        return Some((CompareOp::In, 2));
    }
    None
}

fn addsub_expr(input: &str) -> IResult<&str, Expr> {
    let (mut rest, mut left) = muldiv_expr(input)?;
    loop {
        let trimmed = rest.trim_start();
        let (after, op) = if let Some(after) = trimmed.strip_prefix('+') {
            (after, BinOp::Add)
        } else if let Some(after) = trimmed.strip_prefix('-') {
            (after, BinOp::Sub)
        } else {
            return Ok((rest, left));
        };
        let (after, right) = muldiv_expr(after.trim_start())?;
        left = Expr::Binary {
            left: Box::new(left),
            op,
            right: Box::new(right),
        };
        rest = after;
    }
}

fn muldiv_expr(input: &str) -> IResult<&str, Expr> {
    let (mut rest, mut left) = unary_expr(input)?;
    loop {
        let trimmed = rest.trim_start();
        let (after, op) = if let Some(after) = trimmed.strip_prefix('*') {
            (after, BinOp::Mul)
        } else if let Some(after) = trimmed.strip_prefix('/') {
            (after, BinOp::Div)
        } else if let Some(after) = trimmed.strip_prefix('%') {
            (after, BinOp::Rem)
        } else {
            return Ok((rest, left));
        };
        let (after, right) = unary_expr(after.trim_start())?;
        left = Expr::Binary {
            left: Box::new(left),
            op,
            right: Box::new(right),
        };
        rest = after;
    }
}

fn unary_expr(input: &str) -> IResult<&str, Expr> {
    let _guard = DepthGuard::enter(input)?;
    // `![[link]]` is an embed literal, not negation.
    if input.starts_with("![[") {
        return postfix_expr(input);
    }
    let trimmed = input.trim_start();
    if let Some(rest) = trimmed.strip_prefix('!') {
        let (rest, inner) = unary_expr(rest.trim_start())?;
        return Ok((rest, Expr::Not(Box::new(inner))));
    }
    if let Some(rest) = trimmed.strip_prefix('-') {
        // A leading `-` directly before a digit is part of the number literal.
        if !rest.chars().next().is_some_and(|c| c.is_ascii_digit()) {
            let (rest, inner) = unary_expr(rest.trim_start())?;
            return Ok((rest, Expr::Negate(Box::new(inner))));
        }
    }
    postfix_expr(input)
}

fn postfix_expr(input: &str) -> IResult<&str, Expr> {
    let (mut rest, mut target) = atom_expr(input)?;
    loop {
        let trimmed = rest.trim_start();
        if let Some(after) = trimmed.strip_prefix('.') {
            let (after, segment) = ident(after)?;
            target = match target {
                Expr::Field(FieldRef(mut parts)) => {
                    parts.push(segment);
                    Expr::Field(FieldRef(parts))
                }
                other => Expr::Index {
                    target: Box::new(other),
                    index: Box::new(Expr::Literal(Literal::Text(segment))),
                },
            };
            rest = after;
            continue;
        }
        if let Some(after) = trimmed.strip_prefix('[') {
            let (after, index) =
                delimited(multispace0, expr, preceded(multispace0, char(']')))(after)?;
            target = Expr::Index {
                target: Box::new(target),
                index: Box::new(index),
            };
            rest = after;
            continue;
        }
        if let Some(after) = trimmed.strip_prefix('(') {
            let (after, args) = call_args(after)?;
            target = match target {
                Expr::Field(FieldRef(parts)) if parts.len() == 1 => Expr::Func {
                    name: parts[0].clone(),
                    args,
                },
                other => Expr::Call {
                    target: Box::new(other),
                    args,
                },
            };
            rest = after;
            continue;
        }
        return Ok((rest, target));
    }
}

fn call_args(input: &str) -> IResult<&str, Vec<Expr>> {
    let (rest, args) = separated_list0(tuple((multispace0, char(','), multispace0)), expr)(input)?;
    let (rest, _) = preceded(multispace0, char(')'))(rest)?;
    Ok((rest, args))
}

fn atom_expr(input: &str) -> IResult<&str, Expr> {
    let _guard = DepthGuard::enter(input)?;
    let (rest, _) = multispace0(input)?;
    let trimmed = rest;
    alt((
        lambda_expr,
        map(embed_link_literal, Expr::Literal),
        map(link_literal, Expr::Literal),
        map(tag_literal, Expr::Literal),
        list_literal,
        object_literal,
        map(
            value(Literal::Bool(true), tag_no_case("true")),
            Expr::Literal,
        ),
        map(
            value(Literal::Bool(false), tag_no_case("false")),
            Expr::Literal,
        ),
        map(value(Literal::Null, tag_no_case("null")), Expr::Literal),
        map(date_literal, Expr::Literal),
        map(duration_literal, Expr::Literal),
        map(quoted_string, |s| Expr::Literal(Literal::Text(s))),
        map(double, |n| Expr::Literal(Literal::Number(n))),
        named_call,
        parens_expr,
        map(field_ref, Expr::Field),
    ))(trimmed)
}

/// A call by name, parsed before field references so DQL keywords remain
/// usable as function names (`contains(...)`, `length(...)`).
fn named_call(input: &str) -> IResult<&str, Expr> {
    let (rest, name) = ident(input)?;
    let (rest, _) = char('(')(rest)?;
    let (rest, args) = call_args(rest)?;
    Ok((rest, Expr::Func { name, args }))
}

fn field_ref(input: &str) -> IResult<&str, FieldRef> {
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

fn list_literal(input: &str) -> IResult<&str, Expr> {
    let (rest, items) = delimited(
        char('['),
        delimited(
            multispace0,
            separated_list0(tuple((multispace0, char(','), multispace0)), expr),
            multispace0,
        ),
        char(']'),
    )(input)?;
    Ok((rest, Expr::List { items }))
}

fn object_literal(input: &str) -> IResult<&str, Expr> {
    let (rest, entries) = delimited(
        preceded(char('{'), multispace0),
        separated_list0(
            tuple((multispace0, char(','), multispace0)),
            pair(
                alt((quoted_string, ident)),
                preceded(tuple((multispace0, char(':'), multispace0)), expr),
            ),
        ),
        preceded(multispace0, char('}')),
    )(input)?;
    Ok((rest, Expr::Object { entries }))
}

fn parens_expr(input: &str) -> IResult<&str, Expr> {
    delimited(
        preceded(char('('), multispace0),
        boolean_expr,
        preceded(multispace0, char(')')),
    )(input)
}

fn lambda_expr(input: &str) -> IResult<&str, Expr> {
    let (rest, _) = char('(')(input)?;
    let (rest, params) = separated_list0(
        tuple((multispace0, char(','), multispace0)),
        delimited(multispace0, ident, multispace0),
    )(rest)?;
    let (rest, _) = char(')')(rest)?;
    let (rest, _) = tuple((multispace0, tag("=>"), multispace0))(rest)?;
    let (rest, body) = boolean_expr(rest)?;
    Ok((
        rest,
        Expr::Lambda {
            params,
            body: Box::new(body),
        },
    ))
}

fn keyword_with_ws<'a>(input: &'a str, kw: &'a str) -> IResult<&'a str, (&'a str, &'a str)> {
    tuple((tag_no_case(kw), multispace1))(input)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(input: &str) -> Expr {
        let (rest, expr) = expr(input).expect("parse");
        assert_eq!(rest.trim(), "", "trailing input: {rest:?}");
        expr
    }

    #[test]
    fn parses_arithmetic_precedence() {
        assert!(matches!(
            parse("1 + 2 * 3"),
            Expr::Binary { op: BinOp::Add, right, .. }
                if matches!(*right, Expr::Binary { op: BinOp::Mul, .. })
        ));
    }

    #[test]
    fn parses_dates_durations_links_tags() {
        assert!(matches!(
            parse("2021-08-06"),
            Expr::Literal(Literal::Date(_))
        ));
        assert!(matches!(parse("dur(8 h)"), Expr::Func { .. }));
        assert!(matches!(
            parse("[[Note|alias]]"),
            Expr::Literal(Literal::Link(_))
        ));
        assert!(matches!(parse("#tag/sub"), Expr::Literal(Literal::Tag(_))));
    }

    #[test]
    fn parses_lambdas_and_indexing() {
        assert!(matches!(parse("(x) => x + 1"), Expr::Lambda { .. }));
        assert!(matches!(parse("aliases[0]"), Expr::Index { .. }));
        assert!(matches!(
            parse("meta([[Note]]).display"),
            Expr::Index { .. }
        ));
    }

    #[test]
    fn parses_objects() {
        assert!(matches!(parse("{ a: 1, b: \"x\" }"), Expr::Object { .. }));
    }
}
