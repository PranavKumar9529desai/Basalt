use chrono::Utc;

/// Update the scene in an Obsidian-format file in place: only the `## Drawing`
/// fenced block is replaced, every other section is preserved byte-for-byte.
/// The plugin reads uncompressed `json` fences, so no recompression is needed.
/// When the file has no Drawing section, a fresh one is appended.
///
/// Normalizes toward the shell: a marker file missing the `# Excalidraw Data`
/// hull or `## Text Elements` section (plugin `compressed-json` minimal
/// exports predate the hull) gets the missing sections synthesized before the
/// Drawing block, so every saved drawing is a canonical shell.
pub fn serialize_obsidian_markdown(data_json: &str, existing: &str) -> String {
    let lines: Vec<&str> = existing.split('\n').collect();
    let mut out = String::with_capacity(existing.len() + data_json.len());
    let mut replaced = false;
    let needs_hull = !existing.contains("# Excalidraw Data");
    // True once the synthetic hull has been emitted (or wasn't needed).
    let mut hull_emitted = !needs_hull;

    let mut i = 0;
    while i < lines.len() {
        let t = lines[i].trim();
        if t != "# Drawing" && t != "## Drawing" {
            out.push_str(lines[i]);
            out.push('\n');
            i += 1;
            continue;
        }

        if !hull_emitted {
            emit_shell_hull(&mut out, data_json);
            hull_emitted = true;
        }

        // Scan ahead for the fenced scene block under this heading.
        let mut fence_open = None;
        let mut had_opening_comment = false;
        let mut j = i + 1;
        while j < lines.len() {
            let tj = lines[j].trim();
            if tj.is_empty() {
                j += 1;
                continue;
            }
            if tj == "%%" || tj.starts_with("%%") {
                had_opening_comment = true;
                j += 1;
                continue;
            }
            if tj.starts_with("```") {
                fence_open = Some(j);
                break;
            }
            break; // heading not followed by a fence — leave untouched
        }

        let fence_close =
            fence_open.and_then(|open| (open + 1..lines.len()).find(|&k| lines[k].trim() == "```"));

        if let (Some(_), Some(close)) = (fence_open, fence_close) {
            out.push_str(lines[i]);
            out.push('\n');
            if had_opening_comment {
                out.push_str("%%\n");
            }
            out.push_str("```json\n");
            out.push_str(data_json.trim());
            out.push_str("\n```\n");
            i = close + 1;
            replaced = true;
            continue;
        }

        // No parseable fence — keep the heading verbatim.
        out.push_str(lines[i]);
        out.push('\n');
        i += 1;
    }

    if !replaced {
        if !hull_emitted {
            emit_shell_hull(&mut out, data_json);
        }
        out.push_str("## Drawing\n```json\n");
        out.push_str(data_json.trim());
        out.push_str("\n```\n%%\n");
    }

    out
}

/// Emit the canonical `# Excalidraw Data` + `## Text Elements` hull with the
/// scene's text mirror, terminated by the `%%` separator the plugin uses to
/// hide the Drawing block from the markdown preview.
fn emit_shell_hull(out: &mut String, data_json: &str) {
    out.push_str("# Excalidraw Data\n");
    out.push_str("## Text Elements\n");
    let mirror = text_element_lines(data_json);
    if !mirror.is_empty() {
        out.push_str(&mirror);
        out.push('\n');
    }
    out.push_str("\n%%\n");
}

/// Build a brand-new drawing file in the Obsidian Excalidraw shell: plugin
/// frontmatter, the `EXCALIDRAW VIEW` notice, `# Excalidraw Data`, a
/// `## Text Elements` mirror (bare lines + `^id`), and a `## Drawing` block
/// with the scene as a plain `json` fence. Always includes the fence — scene
/// data is never hidden inside `%%` comments.
pub fn create_drawing_file(data_json: &str) -> String {
    let now_iso = Utc::now().to_rfc3339();
    let created = now_iso.clone();

    let mut out = String::new();
    out.push_str("---\n");
    out.push_str("excalidraw-plugin: parsed\n");
    out.push_str("tags: [excalidraw]\n");
    out.push_str(&format!("created: {created}\n"));
    out.push_str(&format!("updated: {now_iso}\n"));
    // Basalt-owned extension strip: unknown frontmatter keys are preserved
    // and ignored by the plugin — the designated home for Basalt-only data.
    out.push_str("basalt:\n");
    out.push_str("  format: obsidian-shell\n");
    out.push_str("  encoding: json\n");
    out.push_str("---\n\n");
    out.push_str(
        "==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠==\n\n",
    );
    out.push_str("# Excalidraw Data\n");
    out.push_str("## Text Elements\n");
    let mirror = text_element_lines(data_json);
    if !mirror.is_empty() {
        out.push_str(&mirror);
        out.push('\n');
    }
    out.push_str("\n%%\n");
    out.push_str("## Drawing\n```json\n");
    out.push_str(data_json.trim());
    out.push_str("\n```\n%%\n");
    out
}

/// Render the `## Text Elements` mirror from a scene: one block per active
/// text element, element text verbatim (may span lines) with the block ref
/// ` ^<element-id>` appended to its last line, matching the plugin's layout.
fn text_element_lines(data_json: &str) -> String {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(data_json) else {
        return String::new();
    };
    let Some(elements) = val.get("elements").and_then(|e| e.as_array()) else {
        return String::new();
    };

    let mut out = String::new();
    for elem in elements {
        let is_deleted = elem
            .get("isDeleted")
            .and_then(|d| d.as_bool())
            .unwrap_or(false);
        if is_deleted {
            continue;
        }
        let Some(text) = elem.get("text").and_then(|t| t.as_str()) else {
            continue;
        };
        let lines: Vec<&str> = text
            .lines()
            .map(str::trim_end)
            .filter(|l| !l.is_empty())
            .collect();
        if lines.is_empty() {
            continue;
        }

        let id = elem.get("id").and_then(|i| i.as_str());
        let mut block = lines.join("\n");
        if let Some(id) = id {
            if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
                block.push_str(" ^");
                block.push_str(id);
            }
        }
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(&block);
    }
    out
}
