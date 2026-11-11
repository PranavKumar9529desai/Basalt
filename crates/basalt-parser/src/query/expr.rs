use std::cell::Cell;

use chrono::{NaiveDate, NaiveTime, Timelike};
use nom::{
    branch::alt,
    bytes::complete::{tag, tag_no_case, take_while1},
    character::complete::{char, multispace0, multispace1},
    combinator::{map, opt, recognize, value},
    multi::{many0, separated_list0, separated_list1},
    number::complete::double,
    sequence::{delimited, pair, preceded, tuple},
    IResult,
};

use super::ast::*;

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

// ---------------------------------------------------------------------------
// String literals
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Date and duration literals
// ---------------------------------------------------------------------------

fn two_digits(input: &str) -> IResult<&str, u32> {
    let (rest, digits) = take_while1(|c: char| c.is_ascii_digit())(input)?;
    if digits.len() != 2 {
        return Err(nom::Err::Error(nom::error::Error::new(
            input,
            nom::error::ErrorKind::Digit,
        )));
    }
    Ok((rest, digits.parse::<u32>().unwrap_or(0)))
}

fn four_digits(input: &str) -> IResult<&str, u32> {
    let (rest, digits) = take_while1(|c: char| c.is_ascii_digit())(input)?;
    if digits.len() != 4 {
        return Err(nom::Err::Error(nom::error::Error::new(
            input,
            nom::error::ErrorKind::Digit,
        )));
    }
    Ok((rest, digits.parse::<u32>().unwrap_or(0)))
}

/// `YYYY-MM[-DD][THH:MM[:SS[.mmm]][zone]]`, validated against the calendar.
fn date_literal(input: &str) -> IResult<&str, Literal> {
    let _guard = DepthGuard::enter(input)?;
    let (rest, year) = four_digits(input)?;
    let (rest, _) = char('-')(rest)?;
    let (rest, month) = two_digits(rest)?;
    let mut rest = rest;
    let mut day = 1;
    if let Ok((after, d)) = preceded(char('-'), two_digits)(rest) {
        day = d;
        rest = after;
    }
    let mut time = None;
    if let Ok((after, t)) = parse_time_part(rest) {
        time = Some(t);
        rest = after;
    }
    if NaiveDate::from_ymd_opt(year as i32, month, day).is_none() {
        return Err(nom::Err::Error(nom::error::Error::new(
            input,
            nom::error::ErrorKind::Verify,
        )));
    }
    let iso = match time {
        Some(t) => format!(
            "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}",
            t.hour(),
            t.minute(),
            t.second()
        ),
        None => format!("{year:04}-{month:02}-{day:02}"),
    };
    Ok((rest, Literal::Date(iso)))
}

fn digits1(input: &str) -> IResult<&str, &str> {
    take_while1(|c: char| c.is_ascii_digit())(input)
}

fn zone_chars1(input: &str) -> IResult<&str, &str> {
    take_while1(|c: char| c.is_ascii_alphanumeric() || "+-/".contains(c))(input)
}

fn parse_time_part(input: &str) -> IResult<&str, NaiveTime> {
    let (rest, _) = char('T')(input)?;
    let (rest, hour) = two_digits(rest)?;
    let (rest, _) = char(':')(rest)?;
    let (rest, minute) = two_digits(rest)?;
    let mut rest = rest;
    let mut second = 0;
    if let Ok((after, s)) = preceded(char(':'), two_digits)(rest) {
        second = s;
        rest = after;
    }
    if let Ok((after, _ms)) = preceded(char('.'), digits1)(rest) {
        rest = after;
    }
    // Optional zone suffix: `Z`, `+HH[:MM]`, `-HH[:MM]`, `[Area/City]`.
    if let Some(after) = rest.strip_prefix('Z') {
        rest = after;
    } else if let Some(after) = rest.strip_prefix('[') {
        if let Ok((after, _)) = zone_chars1(after) {
            if let Some(after) = after.strip_prefix(']') {
                rest = after;
            }
        }
    } else if rest.starts_with('+') || rest.starts_with('-') {
        let (after, _) = recognize(pair(
            alt((char('+'), char('-'))),
            pair(two_digits, opt(preceded(char(':'), two_digits))),
        ))(rest)?;
        rest = after;
    }
    let time = NaiveTime::from_hms_opt(hour, minute, second).ok_or_else(|| {
        nom::Err::Error(nom::error::Error::new(input, nom::error::ErrorKind::Verify))
    })?;
    Ok((rest, time))
}

type DurationSetter = fn(&mut DurationLit, f64);

const DURATION_UNITS: &[(&str, DurationSetter)] = &[
    ("milliseconds", |d, v| d.milliseconds = v),
    ("millisecond", |d, v| d.milliseconds = v),
    ("minutes", |d, v| d.minutes = v),
    ("minute", |d, v| d.minutes = v),
    ("seconds", |d, v| d.seconds = v),
    ("second", |d, v| d.seconds = v),
    ("months", |d, v| d.months = v),
    ("month", |d, v| d.months = v),
    ("years", |d, v| d.years = v),
    ("year", |d, v| d.years = v),
    ("weeks", |d, v| d.weeks = v),
    ("week", |d, v| d.weeks = v),
    ("hours", |d, v| d.hours = v),
    ("hour", |d, v| d.hours = v),
    ("days", |d, v| d.days = v),
    ("day", |d, v| d.days = v),
    ("mins", |d, v| d.minutes = v),
    ("min", |d, v| d.minutes = v),
    ("secs", |d, v| d.seconds = v),
    ("sec", |d, v| d.seconds = v),
    ("yrs", |d, v| d.years = v),
    ("yr", |d, v| d.years = v),
    ("wks", |d, v| d.weeks = v),
    ("wk", |d, v| d.weeks = v),
    ("hrs", |d, v| d.hours = v),
    ("hr", |d, v| d.hours = v),
    ("mos", |d, v| d.months = v),
    ("mo", |d, v| d.months = v),
    ("ms", |d, v| d.milliseconds = v),
    ("w", |d, v| d.weeks = v),
    ("d", |d, v| d.days = v),
    ("h", |d, v| d.hours = v),
    ("m", |d, v| d.minutes = v),
    ("s", |d, v| d.seconds = v),
    ("y", |d, v| d.years = v),
];

fn duration_unit(input: &str) -> IResult<&str, DurationSetter> {
    for (name, set) in DURATION_UNITS {
        if let Some(rest) = input.strip_prefix(name) {
            return Ok((rest, *set));
        }
    }
    Err(nom::Err::Error(nom::error::Error::new(
        input,
        nom::error::ErrorKind::Tag,
    )))
}

fn duration_literal(input: &str) -> IResult<&str, Literal> {
    let (rest, parts) = separated_list1(
        delimited(
            multispace0,
            alt((value((), char(',')), value((), multispace1))),
            multispace0,
        ),
        pair(delimited(multispace0, double, multispace0), duration_unit),
    )(input)?;
    let mut duration = DurationLit::default();
    for (count, set) in parts {
        set(&mut duration, count);
    }
    Ok((rest, Literal::Duration(duration)))
}

// ---------------------------------------------------------------------------
// Links, tags
// ---------------------------------------------------------------------------

fn parse_inner_link(inner: &str, embed: bool) -> LinkLit {
    let mut path_part = inner;
    let mut display = None;
    let mut escaped = false;
    for (idx, c) in inner.char_indices() {
        if escaped {
            escaped = false;
        } else if c == '\\' {
            escaped = true;
        } else if c == '|' {
            path_part = &inner[..idx];
            display = Some(inner[idx + 1..].to_string());
            break;
        }
    }
    let decoded = path_part.replace("\\|", "|");
    let (path, subpath) = match decoded.split_once('#') {
        Some((path, sub)) => (path.to_string(), Some(sub.to_string())),
        None => (decoded, None),
    };
    LinkLit {
        path,
        display,
        subpath,
        embed,
    }
}

fn link_literal(input: &str) -> IResult<&str, Literal> {
    let (rest, _) = tag("[[")(input)?;
    if let Some(after) = rest.strip_prefix("]]") {
        return Ok((
            after,
            Literal::Link(LinkLit {
                path: String::new(),
                display: None,
                subpath: None,
                embed: false,
            }),
        ));
    }
    let (rest, inner) = take_while1(|c: char| c != ']')(rest)?;
    let (rest, _) = tag("]]")(rest)?;
    Ok((rest, Literal::Link(parse_inner_link(inner, false))))
}

fn embed_link_literal(input: &str) -> IResult<&str, Literal> {
    let (rest, _) = tag("![[")(input)?;
    let (rest, inner) = take_while1(|c: char| c != ']')(rest)?;
    let (rest, _) = tag("]]")(rest)?;
    Ok((rest, Literal::Link(parse_inner_link(inner, true))))
}

fn tag_literal(input: &str) -> IResult<&str, Literal> {
    let (rest, _) = char('#')(input)?;
    let (rest, body) =
        take_while1(|c: char| c.is_alphanumeric() || c == '/' || c == '_' || c == '-' || c == '.')(
            rest,
        )?;
    Ok((rest, Literal::Tag(format!("#{body}"))))
}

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
