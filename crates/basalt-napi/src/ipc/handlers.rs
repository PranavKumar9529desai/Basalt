// Per-endpoint handlers, extracted from the pre-table `route_invoke` match
// during the dispatcher cutover. Maintained by hand.

use crate::commands::*;
use crate::State;
use futures::future::BoxFuture;
use serde_json::Value;

pub fn h_boot<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = boot(st, crate::host::AppHandle::default())?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_open_vault<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
        let res = set_vault(path.to_string(), st, crate::host::AppHandle::default()).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_reindex_vault<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        reindex_vault(st, crate::host::AppHandle::default())?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_list_vaults<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = list_vaults(st);
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_remove_vault<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let id = payload
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("Missing 'id'"))?;
        let res = remove_vault(id.to_string(), st, crate::host::AppHandle::default());
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_create_new_vault<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parentPath")
            .or_else(|| payload.get("parent_path"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let res = create_new_vault(
            parent.to_string(),
            name.to_string(),
            st,
            crate::host::AppHandle::default(),
        )
        .await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_default_vault_parent<'a>(
    _st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_default_vault_parent(crate::host::AppHandle::default());
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_bench_trace_enable<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let enabled = payload
            .get("enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        crate::ipc::trace::set_enabled(enabled);
        Ok(Value::Bool(enabled))
    })
}

pub fn h_bench_trace_drain<'a>(
    _st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let spans = crate::ipc::trace::drain();
        Ok(serde_json::to_value(spans)?)
    })
}

pub fn h_open_note<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
        let t0 = crate::ipc::trace::is_enabled().then(std::time::Instant::now);
        let res = open_note(path.to_string(), st)?;
        let t1 = t0.map(|_| std::time::Instant::now());
        let payload_bytes = res.len();
        let val = Value::String(res);
        if let (Some(start), Some(mid)) = (t0, t1) {
            crate::ipc::trace::push_text_span("read_file", payload_bytes, start, mid);
        }
        Ok(val)
    })
}

pub fn h_save_note<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let (path, content) = take_note_write_payload(payload)?;
        let res = save_note(path, content, st)?;
        Ok(Value::String(res))
    })
}

/// Read an unsigned integer that may arrive as a decimal string or a number.
///
/// JS numbers above `u32::MAX` cross into napi as `serde_json::Number` floats,
/// where `as_u64()` is `None`; callers send large ids (recovery timestamps are
/// epoch milliseconds) as strings to stay exact.
fn payload_u64(payload: &Value, key: &str) -> Option<u64> {
    match payload.get(key)? {
        Value::String(text) => text.parse().ok(),
        Value::Number(number) => number.as_u64().or_else(|| {
            let value = number.as_f64()?;
            (value >= 0.0 && value.fract() == 0.0 && (value as u64) as f64 == value)
                .then_some(value as u64)
        }),
        _ => None,
    }
}

/// Extract `{ path, content }` from a `save_note` / `write_file` payload.
///
/// `content` is required: defaulting it to `""` turned a malformed payload
/// into a truncating write. Both endpoints share this handler, and every
/// renderer caller sends `content`, so a missing key is a caller bug.
fn take_note_write_payload(payload: Value) -> napi::Result<(String, String)> {
    let Value::Object(mut fields) = payload else {
        return Err(napi::Error::from_reason("Payload must be an object"));
    };
    let path = fields
        .get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?
        .to_string();
    let content = match fields.remove("content") {
        Some(Value::String(content)) => content,
        Some(_) => return Err(napi::Error::from_reason("'content' must be a string")),
        None => return Err(napi::Error::from_reason("Missing 'content'")),
    };
    Ok((path, content))
}

pub fn h_delete_file<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
        delete_file(path.to_string(), st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_delete_paths<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let paths: Vec<String> = serde_json::from_value(
            payload
                .get("paths")
                .cloned()
                .unwrap_or(Value::Array(vec![])),
        )
        .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        delete_paths(paths, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_create_note<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let res = create_note(name.to_string(), parent, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_create_untitled_note<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let res = create_untitled_note(parent, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_create_untitled_canvas<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let res = create_untitled_canvas(parent, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_create_untitled_drawing<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let res = create_untitled_drawing(parent, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_create_untitled_kanban<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let res = create_untitled_kanban(parent, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_create_untitled_calendar<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let res = create_untitled_calendar(parent, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_create_folder<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        create_folder(name.to_string(), parent, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_rename_path<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("Missing 'path'"))?;
        let new_name = payload
            .get("newName")
            .or_else(|| payload.get("new_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = rename_path(path.to_string(), new_name.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_move_paths<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let source_paths: Vec<String> = serde_json::from_value(
            payload
                .get("sourcePaths")
                .or_else(|| payload.get("source_paths"))
                .cloned()
                .unwrap_or(Value::Array(vec![])),
        )
        .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        let destination_rel_path = payload
            .get("destinationRelPath")
            .or_else(|| payload.get("destination_rel_path"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        move_paths(source_paths, destination_rel_path, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_search_content<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::SearchContentArgs = args::parse(payload)?;
        let res = search_content(st, args.query, args.limit, None).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_search_files<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::SearchFilesArgs = args::parse(payload)?;
        let res = search_files(st, args.query, args.limit).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_tag_counts<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_tag_counts(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_tag_notes<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::TagNotesArgs = args::parse(payload)?;
        let res = get_tag_notes(args.tag, args.include_descendants, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_untagged_notes<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_untagged_notes(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_tag_hygiene<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_tag_hygiene(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_tag_records<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_tag_records(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_set_tag_record<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let patch: crate::workspace::TagRecordPatch = args::parse(payload)?;
        let res = set_tag_record(patch, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_vault_revision<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_vault_revision(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_tag_rename<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::TagRenameArgs = args::parse(payload)?;
        let count = tag_rename(args.old_tag, args.new_tag, st)?;
        Ok(serde_json::json!({ "count": count }))
    })
}

pub fn h_plan_tag_rename<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::TagRenameArgs = args::parse(payload)?;
        let plan = plan_tag_rename(args.old_tag, args.new_tag, st)?;
        Ok(serde_json::to_value(plan)?)
    })
}

pub fn h_undo_tag_rename<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let count = undo_tag_rename(st)?;
        Ok(serde_json::json!({ "count": count }))
    })
}

pub fn h_tag_delete<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::TagDeleteArgs = args::parse(payload)?;
        let count = tag_delete(args.tag, st)?;
        Ok(serde_json::json!({ "count": count }))
    })
}

pub fn h_run_query<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let query = payload
            .get("dql")
            .or_else(|| payload.get("query"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = run_query(query.to_string(), st).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_tasks<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_tasks(None, st).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_toggle_task<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::ToggleTaskArgs = args::parse(payload)?;
        let res = toggle_task(
            args.path,
            args.line_number,
            args.expected_line,
            args.status_sequence,
            st,
        )
        .await?;
        Ok(Value::String(res))
    })
}

pub fn h_update_task<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let input: tasks::UpdateTaskInput =
            serde_json::from_value(payload).map_err(|e| napi::Error::from_reason(e.to_string()))?;
        update_task(input, st).await?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_get_task_line<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::LineArgs = args::parse(payload)?;
        let res = get_task_line(args.path, args.line_number).await?;
        Ok(serde_json::to_value(res)?)
    })
}

/// Unified suggestion endpoint: one matcher for every "find a note by name"
/// surface. Candidates and popularity come from the vault graph (the authority
/// on linkability and backlinks); scoring happens in `basalt_search::suggest`.
///
/// The index is cached against the note-graph revision, so a keystroke never
/// takes the vault read lock — only a rebuild after an actual note change does.
pub fn h_suggest<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::SuggestArgs = args::parse(payload)?;
        let limit = args.limit.unwrap_or(20).clamp(1, 100);
        let mode = match args.mode.as_deref() {
            Some("open") => basalt_search::SuggestMode::OpenFile,
            _ => basalt_search::SuggestMode::InsertLink,
        };

        let session = st.session()?;
        // Cache key is (vault root, note revision): a revision alone is not
        // enough, because switching vaults restarts revision numbering and a
        // stale index would then serve another vault's notes.
        let vault_root = session.path.clone();
        let revision = {
            let vault = session.vault.read();
            vault.graph_revision().note_revision
        };

        let cached = st
            .link_suggest
            .read()
            .as_ref()
            .filter(|(cached_root, cached_rev, _)| {
                cached_root == &vault_root && *cached_rev == revision
            })
            .map(|(_, _, index)| std::sync::Arc::clone(index));

        let index = match cached {
            Some(index) => index,
            None => {
                let built = {
                    let vault = session.vault.read();
                    build_suggest_index(&vault)
                };
                let built = std::sync::Arc::new(built);
                *st.link_suggest.write() =
                    Some((vault_root, revision, std::sync::Arc::clone(&built)));
                built
            }
        };

        let suggestions = index.suggest(&args.query, mode, limit);
        Ok(serde_json::to_value(suggestions)?)
    })
}

/// Build the suggestion index from one vault snapshot: every indexed note plus
/// every folder that notes live in, each with its link keys and backlink count.
fn build_suggest_index(vault: &basalt_vault::Vault) -> basalt_search::SuggestIndex {
    let mut entries = Vec::new();
    let mut folders = std::collections::BTreeSet::new();

    for (id, path, _meta) in vault.notes() {
        let backlinks = vault.note_backlinks(id);
        entries.push(basalt_search::SuggestEntry::from_path(
            path,
            basalt_search::SuggestKind::Note,
            backlinks,
        ));

        // Ancestor directories come from note paths, so no filesystem walk is
        // needed to complete folder links.
        let mut current = path;
        while let Some(index) = current.rfind('/') {
            current = &current[..index];
            folders.insert(current.to_string());
        }
    }

    entries.extend(folders.into_iter().map(|folder| {
        basalt_search::SuggestEntry::from_path(&folder, basalt_search::SuggestKind::Folder, 0)
    }));

    basalt_search::SuggestIndex::new(entries)
}

pub fn h_autocomplete_tags<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::PrefixArgs = args::parse(payload)?;
        let res = autocomplete_tags(args.prefix, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_backlinks<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::PathArgs = args::parse(payload)?;
        let res = get_backlinks(args.path, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_unlinked_mentions<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::PathArgs = args::parse(payload)?;
        let res = get_unlinked_mentions(args.path, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_unresolved_links<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_unresolved_links(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_outgoing_links<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::PathArgs = args::parse(payload)?;
        let res = get_outgoing_links(args.path, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_outgoing_unlinked_mentions<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let args: args::PathArgs = args::parse(payload)?;
        let res = get_outgoing_unlinked_mentions(args.path, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_clock_anchor<'a>(
    _st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_clock_anchor();
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_save_workspace_snapshot<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let (snapshot, immediate) = if let Some(snap_val) = payload.get("snapshot") {
            let snapshot: basalt_types::WorkspaceSnapshot =
                serde_json::from_value(snap_val.clone())
                    .map_err(|e| napi::Error::from_reason(e.to_string()))?;
            let imm = payload
                .get("immediate")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            (snapshot, imm)
        } else {
            let snapshot: basalt_types::WorkspaceSnapshot = serde_json::from_value(payload)
                .map_err(|e| napi::Error::from_reason(e.to_string()))?;
            (snapshot, false)
        };
        save_workspace_snapshot_with_durability(snapshot, immediate, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_save_file_memento<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("missing 'path'"))?
            .to_string();
        let memento = payload.get("memento").cloned().unwrap_or(Value::Null);
        save_file_memento(path, memento, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_get_file_memento<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("missing 'path'"))?
            .to_string();
        let res = get_file_memento(path, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_classify_entry<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let res = classify_entry(path.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_open_canvas<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let t0 = crate::ipc::trace::is_enabled().then(std::time::Instant::now);
        let res = open_canvas(path.to_string(), st)?;
        let t1 = t0.map(|_| std::time::Instant::now());
        let payload_bytes = res.len();
        let val = Value::String(res);
        if let (Some(start), Some(mid)) = (t0, t1) {
            crate::ipc::trace::push_text_span("open_canvas", payload_bytes, start, mid);
        }
        Ok(val)
    })
}

pub fn h_save_canvas<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let content = payload
            .get("content")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        save_canvas(path.to_string(), content.to_string(), st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_canvas_anchor<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let content = payload
            .get("content")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let line = payload.get("line").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        let res = canvas_anchor(content.to_string(), line);
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_read_kanban<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let res = read_kanban(path.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_parse_kanban_content<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let content = payload
            .get("content")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = parse_kanban_content(content.to_string())?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_save_kanban<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let model: basalt_kanban::KanbanBoard = serde_json::from_value(
            payload
                .get("board")
                .or_else(|| payload.get("model"))
                .cloned()
                .unwrap_or(Value::Null),
        )
        .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        save_kanban(path.to_string(), model, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_read_calendar<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let res = read_calendar(path.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_parse_calendar_content<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let content = payload
            .get("content")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = parse_calendar_content(content.to_string())?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_save_calendar<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let model: basalt_calendar::CalendarModel =
            serde_json::from_value(payload.get("model").cloned().unwrap_or(Value::Null))
                .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        save_calendar(path.to_string(), model, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_calendar_activity<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let date_format = payload
            .get("dateFormat")
            .or_else(|| payload.get("date_format"))
            .and_then(|v| v.as_str())
            .unwrap_or("YYYY-MM-DD");
        let year = payload.get("year").and_then(|v| v.as_i64()).unwrap_or(2026) as i32;
        let month = payload.get("month").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
        let res = calendar_activity(parent, date_format.to_string(), year, month, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_read_drawing<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        if !crate::ipc::trace::is_enabled() {
            let res = read_drawing(path.to_string(), st)?;
            return Ok(serde_json::to_value(res)?);
        }
        let (res, disk_io_us, parse_us) = crate::commands::drawing::read_drawing_timed(path.to_string(), st)?;
        let payload_bytes = res.data_json.len() + res.raw_markdown.len();
        let t_ser = std::time::Instant::now();
        let val = serde_json::to_value(res)?;
        let serialize_us = t_ser.elapsed().as_micros() as u64;
        crate::ipc::trace::push(crate::ipc::trace::RustIpcSpan {
            cmd: "read_drawing",
            payload_format: "json",
            payload_bytes,
            lock_wait_us: 0,
            disk_io_us,
            parse_us,
            serialize_us,
            rust_total_us: disk_io_us + parse_us + serialize_us,
        });
        Ok(val)
    })
}

pub fn h_save_drawing<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let data_json = payload
            .get("dataJson")
            .or_else(|| payload.get("data_json"))
            .and_then(|v| v.as_str())
            .unwrap_or("{}");
        let raw_markdown = payload
            .get("rawMarkdown")
            .or_else(|| payload.get("raw_markdown"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        save_drawing(path.to_string(), data_json.to_string(), raw_markdown, st).await?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_parse_drawing<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let content = payload
            .get("content")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = parse_drawing(content.to_string());
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_serialize_drawing<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let data_json = payload
            .get("dataJson")
            .or_else(|| payload.get("data_json"))
            .and_then(|v| v.as_str())
            .unwrap_or("{}");
        let existing_markdown = payload
            .get("existingMarkdown")
            .or_else(|| payload.get("existing_markdown"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        Ok(Value::String(serialize_drawing(
            data_json.to_string(),
            existing_markdown,
        )))
    })
}

pub fn h_open_in_system<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        open_in_system(path.to_string(), crate::host::AppHandle::default(), st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_get_system_fonts<'a>(
    _st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_system_fonts().await.map_err(napi::Error::from_reason)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_write_dev_report<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let file_name = payload
            .get("fileName")
            .or_else(|| payload.get("file_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let contents = payload
            .get("contents")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = write_dev_report(file_name.to_string(), contents.to_string())?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_dev_console<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let msg = payload.get("msg").and_then(|v| v.as_str()).unwrap_or("");
        dev_console(msg.to_string());
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_set_setting<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let key = payload.get("key").and_then(|v| v.as_str()).unwrap_or("");
        let value = payload.get("value").cloned().unwrap_or(Value::Null);
        set_setting(
            key.to_string(),
            value,
            st,
            crate::host::AppHandle::default(),
        )?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_list_snippets<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = list_snippets(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_set_snippet_enabled<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let id = payload.get("id").and_then(|v| v.as_str()).unwrap_or("");
        let enabled = payload
            .get("enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let res = set_snippet_enabled(
            id.to_string(),
            enabled,
            st,
            crate::host::AppHandle::default(),
        )?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_load_bookmarks<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = load_bookmarks(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_save_bookmarks<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let data = payload.get("data").cloned().unwrap_or(Value::Null);
        save_bookmarks(st, data)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_plan_obsidian_import<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let force = payload
            .get("force")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let res = plan_obsidian_import(st, force).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_apply_obsidian_import<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let expected_generation = payload
            .get("expectedGeneration")
            .or_else(|| payload.get("expected_generation"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let force = payload
            .get("force")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let res = apply_obsidian_import(
            st,
            crate::host::AppHandle::default(),
            expected_generation,
            force,
        )
        .await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_revert_obsidian_import<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let expected_generation = payload
            .get("expectedGeneration")
            .or_else(|| payload.get("expected_generation"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let res =
            revert_obsidian_import(st, crate::host::AppHandle::default(), expected_generation)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_dismiss_obsidian_import<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let expected_generation = payload
            .get("expectedGeneration")
            .or_else(|| payload.get("expected_generation"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        dismiss_obsidian_import(st, expected_generation)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_get_assets<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_assets(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_asset_audit<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_asset_audit(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_cleanup_assets<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = cleanup_assets(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_reorganize_assets<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = reorganize_assets(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_save_attachment<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let data: Vec<u8> =
            serde_json::from_value(payload.get("data").cloned().unwrap_or(Value::Array(vec![])))
                .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        let note_path = payload
            .get("notePath")
            .or_else(|| payload.get("note_path"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let rgba: Option<crate::commands::assets::save::RgbaSize> = payload
            .get("rgba")
            .and_then(|v| serde_json::from_value(v.clone()).ok());
        let res = save_attachment(name.to_string(), data, note_path, rgba, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_copy_attachment_from_path<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let source_path = payload
            .get("sourcePath")
            .or_else(|| payload.get("source_path"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let note_path = payload
            .get("notePath")
            .or_else(|| payload.get("note_path"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let res = copy_attachment_from_path(source_path.to_string(), note_path, st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_list_recovery_files<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = list_recovery_files(&st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_list_recovery_versions<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let res = list_recovery_versions(path.to_string(), &st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_recovery_version<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let timestamp = payload_u64(&payload, "timestamp").unwrap_or(0);
        let res = get_recovery_version(path.to_string(), timestamp, &st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_restore_recovery_version<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let timestamp = payload_u64(&payload, "timestamp").unwrap_or(0);
        restore_recovery_version(path.to_string(), timestamp, &st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_purge_expired_versions<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = purge_expired_versions(&st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_flush_recovery_snapshots<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = flush_recovery_snapshots(&st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_diff_recovery_versions<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let older = payload.get("olderTimestamp").and_then(|v| v.as_u64());
        let newer = payload_u64(&payload, "newerTimestamp").unwrap_or(0);
        let res = diff_recovery_versions(path.to_string(), older, newer, &st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_get_workspace_snapshot<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = get_workspace_snapshot(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_list_named_workspaces<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = list_named_workspaces(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_load_named_workspace<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let res = load_named_workspace(name.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_save_named_workspace<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let value = payload.get("value").cloned().unwrap_or(Value::Null);
        save_named_workspace(name.to_string(), value, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_delete_named_workspace<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let res = delete_named_workspace(name.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_list_templates<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = list_templates(st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_read_template<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let res = read_template(name.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_open_daily_note<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let content = payload
            .get("content")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = open_daily_note(parent, name.to_string(), content.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_rename_note<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let new_name = payload
            .get("newName")
            .or_else(|| payload.get("new_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let res = rename_note(path.to_string(), new_name.to_string(), st)?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_list_plugins<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let res = list_plugins(st).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_set_plugin_enabled<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let id = payload
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let enabled = payload
            .get("enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let res = set_plugin_enabled(id, enabled, st).await?;
        Ok(serde_json::to_value(res)?)
    })
}

pub fn h_run_plugin_command<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let command_id = payload
            .get("commandId")
            .or_else(|| payload.get("command_id"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        run_plugin_command(command_id, st).await?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_dispatch_plugin_event<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let event = payload
            .get("event")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let data = payload
            .get("payload")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        dispatch_plugin_event(event, data, st).await?;
        Ok(serde_json::json!({ "success": true }))
    })
}

pub fn h_plugin_ui_prompt_result<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let prompt_id = payload
            .get("promptId")
            .or_else(|| payload.get("prompt_id"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let value = payload
            .get("value")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        plugin_ui_prompt_result(prompt_id, value, st)?;
        Ok(serde_json::json!({ "success": true }))
    })
}

/// Materialize the asset plan a paste produced: inline `data:` images decode
/// locally, allowlisted `https:` images fetch through the guarded media path,
/// and everything else keeps its URL. Each row carries the written vault path
/// or a warning; the renderer aggregates warnings into one status message.
pub fn h_materialize_paste_assets<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let note_path = payload
            .get("notePath")
            .or_else(|| payload.get("note_path"))
            .and_then(|value| value.as_str())
            .map(str::to_string);
        let assets: Vec<MaterializeAsset> = serde_json::from_value(
            payload
                .get("assets")
                .cloned()
                .unwrap_or_else(|| Value::Array(Vec::new())),
        )
        .map_err(|error| napi::Error::from_reason(error.to_string()))?;
        let res = materialize_paste_assets(note_path, assets).await;
        Ok(serde_json::to_value(res)?)
    })
}

/// One paste through the pure Rust normalizer: HTML → Markdown plus the lane,
/// asset plan, and warnings the renderer needs. The payload is already capped
/// by the host (8 MiB HTML), so this parse is bounded.
pub fn h_materialize_paste_artifact<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let text = |key: &str| {
            payload
                .get(key)
                .and_then(|value| value.as_str())
                .map(str::to_string)
        };
        let note_path = text("notePath");
        let extension = text("extension").unwrap_or_else(|| "html".to_string());
        let content = text("content").unwrap_or_default();
        if !matches!(extension.as_str(), "svg" | "html") {
            return Err(napi::Error::from_reason(
                "paste artifact must be svg or html".to_string(),
            ));
        }
        let name = format!(
            "pasted-{}.{extension}",
            if extension == "svg" {
                "chart"
            } else {
                "widget"
            }
        );
        let result = crate::commands::paste::materialize_artifact(
            &name,
            content.as_bytes(),
            note_path.as_deref(),
            &st,
        )
        .map_err(napi::Error::from_reason)?;
        Ok(serde_json::json!({ "path": result.path, "name": result.name }))
    })
}

pub fn h_normalize_paste<'a>(
    _st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let text = |key: &str| {
            payload
                .get(key)
                .and_then(|value| value.as_str())
                .map(str::to_string)
        };
        let input = basalt_paste::PasteInput {
            html: text("html"),
            plain: text("plain").unwrap_or_default(),
            source_url: text("sourceUrl").or_else(|| text("source_url")),
            options: basalt_paste::PasteOptions::default(),
        };
        let pasting = basalt_paste::normalize(&input);
        let lane = match pasting.lane {
            basalt_paste::Lane::Markdown => "markdown",
            basalt_paste::Lane::InlineHtml => "inlineHtml",
            basalt_paste::Lane::SvgAsset => "svgAsset",
            basalt_paste::Lane::WidgetAsset => "widgetAsset",
        };
        Ok(serde_json::json!({
            "markdown": pasting.markdown,
            "lane": lane,
            "artifact": pasting.artifact.as_ref().map(|artifact| serde_json::json!({
                "extension": artifact.extension,
                "content": artifact.content,
            })),
            "assets": pasting
                .assets
                .iter()
                .map(|asset| serde_json::json!({ "url": asset.url, "alt": asset.alt }))
                .collect::<Vec<_>>(),
            "islands": pasting
                .islands
                .iter()
                .map(|island| serde_json::json!({
                    "extension": island.extension,
                    "content": island.content,
                }))
                .collect::<Vec<_>>(),
            "warnings": pasting
                .warnings
                .iter()
                .map(|warning| warning.message.clone())
                .collect::<Vec<_>>(),
        }))
    })
}

pub fn h_create_base_item<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let view = payload
            .get("view")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        Ok(serde_json::to_value(create_base_item(path, view, st)?)?)
    })
}

pub fn h_create_base<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let parent = payload
            .get("parent")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        Ok(serde_json::to_value(create_base(parent, st)?)?)
    })
}

pub fn h_open_base<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        Ok(Value::String(open_base(path, st)?))
    })
}

pub fn h_save_base<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let content = payload
            .get("content")
            .and_then(|v| v.as_str())
            .ok_or_else(|| napi::Error::from_reason("Missing 'content'"))?
            .to_string();
        Ok(serde_json::to_value(save_base(path, content, st)?)?)
    })
}

pub fn h_patch_base<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let patch = payload
            .get("patch")
            .cloned()
            .ok_or_else(|| napi::Error::from_reason("Missing 'patch'"))?;
        let patch: basalt_bases::BaseConfigPatch =
            serde_json::from_value(patch).map_err(|e| napi::Error::from_reason(e.to_string()))?;
        Ok(serde_json::to_value(patch_base(path, patch, st)?)?)
    })
}

pub fn h_run_base<'a>(
    st: State<'a, crate::AppState>,
    payload: Value,
) -> BoxFuture<'a, napi::Result<Value>> {
    Box::pin(async move {
        let path = payload
            .get("path")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let view = payload
            .get("view")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let page = payload.get("page").and_then(|v| v.as_u64()).map(|n| n as usize);
        let page_size = payload
            .get("pageSize")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize);
        let search = payload
            .get("search")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        Ok(serde_json::to_value(run_base(path, view, page, page_size, search, st)?)?)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;
    use std::time::SystemTime;

    #[test]
    fn payload_u64_reads_strings_numbers_and_float_coercions() {
        let payload = serde_json::json!({
            "text": "1763489946123",
            "integer": 42,
            "float": 1763489946123.0,
            "fraction": 1763489946123.5,
            "lossy_literal": 9_007_199_254_740_993.0,
            "bad": "nope",
        });
        assert_eq!(payload_u64(&payload, "text"), Some(1_763_489_946_123));
        assert_eq!(payload_u64(&payload, "integer"), Some(42));
        assert_eq!(payload_u64(&payload, "float"), Some(1_763_489_946_123));
        assert_eq!(payload_u64(&payload, "fraction"), None);
        // The literal lost precision when serde_json parsed it; the received
        // float (2^53) round-trips exactly, so it is a valid u64 payload.
        assert_eq!(
            payload_u64(&payload, "lossy_literal"),
            Some(9_007_199_254_740_992)
        );
        assert_eq!(payload_u64(&payload, "bad"), None);
        assert_eq!(payload_u64(&payload, "missing"), None);
    }

    /// Byte content, mtime, and vault metadata for a note autosave would touch.
    /// A rejected save must leave all three identical.
    fn note_state(
        path: &std::path::Path,
        state: &crate::AppState,
        vault_key: &str,
    ) -> (String, SystemTime, Option<basalt_types::FileMetadata>) {
        let bytes = std::fs::read_to_string(path).expect("read note bytes");
        let mtime = std::fs::metadata(path)
            .and_then(|meta| meta.modified())
            .expect("note mtime");
        let metadata = state
            .session()
            .expect("session")
            .vault
            .read()
            .metadata(vault_key)
            .cloned();
        (bytes, mtime, metadata)
    }

    /// A payload without `content` used to become `""`, truncating the note
    /// through `atomic_write_file`. It must be rejected before any write, and
    /// nothing about the note may change — bytes, mtime, or vault metadata.
    #[test]
    fn save_note_without_content_is_rejected_and_leaves_the_note_untouched() {
        let (root, state) = temp_vault();
        // `temp_vault` indexes this note, so a metadata change would be visible.
        let target = root.join("a.md");
        let key = target.to_string_lossy().to_string();
        let before = note_state(&target, &state, &key);
        assert!(before.2.is_some(), "the note is indexed before the call");

        let payload = serde_json::json!({ "path": target.to_string_lossy() });
        let error = futures::executor::block_on(h_save_note(crate::State(&state), payload))
            .expect_err("missing content must not write");
        assert!(error.to_string().contains("content"), "got {error}");

        assert_eq!(note_state(&target, &state, &key), before);
    }

    /// `write_file` shares this handler; a non-string `content` is equally a
    /// caller bug and must not coerce to an empty body.
    #[test]
    fn save_note_with_non_string_content_is_rejected() {
        let (root, state) = temp_vault();
        let target = root.join("a.md");
        let key = target.to_string_lossy().to_string();
        let before = note_state(&target, &state, &key);

        let payload = serde_json::json!({
            "path": target.to_string_lossy(),
            "content": 7,
        });
        let error = futures::executor::block_on(h_save_note(crate::State(&state), payload))
            .expect_err("non-string content must not write");
        assert!(error.to_string().contains("string"), "got {error}");

        assert_eq!(note_state(&target, &state, &key), before);
    }
}
