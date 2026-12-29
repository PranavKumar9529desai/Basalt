pub mod args;
pub mod assets;
pub mod bookmarks;
pub mod bases;
pub mod boot;
pub mod calendar;
pub mod canvas;
pub mod common;
pub mod dailies;
pub mod dev;
pub mod drawing;
pub mod entry;
pub mod event_calendar;
pub mod files;
pub mod folder_view;
pub mod folders;
pub mod fonts;
pub mod graph_session;
pub mod hotkeys;
pub mod kanban;
pub mod links;
pub mod metadata_bundle;
pub mod notes;
pub mod onboarding;
pub mod paste;
pub mod plugins;
pub mod query;
pub mod recovery;
pub mod router;
pub mod search;
pub mod settings;
pub mod tasks;
pub mod templates;
pub mod vault;
pub mod vault_registry;
pub mod workspace;

/// Serializes the few tests that swap the process-global `AppState` session.
#[cfg(test)]
pub(super) static GLOBAL_SESSION_TEST_LOCK: std::sync::Mutex<()> =
    std::sync::Mutex::new(());

pub use bookmarks::{load_bookmarks, save_bookmarks};
pub use boot::set_vault::set_vault;
pub use boot::{boot, clear_vault, create_new_vault, get_default_vault_parent};
pub use dev::{dev_console, get_clock_anchor, write_dev_report};
pub use hotkeys::{load_hotkeys, save_hotkeys};
pub use query::run_query;

pub use files::{
    duplicate_file, open_note, open_note_bundle, open_note_with_rev, save_conflict_copy, save_note,
    save_note_with_rev, DuplicateFileResult, OpenNoteBundleResult, OpenNoteResult,
    SaveConflictCopyResult,
    SaveNoteResult,
};
pub use notes::{
    autocomplete_tags, create_note, create_untitled_note, get_backlinks, get_backlinks_async,
    get_tag_counts,
    get_tag_hygiene, get_tag_notes, get_tag_records, get_untagged_notes, plan_tag_rename,
    rename_note, set_tag_record, tag_delete, tag_rename, undo_tag_rename,
};
pub use onboarding::{
    apply_obsidian_import, dismiss_obsidian_import, plan_obsidian_import, revert_obsidian_import,
};
pub use paste::{materialize_paste_assets, MaterializeAsset, MaterializedAsset};
pub use plugins::{
    dispatch_plugin_event, list_plugins, plugin_ui_prompt_result, run_plugin_command,
    set_plugin_enabled,
};

pub use folders::{
    create_folder, finalize_delete_paths, move_paths, prepare_delete_paths, rename_path,
    PrepareDeleteResult,
};

pub use assets::{
    copy_attachment_from_path, get_assets, get_orphaned_attachments, save_attachment,
};
pub use bases::{
    create_base, create_base_item, open_base, open_base_with_rev, patch_base, run_base, save_base,
    CreateBaseItemResult, CreateBaseResult, SaveBaseResult,
};
pub use folder_view::{patch_folder_view, reset_folder_view, run_folder_view_window};
pub use calendar::calendar_activity;
pub use canvas::{
    canvas_anchor, create_untitled_canvas, open_canvas, open_canvas_with_rev, save_canvas,
};
pub use dailies::open_daily_note;
pub use drawing::{
    create_untitled_drawing, parse_drawing, read_drawing, read_drawing_with_rev, save_drawing,
    serialize_drawing,
};
pub use entry::{classify_entry, resolve_system_open_path};
pub use event_calendar::{
    create_untitled_calendar, parse_calendar_content, read_calendar, read_calendar_with_rev,
    save_calendar,
};
pub use fonts::get_system_fonts;
pub use graph_session::{
    graph_session_close, graph_session_open, graph_session_step, GraphColorGroupRule,
    GraphForcesArgs, GraphPinArgs, GraphSessionCloseArgs, GraphSessionOpenArgs,
    GraphSessionStepArgs,
};
pub use kanban::{
    create_untitled_kanban, parse_kanban_content, read_kanban, read_kanban_with_rev, save_kanban,
};
pub use links::{
    get_outgoing_links, get_outgoing_links_async, get_outgoing_unlinked_mentions,
    get_unlinked_mentions, get_unresolved_links,
};
pub use metadata_bundle::{
    get_metadata_bundle, open_canvas_with_rev_bundle, read_calendar_with_rev_bundle,
    read_drawing_with_rev_bundle, read_kanban_with_rev_bundle, save_attachment_bytes,
    save_calendar_bytes, save_canvas_bytes, save_drawing_bytes, save_kanban_bytes,
    save_note_with_rev_bytes, DocumentRevision, MetadataBundleArgs, MetadataBundleResult,
    NoteHeading, NoteOutline, SaveAttachmentBytesArgs,
};
pub use recovery::{
    diff_recovery_versions, flush_recovery_snapshots, get_recovery_version, list_recovery_files,
    list_recovery_versions, purge_expired_versions, restore_recovery_version,
};
pub use router::{
    cached_binary, route_framed, route_framed_with_options, route_invoke, route_invoke_binary,
    route_invoke_bytes_coded, route_invoke_coded, FramedDispatchResult,
};
pub use search::{search_content, search_files, set_plugin_leaf_extensions, suggest};
pub use settings::{list_snippets, set_setting, set_snippet_enabled};
pub use tasks::{get_task_line, get_tasks, toggle_task, update_task};
pub use templates::{list_templates, read_template};
pub use vault::{
    get_vault_revision, get_vault_tree, reindex_vault,
    VaultRevision,
};
pub use vault_registry::{list_vaults, remove_vault};
pub use workspace::{
    delete_named_workspace, get_file_view_state, get_workspace_snapshot, list_named_workspaces,
    load_named_workspace, save_file_view_state, save_named_workspace, save_workspace_state,
};
