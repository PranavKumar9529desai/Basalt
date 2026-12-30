//! DQL function registry.
//!
//! Names and semantics follow upstream DataView's `DEFAULT_FUNCTIONS`
//! (`expression/functions.ts`). Unknown names return `None`, which the
//! evaluator treats as `Null` — DataView raises, but a single bad column must
//! not abort a whole workspace query.

use basalt_types::{TagKey, TagPattern};

use super::scope::Scope;
use super::value::{LinkValue, Value};
use super::{apply_function, EvalCtx};

pub(super) mod date;
pub(super) mod list;
pub(super) mod numeric;
pub(super) mod text;

/// Dispatch a function call. `None` means "no such function".
pub fn call(name: &str, args: Vec<Value>, ctx: &EvalCtx, scope: &Scope) -> Option<Value> {
    Some(match name {
        // Constructors
        "object" => object(args),
        "list" | "array" => Value::List(args),
        "date" => date::date(args, ctx.today()),
        "escapehtml" => Value::Text(escape_html(&arg_ref(&args, 0).to_text())),
        "file" => file_value(arg_ref(&args, 0)),
        "random" => Value::Number(random_fraction()),
        "dur" => date::dur(args),
        "number" => number(args),
        "duration" => date::dur(args),
        "string" => Value::Text(args.first().unwrap_or(&Value::Null).to_text()),
        "tofixed" => to_fixed(args),
        "link" => link(args),
        "embed" => embed(args),
        "elink" => elink(args),
        "typeof" | "type" => {
            Value::Text(args.first().unwrap_or(&Value::Null).type_name().to_string())
        }

        // Numeric
        "round" => numeric::round(args),
        "trunc" => numeric::trunc(args),
        "floor" => numeric::floor(args),
        "ceil" => numeric::ceil(args),
        "min" => numeric::min(args),
        "max" => numeric::max(args),
        "sum" => numeric::sum(args),
        "product" => numeric::product(args),
        "average" | "avg" | "mean" => numeric::average(args),
        // Any-type: type/emptiness predicates shared by Bases.
        "istruthy" => is_truthy(args),
        "istype" => is_type(args),
        "isempty" => is_empty(args),
        "median" => numeric::median(args),
        "stddev" => numeric::stddev(args),
        "minby" => numeric::minby(args, ctx, scope),
        "maxby" => numeric::maxby(args, ctx, scope),

        // Objects, arrays, strings
        // Bases file predicates (lowered from `file.hasTag(...)` and friends).
        "hastag" => Value::Bool(has_tag(&args, ctx)),
        "hasproperty" => Value::Bool(has_property(&args, ctx)),
        "haslink" => Value::Bool(has_link(&args, ctx)),
        "infolder" => Value::Bool(in_folder(&args, ctx)),

        "contains" => Value::Bool(super::ops::contains(&arg(&args, 0), &arg(&args, 1))),
        // Bases overloads `contains` by value class; Dataview's shared name is
        // left untouched for DQL callers.
        "basecontains" => Value::Bool(base_contains(&arg(&args, 0), &arg(&args, 1))),
        "basecontainsany" => Value::Bool(base_contains_any(&args)),
        "basecontainsall" => Value::Bool(base_contains_all(&args)),
        "icontains" => Value::Bool(super::ops::icontains(&arg(&args, 0), &arg(&args, 1))),
        "econtains" => Value::Bool(super::ops::econtains(&arg(&args, 0), &arg(&args, 1))),
        "containsword" => text::containsword(args),
        "extract" => extract(args),
        "sort" => list::sort(args, ctx, scope),
        "reverse" => list::reverse(args),
        "length" => list::length(args),
        "count" => list::count(args),
        "nonnull" => list::nonnull(args),
        "firstvalue" => list::firstvalue(args),
        "all" => list::all(args, ctx, scope),
        "any" => list::any(args, ctx, scope),
        "none" => list::none(args, ctx, scope),
        "join" => list::join(args),
        "filter" => list::filter(args, ctx, scope),
        "map" => list::map(args, ctx, scope),
        "flat" => list::flat(args),
        "slice" => list::slice(args),
        "unique" => list::unique(args),
        "reduce" => list::reduce(args, ctx, scope),

        // String
        "regextest" => text::regextest(args),
        "regexmatch" => text::regexmatch(args),
        "regexreplace" => text::regexreplace(args),
        "replace" => text::replace(args),
        "lower" => text::lower(args),
        "upper" => text::upper(args),
        "split" => text::split(args),
        "startswith" => text::startswith(args),
        "endswith" => text::endswith(args),
        "padleft" => text::padleft(args),
        "padright" => text::padright(args),
        "substring" => text::substring(args),
        "truncate" => text::truncate(args),

        // Utility
        "default" | "ldefault" => default_value(&args),
        "display" => Value::Text(display(args.first().unwrap_or(&Value::Null))),
        "choice" => {
            if arg(&args, 0).truthy() {
                arg(&args, 1)
            } else {
                arg(&args, 2)
            }
        }
        "hash" => Value::Number(hash(&args)),
        "meta" => match arg(&args, 0) {
            Value::Link(link) => super::ops::link_meta(&link),
            // Task `section` values are pre-encoded link metadata objects
            // (the wire Link variant has no subpath); `meta(section)` returns
            // them unchanged.
            value @ Value::Object(_) => value,
            _ => Value::Null,
        },
        "striptime" => date::striptime(args),
        "dateformat" => date::dateformat(args),
        "durationformat" => date::durationformat(args),
        "currencyformat" => date::currencyformat(args),
        "localtime" => args.into_iter().next().unwrap_or(Value::Null),

        _ => return None,
    })
}

/// DataView vectorizes `default` over array positions: when either operand is
/// an array, the result is an array of per-element defaults.
fn default_value(args: &[Value]) -> Value {
    let value = arg(args, 0);
    let fallback = arg(args, 1);
    match (&value, &fallback) {
        (Value::List(items), Value::List(fallbacks)) => Value::List(
            items
                .iter()
                .zip(fallbacks.iter())
                .map(|(item, fallback)| {
                    if matches!(item, Value::Null) {
                        fallback.clone()
                    } else {
                        item.clone()
                    }
                })
                .collect(),
        ),
        (Value::List(items), fallback) => Value::List(
            items
                .iter()
                .map(|item| {
                    if matches!(item, Value::Null) {
                        fallback.clone()
                    } else {
                        item.clone()
                    }
                })
                .collect(),
        ),
        (value, Value::List(fallbacks)) => Value::List(
            fallbacks
                .iter()
                .map(|fallback| {
                    if matches!(value, Value::Null) {
                        fallback.clone()
                    } else {
                        value.clone()
                    }
                })
                .collect(),
        ),
        (value, fallback) => {
            if matches!(value, Value::Null) {
                fallback.clone()
            } else {
                value.clone()
            }
        }
    }
}

fn current_page<'a>(ctx: &'a EvalCtx<'a>) -> Option<&'a super::PageRow> {
    ctx.current_page()
}

/// Tag comparisons go through the canonical identity and pattern types so a
/// spelling that cannot be a tag cannot match one (ADR-108/109).
fn tag_matches(pattern: &str, tag: &str) -> bool {
    let (Ok(pattern), Ok(tag)) = (TagPattern::parse(pattern), TagKey::parse(tag)) else {
        return false;
    };
    pattern.matches(&tag)
}

fn has_tag(args: &[Value], ctx: &EvalCtx) -> bool {
    let Some(page) = current_page(ctx) else {
        return false;
    };
    args.iter().any(|pattern| {
        let pattern = pattern.to_text();
        page.tags.iter().any(|tag| tag_matches(&pattern, tag))
    })
}

fn has_property(args: &[Value], ctx: &EvalCtx) -> bool {
    if let Some((task, key_ids)) = ctx.task_view() {
        return args.iter().any(|key| {
            let key = key.to_text();
            task.property_value(&key, key_ids).is_some()
        });
    }
    let Some(page) = current_page(ctx) else {
        return false;
    };
    args.iter().any(|key| {
        let key = key.to_text();
        page.frontmatter
            .iter()
            .any(|property| property.key.eq_ignore_ascii_case(&key))
    })
}

/// `file.hasLink("x")`: the page links to a file matching `x`. Match on the
/// resolved link path or its final component, ignoring extension/alias/heading
/// and case, the way Obsidian resolves link targets.
fn has_link(args: &[Value], ctx: &EvalCtx) -> bool {
    let Some(page) = current_page(ctx) else {
        return false;
    };
    args.iter().any(|target| {
        let target = normalize_link_target(&target.to_text());
        if target.is_empty() {
            return false;
        }
        page.links.iter().any(|link| {
            let link = normalize_link_target(link);
            target_path_matches(&link, &target)
        })
    })
}

/// Path-component-aware suffix check without allocating `/{target}`.
fn target_path_matches(link: &str, target: &str) -> bool {
    link == target
        || link.rsplit('/').next() == Some(target)
        || link
            .strip_suffix(target)
            .is_some_and(|prefix| prefix.ends_with('/'))
}

fn normalize_link_target(raw: &str) -> String {
    let raw = raw.trim();
    let raw = raw.strip_prefix("[[").unwrap_or(raw);
    let raw = raw.strip_suffix("]]").unwrap_or(raw);
    let raw = raw.split('|').next().unwrap_or(raw);
    let raw = raw.split('#').next().unwrap_or(raw);
    let raw = raw.strip_suffix(".md").unwrap_or(raw);
    raw.trim_start_matches("./")
        .trim_matches('/')
        .to_lowercase()
}

fn in_folder(args: &[Value], ctx: &EvalCtx) -> bool {
    let Some(page) = current_page(ctx) else {
        return false;
    };
    args.iter().any(|folder| {
        let folder = folder.to_text();
        let folder = folder.trim_matches('/');
        if folder.is_empty() {
            // `inFolder("")` is the vault root: only files with no folder.
            return !page.path.contains('/');
        }
        path_in_folder(&page.path, folder)
    })
}

/// `path` starts with `folder/` without building the separator string.
fn path_in_folder(path: &str, folder: &str) -> bool {
    path.len() > folder.len()
        && path.as_bytes()[folder.len()] == b'/'
        && path.starts_with(folder)
}

pub(super) fn arg(args: &[Value], index: usize) -> Value {
    args.get(index).cloned().unwrap_or(Value::Null)
}

pub(super) fn arg_ref(args: &[Value], index: usize) -> &Value {
    args.get(index).unwrap_or(&Value::Null)
}

/// Apply a function-valued argument, e.g. the mapper in `map(list, (x) => ...)`.
pub(super) fn apply_arg(func: &Value, args: &[Value], ctx: &EvalCtx, scope: &Scope) -> Value {
    let _ = scope;
    match func {
        Value::Function(lambda) => apply_function(lambda.clone(), args, ctx),
        _ => Value::Null,
    }
}

/// Apply a lambda argument to one value.
pub(super) fn apply_one(func: &Value, value: &Value, ctx: &EvalCtx, scope: &Scope) -> Value {
    apply_arg(func, std::slice::from_ref(value), ctx, scope)
}

/// Obsidian `contains`: case-insensitive substring on text (empty needle is
/// false), element equality on lists (hierarchical matching for tag-shaped
/// elements, plain case-insensitive equality otherwise), key lookup on
/// objects, and no overload for numbers.
fn base_contains(haystack: &Value, needle: &Value) -> bool {
    match haystack {
        Value::Text(text) => {
            let needle = needle.to_text().to_lowercase();
            !needle.is_empty() && text.to_lowercase().contains(&needle)
        }
        Value::List(items) => items.iter().any(|item| base_element_matches(item, needle)),
        Value::Object(entries) => entries
            .iter()
            .any(|(key, _)| key.eq_ignore_ascii_case(&needle.to_text())),
        _ => false,
    }
}

fn base_element_matches(item: &Value, needle: &Value) -> bool {
    if let (Value::Text(item), Value::Text(needle)) = (item, needle) {
        let item = item.strip_prefix('#').unwrap_or(item);
        let plain_needle = needle.strip_prefix('#').unwrap_or(needle);
        // A tag-shaped element compares through canonical identity; arbitrary
        // text is not a tag and keeps plain case-insensitive equality.
        return match (TagPattern::parse(needle), TagKey::parse(item)) {
            (Ok(pattern), Ok(key)) => pattern.matches(&key),
            _ => item.to_lowercase() == plain_needle.to_lowercase(),
        };
    }
    item.compare(needle) == std::cmp::Ordering::Equal
}

fn base_contains_any(args: &[Value]) -> bool {
    let Value::List(needles) = arg_ref(args, 1) else {
        return false;
    };
    let haystack = arg_ref(args, 0);
    needles
        .iter()
        .any(|needle| base_contains(haystack, needle))
}

fn base_contains_all(args: &[Value]) -> bool {
    let Value::List(needles) = arg_ref(args, 1) else {
        return false;
    };
    let haystack = arg_ref(args, 0);
    !needles.is_empty()
        && needles
            .iter()
            .all(|needle| base_contains(haystack, needle))
}

/// Obsidian's `isTruthy` — same truthiness as `Value::truthy`.
fn is_truthy(args: Vec<Value>) -> Value {
    Value::Bool(arg_ref(&args, 0).truthy())
}

/// Obsidian's `isType(v, "date"|"string"|"number"|"boolean"|"list"|"link")`.
fn is_type(args: Vec<Value>) -> Value {
    let value = arg_ref(&args, 0);
    let expected = arg_ref(&args, 1).to_text().to_lowercase();
    let actual = match expected.as_str() {
        "string" | "text" => "string",
        "number" => "number",
        "boolean" | "checkbox" => "boolean",
        "list" | "array" => "array",
        "link" => "link",
        "date" => "date",
        "duration" => "duration",
        "object" => "object",
        other => other,
    };
    Value::Bool(value.type_name() == actual)
}

/// Obsidian's `isEmpty`: null, false, empty text, or an empty list/object.
fn is_empty(args: Vec<Value>) -> Value {
    Value::Bool(match arg_ref(&args, 0) {
        Value::Null => true,
        Value::Bool(flag) => !flag,
        Value::Text(text) => text.is_empty(),
        Value::List(items) => items.is_empty(),
        Value::Object(entries) => entries.is_empty(),
        _ => false,
    })
}

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#x27;")
}

/// Resolve a linkpath/text to a `Link` value, the basis of Obsidian's `File` type.
fn file_value(value: &Value) -> Value {
    match value {
        Value::Link(link) => Value::Link(link.clone()),
        Value::Text(text) => link_from_text(text),
        _ => Value::Null,
    }
}

fn link_from_text(text: &str) -> Value {
    let path = text.trim().trim_start_matches("[[").trim_end_matches("]]");
    Value::Link(LinkValue {
        path: path.to_string(),
        display: Some(path.rsplit('/').next().unwrap_or(path).to_string()),
        subpath: None,
        embed: false,
        kind: basalt_parser::query::LinkType::File,
    })
}

fn random_fraction() -> f64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|since| since.subsec_nanos() as u64 + since.as_secs())
        .unwrap_or(42);
    ((nanos % 1000) as f64) / 1000.0
}

fn to_fixed(args: Vec<Value>) -> Value {
    let digits = match arg_ref(&args, 1) {
        Value::Number(number) => (*number).clamp(0.0, 20.0) as usize,
        _ => 0,
    };
    match arg_ref(&args, 0) {
        Value::Number(number) => Value::Text(format!("{number:.*}", digits)),
        _ => Value::Null,
    }
}

fn object(args: Vec<Value>) -> Value {
    if !args.len().is_multiple_of(2) {
        return Value::Null;
    }
    let mut entries = Vec::with_capacity(args.len() / 2);
    let mut iter = args.into_iter();
    while let (Some(key), Some(value)) = (iter.next(), iter.next()) {
        match key {
            Value::Text(name) => entries.push((name, value)),
            _ => return Value::Null,
        }
    }
    Value::Object(entries)
}

fn number(args: Vec<Value>) -> Value {
    let value = arg(&args, 0);
    match value {
        Value::Number(n) => Value::Number(n),
        Value::Text(text) => {
            let mut best: Option<(usize, usize, f64)> = None;
            let bytes = text.as_bytes();
            let mut start = None;
            for (index, byte) in bytes.iter().enumerate() {
                let is_number = byte.is_ascii_digit() || *byte == b'.' || *byte == b'-';
                match (is_number, start) {
                    (true, None) => start = Some(index),
                    (false, Some(begin)) => {
                        if let Ok(parsed) = text[begin..index].trim_end_matches('.').parse::<f64>()
                        {
                            best = Some((begin, index, parsed));
                            break;
                        }
                        start = None;
                    }
                    _ => {}
                }
            }
            if best.is_none() {
                if let Some(begin) = start {
                    if let Ok(parsed) = text[begin..].parse::<f64>() {
                        best = Some((begin, text.len(), parsed));
                    }
                }
            }
            best.map(|(_, _, parsed)| Value::Number(parsed))
                .unwrap_or(Value::Null)
        }
        _ => Value::Null,
    }
}

fn link(args: Vec<Value>) -> Value {
    let target = arg(&args, 0);
    let display = args.get(1).cloned();
    let embed = args.get(2).map(Value::truthy).unwrap_or(false);
    match target {
        Value::Null => match display {
            Some(value) if !matches!(value, Value::Null) => link(vec![value]),
            _ => Value::Null,
        },
        Value::Text(path) => Value::Link(LinkValue {
            path,
            display: match display {
                Some(Value::Text(text)) => Some(text),
                _ => None,
            },
            subpath: None,
            embed,
            kind: basalt_parser::query::LinkType::File,
        }),
        Value::Link(mut link) => {
            if let Some(Value::Text(text)) = display {
                link.display = Some(text);
            }
            link.embed = embed || link.embed;
            Value::Link(link)
        }
        _ => Value::Null,
    }
}

fn embed(args: Vec<Value>) -> Value {
    let target = arg(&args, 0);
    let flag = args.get(1).map(Value::truthy);
    match target {
        Value::Link(mut link) => {
            link.embed = flag.unwrap_or(true);
            Value::Link(link)
        }
        _ => Value::Null,
    }
}

fn elink(args: Vec<Value>) -> Value {
    let url = arg(&args, 0);
    let text = args.get(1).cloned().unwrap_or_else(|| url.clone());
    match url {
        Value::Null => Value::Null,
        Value::Text(url) => Value::Text(format!("[{}]({})", text.to_text(), url)),
        _ => Value::Null,
    }
}

/// DataView `display()`: user-facing text with markdown and wikilink syntax
/// stripped where DataView strips it.
fn display(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::List(items) => items.iter().map(display).collect::<Vec<_>>().join(", "),
        Value::Text(text) => normalize_markdown(text),
        Value::Link(link) => match &link.display {
            Some(display) => display.clone(),
            None => link.path.clone(),
        },
        other => other.to_text(),
    }
}

fn normalize_markdown(text: &str) -> String {
    // `[[target|display]]` -> `display`, `[[target]]` -> `target`.
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("[[") {
        out.push_str(&rest[..start]);
        let inner = &rest[start + 2..];
        let Some(end) = inner.find("]]") else {
            out.push_str(&rest[start..]);
            return out;
        };
        let body = &inner[..end];
        match body.split_once('|') {
            Some((_, display)) => out.push_str(display),
            None => out.push_str(body),
        }
        rest = &inner[end + 2..];
    }
    out.push_str(rest);
    out
}

/// cyrb53, the string hash DataView's `hash()` exposes.
fn hash(args: &[Value]) -> f64 {
    let seed = arg(args, 0).to_text();
    let variant = match arg(args, 1) {
        Value::Number(n) => n as u32,
        Value::Text(text) => {
            return cyrb53(&format!("{seed}{text}"), 0);
        }
        _ => 0,
    };
    cyrb53(&seed, variant)
}

fn cyrb53(text: &str, seed: u32) -> f64 {
    let mut h1: u32 = 0xdead_beef ^ seed;
    let mut h2: u32 = 0x41c6_ce57 ^ seed;
    for (index, ch) in text.encode_utf16().enumerate() {
        h1 = h1.wrapping_add(ch as u32);
        h1 = h1.wrapping_mul(2_654_435_761);
        h1 ^= h1 >> 15;
        h2 = h2.wrapping_add(ch as u32);
        h2 = h2.wrapping_mul(2_246_822_519);
        h2 ^= h2 >> 13;
        if index.is_multiple_of(2) {
            h2 = h2.wrapping_add(h1);
        }
    }
    h1 = h1.wrapping_add(h2);
    h2 = h2.wrapping_add(h1);
    h1 ^= h1 >> 16;
    h2 ^= h2 >> 16;
    h1 = h1.wrapping_add(h2);
    h2 = h2.wrapping_add(h1);
    (h2 & 0x1f_ffff) as f64 + (h1 & 0x1f_ffff) as f64 * 4_194_304.0
}

fn extract(args: Vec<Value>) -> Value {
    match arg(&args, 0) {
        Value::List(items) => Value::List(
            items
                .into_iter()
                .map(|item| {
                    let mut sub = vec![item];
                    sub.extend(args[1..].iter().cloned());
                    extract(sub)
                })
                .collect(),
        ),
        Value::Object(entries) => {
            let mut result = Vec::new();
            for key in &args[1..] {
                if let Value::Text(name) = key {
                    result.push((
                        name.clone(),
                        entries
                            .iter()
                            .find(|(k, _)| k == name)
                            .map(|(_, v)| v.clone())
                            .unwrap_or(Value::Null),
                    ));
                }
            }
            Value::Object(result)
        }
        _ => Value::Null,
    }
}
