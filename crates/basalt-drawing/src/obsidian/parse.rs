use super::lzstring::decompress_from_base64;

/// Byte span `(start, end)` of the `# Drawing`/`## Drawing` heading line.
fn drawing_heading_span(content: &str) -> Option<(usize, usize)> {
    let mut offset = 0;
    for line in content.split('\n') {
        let t = line.trim();
        if t == "# Drawing" || t == "## Drawing" {
            return Some((offset, offset + line.len()));
        }
        offset += line.len() + 1; // +1 for the '\n' separator (harmless past EOF)
    }
    None
}

/// True when content uses the Obsidian Excalidraw plugin's hybrid layout:
/// `# Excalidraw Data` header, plugin frontmatter, or a compressed scene.
///
/// Deliberately does NOT treat a lone `## Drawing` heading as a drawing — a
/// plain markdown note documenting JSON under such a heading would false-
/// positive. The three signals below are the plugin's own markers.
pub fn is_obsidian_excalidraw_format(content: &str) -> bool {
    content.contains("# Excalidraw Data")
        || content.contains("excalidraw-plugin: parsed")
        || content.contains("```compressed-json")
}

#[derive(Debug, Default)]
pub(crate) struct ParsedObsidianDrawing {
    /// Scene JSON (raw or decompressed). `None` when no parseable scene exists.
    pub data_json: Option<String>,
    /// Plain-text lines from the `## Text Elements` section (block refs stripped).
    pub text_elements: Vec<String>,
}

/// Parse an Obsidian-format drawing file.
pub(crate) fn parse_obsidian_excalidraw(content: &str) -> ParsedObsidianDrawing {
    ParsedObsidianDrawing {
        data_json: extract_scene_json(content),
        text_elements: extract_text_elements(content),
    }
}

/// Extract the scene JSON from the Drawing section: a fenced `json` or
/// `compressed-json` block, or legacy unfenced JSON directly under the heading.
fn extract_scene_json(content: &str) -> Option<String> {
    let (_, heading_end) = drawing_heading_span(content)?;
    // heading may be the last line without a trailing newline
    let rest = &content[(heading_end + 1).min(content.len())..];
    let mut lines = rest.lines();

    for line in lines.by_ref() {
        let t = line.trim();
        // Skip blanks and the "%%" comment that may follow the heading.
        if t.is_empty() || t.starts_with("%%") {
            continue;
        }
        if let Some(kind) = t.strip_prefix("```") {
            // Fenced block: ```json or ```compressed-json
            let kind = kind.trim();
            let mut buf = String::new();
            for inner in lines.by_ref() {
                if inner.trim() == "```" {
                    return decode_fenced_scene(&buf, kind);
                }
                buf.push_str(inner);
                buf.push('\n');
            }
            return None; // unterminated fence
        }
        if t.starts_with('{') {
            // Legacy layout: raw JSON lines directly under the heading.
            let mut buf = String::new();
            buf.push_str(line);
            buf.push('\n');
            for inner in lines.by_ref() {
                let it = inner.trim();
                if it.is_empty() || it.starts_with("%%") || it.starts_with('#') {
                    break;
                }
                buf.push_str(inner);
                buf.push('\n');
            }
            // Trim to the last '}' — mirrors the plugin's sync-merge workaround.
            let trimmed = buf.trim();
            let end = trimmed.rfind('}').unwrap_or(trimmed.len());
            return Some(trimmed[..=end].to_string());
        }
        if t.starts_with('#') {
            return None; // next section without a scene block
        }
    }
    None
}

fn decode_fenced_scene(buf: &str, kind: &str) -> Option<String> {
    if kind == "compressed-json" {
        let cleaned: String = buf.chars().filter(|c| *c != '\n' && *c != '\r').collect();
        let json = decompress_from_base64(&cleaned)?;
        // Validate — a corrupted payload must degrade to the empty scene, not
        // garbage text.
        return serde_json::from_str::<serde_json::Value>(&json)
            .ok()
            .map(|_| json);
    }
    let s = buf.trim();
    if s.starts_with('{') {
        Some(s.to_string())
    } else {
        None
    }
}

/// Extract bullet lines from the `# Text Elements` / `## Text Elements` section.
fn extract_text_elements(content: &str) -> Vec<String> {
    let mut result = Vec::new();
    let mut in_text_section = false;

    for line in content.lines() {
        let t = line.trim();
        if !in_text_section {
            if t == "# Text Elements" || t == "## Text Elements" {
                in_text_section = true;
            }
            continue;
        }
        if t.is_empty() {
            continue;
        }
        if t.starts_with('#') || t.starts_with("%%") {
            break;
        }
        if let Some(item) = t.strip_prefix('-') {
            let val = item.trim();
            if !val.is_empty() {
                result.push(strip_block_ref(val).to_string());
            }
        } else {
            // The plugin writes bare lines (`Load Balancer ^id`), not bullets;
            // older plugin exports / manual edits use `- bullet` lines (handled above).
            result.push(strip_block_ref(t).to_string());
        }
    }

    result
}

/// Strip an Obsidian block-reference suffix (` ^blockid`) from a text bullet.
/// The plugin appends `^<id>` to each element bullet; those ids are file-local
/// link anchors, not searchable text.
pub(crate) fn strip_block_ref(s: &str) -> &str {
    let s = s.trim_end();
    let Some(hat) = s.rfind('^') else {
        return s;
    };
    let id = &s[hat + 1..];
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return s;
    }
    let before = s[..hat].trim_end();
    if before.len() != hat {
        before
    } else {
        s
    }
}
