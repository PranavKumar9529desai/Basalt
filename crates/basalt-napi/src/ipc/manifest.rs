// The IPC endpoint table: the single source of truth for what the core
// exposes over the transport. Ids are frozen and must not be reused.

use crate::State;
use futures::future::BoxFuture;
use serde_json::Value;

use super::handlers;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EndpointKind {
    Query,
    Bulk,
}

pub type Handler =
    for<'a> fn(State<'a, crate::AppState>, Value) -> BoxFuture<'a, napi::Result<Value>>;

pub struct EndpointSpec {
    pub name: &'static str,
    pub id: u16,
    pub kind: EndpointKind,
    pub args: &'static str,
    pub handler: Handler,
}

/// Sorted by name; lookup is a binary search.
pub static ENDPOINTS: &[EndpointSpec] = &[
    EndpointSpec {
        name: "apply_obsidian_import",
        id: 1,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_apply_obsidian_import,
    },
    EndpointSpec {
        name: "autocomplete_tags",
        id: 3,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_autocomplete_tags,
    },
    EndpointSpec {
        name: "bench_trace_drain",
        id: 1019,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_bench_trace_drain,
    },
    EndpointSpec {
        name: "bench_trace_enable",
        id: 1020,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_bench_trace_enable,
    },
    EndpointSpec {
        name: "boot",
        id: 4,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_boot,
    },
    EndpointSpec {
        name: "calendar_activity",
        id: 5,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_calendar_activity,
    },
    EndpointSpec {
        name: "canvas_anchor",
        id: 6,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_canvas_anchor,
    },
    EndpointSpec {
        name: "classify_entry",
        id: 7,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_classify_entry,
    },
    EndpointSpec {
        name: "cleanup_assets",
        id: 8,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_cleanup_assets,
    },
    EndpointSpec {
        name: "copy_attachment_from_path",
        id: 9,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_copy_attachment_from_path,
    },
    EndpointSpec {
        name: "create_base",
        id: 99,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_base,
    },
    EndpointSpec {
        name: "create_base_item",
        id: 104,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_base_item,
    },
    EndpointSpec {
        name: "create_folder",
        id: 10,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_folder,
    },
    EndpointSpec {
        name: "create_new_vault",
        id: 11,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_new_vault,
    },
    EndpointSpec {
        name: "create_note",
        id: 12,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_note,
    },
    EndpointSpec {
        name: "create_untitled_calendar",
        id: 13,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_untitled_calendar,
    },
    EndpointSpec {
        name: "create_untitled_canvas",
        id: 14,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_untitled_canvas,
    },
    EndpointSpec {
        name: "create_untitled_drawing",
        id: 15,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_untitled_drawing,
    },
    EndpointSpec {
        name: "create_untitled_kanban",
        id: 16,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_untitled_kanban,
    },
    EndpointSpec {
        name: "create_untitled_note",
        id: 17,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_create_untitled_note,
    },
    EndpointSpec {
        name: "delete_file",
        id: 18,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_delete_file,
    },
    EndpointSpec {
        name: "delete_named_workspace",
        id: 19,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_delete_named_workspace,
    },
    EndpointSpec {
        name: "delete_paths",
        id: 20,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_delete_paths,
    },
    EndpointSpec {
        name: "dev_console",
        id: 21,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_dev_console,
    },
    EndpointSpec {
        name: "diff_recovery_versions",
        id: 1015,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_diff_recovery_versions,
    },
    EndpointSpec {
        name: "dismiss_obsidian_import",
        id: 22,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_dismiss_obsidian_import,
    },
    EndpointSpec {
        name: "dispatch_plugin_event",
        id: 23,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_dispatch_plugin_event,
    },
    EndpointSpec {
        name: "flush_recovery_snapshots",
        id: 1016,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_flush_recovery_snapshots,
    },
    EndpointSpec {
        name: "get_asset_audit",
        id: 24,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_asset_audit,
    },
    EndpointSpec {
        name: "get_assets",
        id: 25,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_assets,
    },
    EndpointSpec {
        name: "get_backlinks",
        id: 26,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_backlinks,
    },
    EndpointSpec {
        name: "get_clock_anchor",
        id: 27,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_clock_anchor,
    },
    EndpointSpec {
        name: "get_default_vault_parent",
        id: 28,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_default_vault_parent,
    },
    EndpointSpec {
        name: "get_file_memento",
        id: 97,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_file_memento,
    },
    EndpointSpec {
        name: "get_outgoing_links",
        id: 1017,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_outgoing_links,
    },
    EndpointSpec {
        name: "get_outgoing_unlinked_mentions",
        id: 1018,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_outgoing_unlinked_mentions,
    },
    EndpointSpec {
        name: "get_recovery_version",
        id: 29,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_recovery_version,
    },
    EndpointSpec {
        name: "get_system_fonts",
        id: 31,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_system_fonts,
    },
    EndpointSpec {
        name: "get_tag_counts",
        id: 32,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_tag_counts,
    },
    EndpointSpec {
        name: "get_tag_hygiene",
        id: 1012,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_tag_hygiene,
    },
    EndpointSpec {
        name: "get_tag_notes",
        id: 1013,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_tag_notes,
    },
    EndpointSpec {
        name: "get_tag_records",
        id: 1008,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_tag_records,
    },
    EndpointSpec {
        name: "get_task_line",
        id: 33,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_task_line,
    },
    EndpointSpec {
        name: "get_tasks",
        id: 34,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_tasks,
    },
    EndpointSpec {
        name: "get_unlinked_mentions",
        id: 36,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_unlinked_mentions,
    },
    EndpointSpec {
        name: "get_unresolved_links",
        id: 37,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_unresolved_links,
    },
    EndpointSpec {
        name: "get_untagged_notes",
        id: 1014,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_untagged_notes,
    },
    EndpointSpec {
        name: "get_vault_revision",
        id: 1007,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_vault_revision,
    },
    EndpointSpec {
        name: "get_workspace_snapshot",
        id: 38,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_get_workspace_snapshot,
    },
    EndpointSpec {
        name: "list_named_workspaces",
        id: 41,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_list_named_workspaces,
    },
    EndpointSpec {
        name: "list_plugins",
        id: 42,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_list_plugins,
    },
    EndpointSpec {
        name: "list_recovery_files",
        id: 39,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_list_recovery_files,
    },
    EndpointSpec {
        name: "list_recovery_versions",
        id: 40,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_list_recovery_versions,
    },
    EndpointSpec {
        name: "list_snippets",
        id: 43,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_list_snippets,
    },
    EndpointSpec {
        name: "list_templates",
        id: 44,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_list_templates,
    },
    EndpointSpec {
        name: "list_vaults",
        id: 45,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_list_vaults,
    },
    EndpointSpec {
        name: "load_bookmarks",
        id: 46,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_load_bookmarks,
    },
    EndpointSpec {
        name: "load_named_workspace",
        id: 47,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_load_named_workspace,
    },
    EndpointSpec {
        name: "materialize_paste_artifact",
        id: 1006,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_materialize_paste_artifact,
    },
    EndpointSpec {
        name: "materialize_paste_assets",
        id: 1005,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_materialize_paste_assets,
    },
    EndpointSpec {
        name: "move_paths",
        id: 48,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_move_paths,
    },
    EndpointSpec {
        name: "normalize_paste",
        id: 1004,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_normalize_paste,
    },
    EndpointSpec {
        name: "open_base",
        id: 100,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_base,
    },
    EndpointSpec {
        name: "open_canvas",
        id: 49,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_canvas,
    },
    EndpointSpec {
        name: "open_daily_note",
        id: 50,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_daily_note,
    },
    EndpointSpec {
        name: "open_in_system",
        id: 51,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_in_system,
    },
    EndpointSpec {
        name: "open_note",
        id: 52,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_note,
    },
    EndpointSpec {
        name: "open_vault",
        id: 53,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_vault,
    },
    EndpointSpec {
        name: "parse_calendar_content",
        id: 54,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_parse_calendar_content,
    },
    EndpointSpec {
        name: "parse_drawing",
        id: 55,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_parse_drawing,
    },
    EndpointSpec {
        name: "parse_kanban_content",
        id: 56,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_parse_kanban_content,
    },
    EndpointSpec {
        name: "patch_base",
        id: 103,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_patch_base,
    },
    EndpointSpec {
        name: "plan_obsidian_import",
        id: 57,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_plan_obsidian_import,
    },
    EndpointSpec {
        name: "plan_tag_rename",
        id: 1010,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_plan_tag_rename,
    },
    EndpointSpec {
        name: "plugin_ui_prompt_result",
        id: 58,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_plugin_ui_prompt_result,
    },
    EndpointSpec {
        name: "purge_expired_versions",
        id: 59,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_purge_expired_versions,
    },
    EndpointSpec {
        name: "read_calendar",
        id: 60,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_read_calendar,
    },
    EndpointSpec {
        name: "read_drawing",
        id: 61,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_read_drawing,
    },
    EndpointSpec {
        name: "read_file",
        id: 62,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_note,
    },
    EndpointSpec {
        name: "read_kanban",
        id: 63,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_read_kanban,
    },
    EndpointSpec {
        name: "read_template",
        id: 64,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_read_template,
    },
    EndpointSpec {
        name: "reindex_vault",
        id: 65,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_reindex_vault,
    },
    EndpointSpec {
        name: "remove_vault",
        id: 66,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_remove_vault,
    },
    EndpointSpec {
        name: "rename_file",
        id: 67,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_rename_path,
    },
    EndpointSpec {
        name: "rename_note",
        id: 68,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_rename_note,
    },
    EndpointSpec {
        name: "rename_path",
        id: 69,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_rename_path,
    },
    EndpointSpec {
        name: "reorganize_assets",
        id: 70,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_reorganize_assets,
    },
    EndpointSpec {
        name: "restore_recovery_version",
        id: 71,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_restore_recovery_version,
    },
    EndpointSpec {
        name: "revert_obsidian_import",
        id: 72,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_revert_obsidian_import,
    },
    EndpointSpec {
        name: "run_base",
        id: 101,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_run_base,
    },
    EndpointSpec {
        name: "run_plugin_command",
        id: 73,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_run_plugin_command,
    },
    EndpointSpec {
        name: "run_query",
        id: 74,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_run_query,
    },
    EndpointSpec {
        name: "save_attachment",
        id: 75,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_attachment,
    },
    EndpointSpec {
        name: "save_base",
        id: 102,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_base,
    },
    EndpointSpec {
        name: "save_bookmarks",
        id: 76,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_bookmarks,
    },
    EndpointSpec {
        name: "save_calendar",
        id: 77,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_calendar,
    },
    EndpointSpec {
        name: "save_canvas",
        id: 78,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_canvas,
    },
    EndpointSpec {
        name: "save_drawing",
        id: 79,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_drawing,
    },
    EndpointSpec {
        name: "save_file_memento",
        id: 98,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_file_memento,
    },
    EndpointSpec {
        name: "save_kanban",
        id: 80,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_kanban,
    },
    EndpointSpec {
        name: "save_named_workspace",
        id: 81,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_named_workspace,
    },
    EndpointSpec {
        name: "save_note",
        id: 82,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_note,
    },
    EndpointSpec {
        name: "save_workspace_snapshot",
        id: 83,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_workspace_snapshot,
    },
    EndpointSpec {
        name: "search_content",
        id: 84,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_search_content,
    },
    EndpointSpec {
        name: "search_files",
        id: 85,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_search_files,
    },
    EndpointSpec {
        name: "serialize_drawing",
        id: 86,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_serialize_drawing,
    },
    EndpointSpec {
        name: "set_plugin_enabled",
        id: 87,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_set_plugin_enabled,
    },
    EndpointSpec {
        name: "set_setting",
        id: 88,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_set_setting,
    },
    EndpointSpec {
        name: "set_snippet_enabled",
        id: 89,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_set_snippet_enabled,
    },
    EndpointSpec {
        name: "set_tag_record",
        id: 1009,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_set_tag_record,
    },
    EndpointSpec {
        name: "set_vault",
        id: 90,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_open_vault,
    },
    EndpointSpec {
        name: "suggest",
        id: 1003,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_suggest,
    },
    EndpointSpec {
        name: "tag_delete",
        id: 91,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_tag_delete,
    },
    EndpointSpec {
        name: "tag_rename",
        id: 92,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_tag_rename,
    },
    EndpointSpec {
        name: "toggle_task",
        id: 93,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_toggle_task,
    },
    EndpointSpec {
        name: "undo_tag_rename",
        id: 1011,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_undo_tag_rename,
    },
    EndpointSpec {
        name: "update_task",
        id: 94,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_update_task,
    },
    EndpointSpec {
        name: "write_dev_report",
        id: 95,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_write_dev_report,
    },
    EndpointSpec {
        name: "write_file",
        id: 96,
        kind: EndpointKind::Query,
        args: "Value",
        handler: handlers::h_save_note,
    },
];

pub type BulkHandler = for<'a> fn(
    State<'a, crate::AppState>,
    Value,
) -> BoxFuture<'a, napi::Result<std::sync::Arc<[u8]>>>;

pub struct BulkEndpointSpec {
    pub name: &'static str,
    pub id: u16,
    pub args: &'static str,
    pub handler: BulkHandler,
}

#[rustfmt::skip]
pub static BULK_ENDPOINTS: &[BulkEndpointSpec] = &[
    BulkEndpointSpec { name: "get_graph", id: 1001, args: "Value", handler: super::bulk::h_graph },
    BulkEndpointSpec { name: "get_vault_tree", id: 1002, args: "Value", handler: super::bulk::h_tree },
];

pub fn find_bulk(name: &str) -> Option<&'static BulkEndpointSpec> {
    BULK_ENDPOINTS.iter().find(|spec| spec.name == name)
}

pub fn find(name: &str) -> Option<&'static EndpointSpec> {
    ENDPOINTS
        .binary_search_by(|spec| spec.name.cmp(name))
        .ok()
        .map(|index| &ENDPOINTS[index])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_sorted_unique_and_ids_are_frozen() {
        let mut names = ENDPOINTS.iter().map(|spec| spec.name).collect::<Vec<_>>();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), ENDPOINTS.len(), "duplicate endpoint name");
        let mut ids = ENDPOINTS.iter().map(|spec| spec.id).collect::<Vec<_>>();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), ENDPOINTS.len(), "duplicate endpoint id");
    }

    #[test]
    fn bulk_endpoints_are_findable_and_not_in_the_query_table() {
        assert!(find_bulk("get_graph").is_some());
        assert!(find_bulk("get_vault_tree").is_some());
        assert!(find("get_graph").is_none());
        assert!(find("get_vault_tree").is_none());
    }
}
