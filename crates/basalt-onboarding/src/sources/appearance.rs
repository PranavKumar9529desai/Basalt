use serde_json::json;

use crate::types::{ObsidianFiles, SettingScope};

use super::{read_json, Candidate};

pub(super) fn append(files: &ObsidianFiles, fonts: &[String], out: &mut Vec<Candidate>) {
    let Some(data) = read_json(files, "appearance.json", SettingScope::App, out) else {
        return;
    };
    if let Some(value) = data.get("theme") {
        match value.as_str() {
            Some("obsidian") => out.push(Candidate::new(
                "appearance.json",
                "theme",
                json!("dark"),
                SettingScope::App,
            )),
            Some("moonstone") => out.push(Candidate::new(
                "appearance.json",
                "theme",
                json!("light"),
                SettingScope::App,
            )),
            Some(_) => out.push(Candidate::skip(
                "appearance.json",
                "theme",
                "theme has no Basalt equivalent",
                SettingScope::App,
            )),
            None => out.push(Candidate::skip(
                "appearance.json",
                "theme",
                "expected string",
                SettingScope::App,
            )),
        }
    }
    if let Some(value) = data.get("accentColor") {
        let normalized = value.as_str().and_then(normalize_color);
        match normalized {
            Some(value) => out.push(Candidate::new(
                "appearance.json",
                "accentColor",
                json!(value),
                SettingScope::App,
            )),
            None => out.push(Candidate::skip(
                "appearance.json",
                "accentColor",
                "expected a 3- or 6-digit hex color",
                SettingScope::App,
            )),
        }
    }
    if let Some(value) = data.get("baseFontSize") {
        match value.as_u64() {
            Some(size) => out.push(Candidate::new(
                "appearance.json",
                "fontSize",
                json!(size.clamp(12, 24)),
                SettingScope::App,
            )),
            None => out.push(Candidate::skip(
                "appearance.json",
                "fontSize",
                "expected integer",
                SettingScope::App,
            )),
        }
    }
    for (field, key) in [
        ("interfaceFontFamily", "fontFamily"),
        ("textFontFamily", "textFontFamily"),
        ("monospaceFontFamily", "monospaceFontFamily"),
    ] {
        let Some(value) = data.get(field) else {
            continue;
        };
        let family = value.as_str().and_then(first_family);
        match family {
            Some(family) if fonts.iter().any(|known| known.eq_ignore_ascii_case(family)) => {
                let family = fonts
                    .iter()
                    .find(|known| known.eq_ignore_ascii_case(family))
                    .expect("font matched by any() guard above");
                out.push(Candidate::new(
                    "appearance.json",
                    key,
                    json!(family),
                    SettingScope::App,
                ));
            }
            Some(_) => out.push(Candidate::skip(
                "appearance.json",
                key,
                "font is not installed",
                SettingScope::App,
            )),
            None => out.push(Candidate::skip(
                "appearance.json",
                key,
                "expected font family string",
                SettingScope::App,
            )),
        }
    }
}

fn normalize_color(value: &str) -> Option<String> {
    let raw = value.strip_prefix('#').unwrap_or(value);
    if raw.len() == 3 && raw.bytes().all(|b| b.is_ascii_hexdigit()) {
        let mut expanded = String::with_capacity(7);
        expanded.push('#');
        for byte in raw.bytes() {
            expanded.push(byte as char);
            expanded.push(byte as char);
        }
        return Some(expanded.to_ascii_lowercase());
    }
    if raw.len() == 6 && raw.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Some(format!("#{}", raw.to_ascii_lowercase()));
    }
    None
}

fn first_family(value: &str) -> Option<&str> {
    value
        .split(',')
        .next()
        .map(str::trim)
        .map(|family| family.trim_matches(['\'', '"']))
        .filter(|family| !family.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn parse(source: &str, fonts: &[String]) -> Vec<Candidate> {
        let files = ObsidianFiles {
            files: HashMap::from([("appearance.json".into(), source.as_bytes().to_vec())]),
            unreadable: Vec::new(),
        };
        let mut out = Vec::new();
        append(&files, fonts, &mut out);
        out
    }

    #[test]
    fn appearance_values_are_translated_and_colors_normalized() {
        let entries = parse(
            r##"{"theme":"moonstone","accentColor":"#abc","baseFontSize":9}"##,
            &[],
        );
        assert_eq!(entries[0].value, Some(json!("light")));
        assert_eq!(entries[1].value, Some(json!("#aabbcc")));
        assert_eq!(entries[2].value, Some(json!(12)));
    }

    #[test]
    fn only_the_first_installed_font_family_is_imported() {
        let entries = parse(
            r#"{"interfaceFontFamily":"Arial, Missing"}"#,
            &["Arial".into()],
        );
        assert_eq!(entries[0].value, Some(json!("Arial")));

        let entries = parse(
            r#"{"interfaceFontFamily":"Missing, Arial"}"#,
            &["Arial".into()],
        );
        assert!(entries[0].value.is_none());
        assert_eq!(entries[0].reason.as_deref(), Some("font is not installed"));
    }
}
