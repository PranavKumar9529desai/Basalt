//! Literal parsers for the DQL grammar: strings, dates, durations, links,
//! embeds, and tags.

use chrono::{NaiveDate, NaiveTime, Timelike};
use nom::{
    branch::alt,
    bytes::complete::{tag, take_while1},
    character::complete::{char, multispace0, multispace1},
    combinator::{opt, recognize, value},
    multi::separated_list1,
    number::complete::double,
    sequence::{delimited, pair, preceded},
    IResult,
};

use super::ast::{DurationLit, LinkLit, Literal};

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
pub(super) fn date_literal(input: &str) -> IResult<&str, Literal> {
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

fn duration_unit(input: &str) -> IResult<&str, basalt_types::DurationUnitSetter> {
    match basalt_types::DurationValue::unit_prefix(input) {
        Some((setter, len)) => Ok((&input[len..], setter)),
        None => Err(nom::Err::Error(nom::error::Error::new(
            input,
            nom::error::ErrorKind::Tag,
        ))),
    }
}

pub(super) fn duration_literal(input: &str) -> IResult<&str, Literal> {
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

pub(super) fn link_literal(input: &str) -> IResult<&str, Literal> {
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

pub(super) fn embed_link_literal(input: &str) -> IResult<&str, Literal> {
    let (rest, _) = tag("![[")(input)?;
    let (rest, inner) = take_while1(|c: char| c != ']')(rest)?;
    let (rest, _) = tag("]]")(rest)?;
    Ok((rest, Literal::Link(parse_inner_link(inner, true))))
}

pub(super) fn tag_literal(input: &str) -> IResult<&str, Literal> {
    let (rest, _) = char('#')(input)?;
    let (rest, body) =
        take_while1(|c: char| c.is_alphanumeric() || c == '/' || c == '_' || c == '-' || c == '.')(
            rest,
        )?;
    Ok((rest, Literal::Tag(format!("#{body}"))))
}
