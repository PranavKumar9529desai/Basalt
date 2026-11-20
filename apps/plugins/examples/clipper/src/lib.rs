//! Web Clipper & Media Note Taker — flagship showcase plugin (Phase 0.5).
//!
//! Proves the full authoring surface for real-world I/O:
//!   - outbound HTTPS via `net::http_request` (YouTube oEmbed + raw pages)
//!   - structured note creation with YAML frontmatter via `vault`
//!   - cross-session state via `storage` (last-clipped note, last URL)
//!   - command palette + toast notices via `ui`
//!
//! The URL to clip is read from a vault note (`Clips/_url.txt`): a
//! human-editable input channel chosen at Phase 0.5 (`handle-command`
//! routing carries only a command id; the guest never added a prompt flow).
//!
//! Known WIT gaps (placeholders, not worked around):
//!   - no clock import  -> `clipped_at` is `""`, timestamps bookmark `00:00`
//!   - no active-note API -> "the active note" is the last note this plugin
//!     clipped, tracked in `storage:"clipper.last_note"`.

use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{logging, net, storage, ui, vault};

/// Vault note holding the URL the next clip command consumes.
const PENDING_URL: &str = "Clips/_url.txt";

impl Guest for Clipper {
    fn init() {
        logging::log_info("Web Clipper initialized");
        ui::register_command("clipper:clip-youtube", "Clip YouTube video");
        ui::register_command("clipper:clip-web", "Clip web page");
        ui::register_command("clipper:insert-timestamp", "Insert timestamp bookmark");
    }

    fn deinit() {
        logging::log_info("Web Clipper unloaded");
    }

    fn handle_command(command_id: String) {
        match command_id.as_str() {
            "clipper:clip-youtube" => clip_flow(clip_youtube),
            "clipper:clip-web" => clip_flow(clip_web),
            "clipper:insert-timestamp" => match insert_timestamp() {
                Ok(()) => ui::show_notice("Timestamp bookmarked", Some(3000)),
                Err(e) => ui::show_notice(&format!("Clipper: {e}"), Some(5000)),
            },
            _ => logging::log_warn(&format!("unknown command: {command_id}")),
        }
    }

    fn handle_event(name: String, payload: String) {
        logging::log_info(&format!("Event: {name} => {payload}"));
    }
}

struct Clipper;

/// Run a clip action against the pending URL, surfacing success/failure as
/// notices and recording the outcome in storage.
fn clip_flow(clip: impl Fn(&str) -> Result<String, String>) {
    let Some(url) = read_pending_url() else {
        ui::show_notice("Clipper: put a URL in Clips/_url.txt first", Some(5000));
        return;
    };
    match clip(&url) {
        Ok(path) => {
            storage::set("clipper.last_note", &path);
            storage::set("clipper.last_url", &url);
            ui::show_notice(&format!("Clipped to {path}"), Some(4000));
        }
        Err(e) => ui::show_notice(&format!("Clipper: {e}"), Some(6000)),
    }
}

/// clipper:clip-youtube — oEmbed metadata -> timestamped companion note.
fn clip_youtube(url: &str) -> Result<String, String> {
    let endpoint = format!(
        "https://www.youtube.com/oembed?url={}&format=json",
        percent_encode(url)
    );
    let meta = fetch_json(&endpoint)?;
    let title = meta["title"].as_str().unwrap_or("Untitled Video");
    let author = meta["author_name"].as_str().unwrap_or("Unknown");
    let thumb = meta["thumbnail_url"].as_str().unwrap_or("");

    let path = unique_note_path(&format!("Clips/YouTube - {}.md", slug(title)));
    let markdown = format!(
        "---\ntitle: {}\nauthor: {}\nurl: {}\nclipped_at: \ntype: youtube\n---\n\n\
         # {title}\n\n\
         [![{}]({thumb})]({url})\n\n\
         [▶ Open video]({url})\n\n\
         ## Notes\n\n\
         ### 00:00 - Introduction\n",
        yaml(title),
        yaml(author),
        yaml(url),
        title,
    );
    vault::create_note(&path, &markdown)?;
    Ok(path)
}

/// clipper:clip-web — raw page fetch -> title + OpenGraph metadata note.
fn clip_web(url: &str) -> Result<String, String> {
    let resp = net::http_request(url, "GET", None, None)?;
    if resp.status != 200 {
        return Err(format!("HTTP {} fetching {url}", resp.status));
    }
    let html = &resp.body;
    let title = extract_title(html).unwrap_or_else(|| host_of(url));
    let description = meta_content(html, "description");
    let image = meta_content(html, "image");

    let path = unique_note_path(&format!("Clips/{}.md", slug(&title)));
    let mut markdown = format!(
        "---\ntitle: {}\nurl: {}\nclipped_at: \ntype: web\n---\n\n# {title}\n\n",
        yaml(&title),
        yaml(url),
    );
    if let Some(desc) = description {
        markdown.push_str(&format!("> {desc}\n\n"));
    }
    if let Some(img) = image {
        markdown.push_str(&format!("![]({img})\n\n"));
    }
    markdown.push_str(&format!("[Visit page]({url})\n"));
    vault::create_note(&path, &markdown)?;
    Ok(path)
}

/// clipper:insert-timestamp — append a bookmark line to the last clipped note.
fn insert_timestamp() -> Result<(), String> {
    let Some(note) = storage::get("clipper.last_note").filter(|p| vault::path_exists(p)) else {
        return Err("clip a video first, then insert timestamps".to_string());
    };
    let content = vault::read_note(&note)?;
    // ponytail: WIT has no clock import — append a placeholder mm:ss bookmark
    // instead of a real timestamp; revisit when the host grows a time API.
    vault::write_note(&note, &format!("{content}\n### 00:00 - \n"))
}

/// The URL lives in a vault note so the user can edit it without a prompt API.
fn read_pending_url() -> Option<String> {
    let content = vault::read_note(PENDING_URL).ok()?;
    let url = content.trim();
    (!url.is_empty()).then(|| url.to_string())
}

fn fetch_json(url: &str) -> Result<serde_json::Value, String> {
    let resp = net::http_request(url, "GET", None, None)?;
    if resp.status != 200 {
        return Err(format!("HTTP {} from {url}", resp.status));
    }
    serde_json::from_str(&resp.body).map_err(|e| format!("bad JSON from {url}: {e}"))
}

/// Unique note path: `Clips/X.md`, falling back to `Clips/X - 2.md`, ... when
/// the target already exists (duplicate clips never overwrite).
fn unique_note_path(base: &str) -> String {
    if !vault::path_exists(base) {
        return base.to_string();
    }
    let stem = base.strip_suffix(".md").unwrap_or(base);
    let mut n = 2;
    loop {
        let candidate = format!("{stem} - {n}.md");
        if !vault::path_exists(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// Filename-safe slug: strip the Windows-forbidden set, collapse whitespace.
fn slug(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| if "/\\:*?\"<>|".contains(c) { ' ' } else { c })
        .collect();
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Minimal percent-encoding for query values (URLs in URLs).
fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Extract `<title>…</title>`. Slice-by-offset assumes ASCII tags delimit the
/// title; multibyte content inside soaks through as-is.
fn extract_title(html: &str) -> Option<String> {
    let start = find_ci(html, "<title")?;
    let after = &html[start + "<title".len()..];
    let begin = find_ci(after, ">")?;
    let rest = &after[begin + 1..];
    let end = find_ci(rest, "</title")?;
    Some(rest[..end].trim().to_string())
}

/// Extract an OpenGraph `<meta property="og:{name}" content="…">` value.
fn meta_content(html: &str, name: &str) -> Option<String> {
    let needle = format!("property=\"og:{name}\"");
    let mut rest = html;
    loop {
        let tag_start = find_ci(rest, "<meta")?;
        let after = &rest[tag_start + "<meta".len()..];
        let tag_end = after.find('>')?;
        let tag = &after[..tag_end];
        rest = &after[tag_end + 1..];
        if find_ci(tag, &needle).is_some() && tag.contains("content=\"") {
            let value_start = tag.find("content=\"")? + "content=\"".len();
            let value_end = tag[value_start..].find('"')?;
            return Some(tag[value_start..value_start + value_end].to_string());
        }
    }
}

/// Case-insensitive byte-offset find. Offsets are safe to reuse against the
/// original string while the haystack is ASCII (tags); see extract_title.
fn find_ci(haystack: &str, needle: &str) -> Option<usize> {
    let hay = haystack.to_lowercase();
    hay.find(&needle.to_lowercase())
}

/// Host name used as a fallback page title when the page has no <title>.
fn host_of(url: &str) -> String {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or(url)
        .trim_start_matches("www.")
        .to_string()
}

/// YAML-safe double-quoted scalar.
fn yaml(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slug_and_encode_and_meta() {
        assert_eq!(slug(r#"Foo / Bar: "X"?"#), "Foo Bar X");
        assert_eq!(percent_encode("https://youtu.be?v=abc"), "https%3A%2F%2Fyoutu.be%3Fv%3Dabc");

        let html = "<html><head><title> My Page </title>\
                    <meta property=\"og:title\" content=\"My Page\">\
                    <meta property=\"og:description\" content=\"It's fine\">\
                    <meta name=\"twitter:card\" content=\"summary\"></head><body></body></html>";
        assert_eq!(extract_title(html).as_deref(), Some("My Page"));
        assert_eq!(meta_content(html, "title").as_deref(), Some("My Page"));
        assert_eq!(meta_content(html, "description").as_deref(), Some("It's fine"));
        assert_eq!(meta_content(html, "image"), None);
        assert_eq!(host_of("https://www.example.com/a/b"), "example.com");
        assert_eq!(yaml(r#"a "quote" \b"#), r#""a \"quote\" \\b""#);
    }
}

export!(Clipper);