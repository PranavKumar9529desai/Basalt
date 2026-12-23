use super::contract::{BulkEndpointSpec, ByteEndpointSpec, EndpointSpec};
use crate::commands;
use crate::commands::args::{
    ApplyObsidianImportArgs, BookmarksArgs, CalendarActivityArgs, CanvasAnchorArgs, ContentArgs,
    CopyAttachmentFromPathArgs, CountResult, CreateBaseItemArgs, CreateEntryArgs,
    CreateNewVaultArgs, DevConsoleArgs, DiffRecoveryArgs, DispatchPluginEventArgs, EmptyArgs,
    EnabledArgs, ExpectedGenerationArgs, FinalizeDeletePathsArgs, GetVaultTreeArgs, IdArgs,
    JsonValue, LineArgs,
    MaterializePasteArtifactArgs, MaterializePasteAssetsArgs, MovePathsArgs, NameArgs,
    NormalizePasteArgs, NormalizePasteResult, OpenDailyNoteArgs, ParentArgs, PasteArtifact,
    PasteArtifactResult,
    PasteAsset, PasteIsland, PasteLane, PatchBaseArgs, PathArgs, PathsArgs, PlanObsidianImportArgs,
    PluginLeafExtensionsArgs, PluginLeafExtensionsResult, PluginUiPromptResultArgs, PrefixArgs,
    QueryArgs, RecoveryVersionArgs, RenamePathArgs,
    RunBaseArgs, RunPluginCommandArgs, SaveAttachmentArgs, SaveBaseArgs, SaveCalendarArgs,
    SaveCanvasArgs,
    SaveDrawingArgs,
    SaveFileViewStateArgs, SaveKanbanArgs, SaveNamedWorkspaceArgs, SaveNoteArgs,
    SaveNoteWithRevArgs, SaveWorkspaceStateArgs, SearchContentArgs, SearchFilesArgs,
    SerializeDrawingArgs, SetSettingArgs, SetSnippetEnabledArgs, SuccessResult, SuggestArgs,
    TagDeleteArgs, TagNotesArgs, TagRenameArgs, ToggleTaskArgs, WriteDevReportArgs,
};
use crate::commands::args::ExpectedRev;
use crate::{
    async_ep, bulk_async_ep, bulk_sync_ep, bytes_ep, coded_async_ep, coded_ep, heavy_ep,
    heavy_text_ep, heavy_unit_ep, sync_ep, sync_unit_ep,
};

/// Sorted by name; lookup is a binary search.
pub static ENDPOINTS: &[EndpointSpec] = &[
    async_ep!("apply_obsidian_import", ApplyObsidianImportArgs, commands::onboarding::AppliedReport, |st, a| {
        commands::apply_obsidian_import(st, a.expected_generation, a.force)
    }),
    sync_ep!("autocomplete_tags", PrefixArgs, Vec<String>, |st, a| commands::autocomplete_tags(a.prefix, st)),
    sync_unit_ep!("bench_trace_drain", Vec<crate::ipc::trace::RustIpcSpan>, |_st| Ok::<_, crate::error::AppError>(crate::ipc::trace::drain())),
    sync_ep!("bench_trace_enable", EnabledArgs, bool, |_st, a| {
        crate::ipc::trace::set_enabled(a.enabled);
        Ok::<_, crate::error::AppError>(a.enabled)
    }),
    heavy_unit_ep!("boot", commands::boot::BootResult, commands::boot),
    heavy_ep!("calendar_activity", CalendarActivityArgs, std::collections::HashMap<String, commands::calendar::DayActivity>, |st, a| {
        commands::calendar_activity(a.parent, a.date_format, a.year, a.month, st)
    }),
    sync_ep!("canvas_anchor", CanvasAnchorArgs, Option<String>, |_st, a| {
        Ok::<_, crate::error::AppError>(commands::canvas_anchor(a.content, a.line))
    }),
    heavy_ep!("classify_entry", PathArgs, basalt_types::EntryFacts, |st, a| {
        commands::classify_entry(a.path, st)
    }),
    heavy_unit_ep!("cleanup_assets", commands::assets::CleanupResult, commands::cleanup_assets),
    heavy_ep!("copy_attachment_from_path", CopyAttachmentFromPathArgs, commands::assets::SaveAttachmentResult, |st, a| {
        commands::copy_attachment_from_path(a.source_path, a.note_path, st)
    }),
    heavy_ep!("create_base", ParentArgs, commands::bases::CreateBaseResult, |st, a| {
        commands::create_base(a.parent, st)
    }),
    heavy_ep!("create_base_item", CreateBaseItemArgs, commands::bases::CreateBaseItemResult, |st, a| {
        commands::create_base_item(a.path, a.view, st)
    }),
    heavy_ep!("create_folder", CreateEntryArgs, SuccessResult, |st, a| {
        commands::create_folder(a.name, a.parent, st)?;
        Ok(SuccessResult { success: true })
    }),
    async_ep!("create_new_vault", CreateNewVaultArgs, commands::boot::BootResult, commands::create_new_vault),
    heavy_ep!("create_note", CreateEntryArgs, commands::notes::CreateNoteResult, |st, a| {
        commands::create_note(a.name, a.parent, st)
    }),
    heavy_ep!("create_untitled_calendar", ParentArgs, commands::event_calendar::CreateCalendarResult, |st, a| {
        commands::create_untitled_calendar(a.parent, st)
    }),
    heavy_ep!("create_untitled_canvas", ParentArgs, commands::canvas::CreateCanvasResult, |st, a| {
        commands::create_untitled_canvas(a.parent, st)
    }),
    heavy_ep!("create_untitled_drawing", ParentArgs, commands::drawing::CreateDrawingResult, |st, a| {
        commands::create_untitled_drawing(a.parent, st)
    }),
    heavy_ep!("create_untitled_kanban", ParentArgs, commands::kanban::CreateKanbanResult, |st, a| {
        commands::create_untitled_kanban(a.parent, st)
    }),
    heavy_ep!("create_untitled_note", ParentArgs, commands::notes::CreateNoteResult, |st, a| {
        commands::create_untitled_note(a.parent, st)
    }),
    sync_ep!("delete_named_workspace", NameArgs, bool, |st, a| {
        commands::delete_named_workspace(a.name, st)
    }),
    sync_ep!("dev_console", DevConsoleArgs, (), |_st, a| {
        commands::dev_console(a.msg);
        Ok::<_, crate::error::AppError>(())
    }),
    heavy_ep!("diff_recovery_versions", DiffRecoveryArgs, commands::recovery::RecoveryDiff, commands::diff_recovery_versions),
    sync_ep!("dismiss_obsidian_import", ExpectedGenerationArgs, (), |st, a| {
        commands::dismiss_obsidian_import(st, a.expected_generation)
    }),
    async_ep!("dispatch_plugin_event", DispatchPluginEventArgs, (), |st, a| {
        commands::dispatch_plugin_event(a.event, a.payload, st)
    }),
    heavy_ep!("duplicate_file", PathArgs, commands::DuplicateFileResult, |st, a| {
        commands::duplicate_file(a.path, st)
    }),
    heavy_ep!("finalize_delete_paths", FinalizeDeletePathsArgs, SuccessResult, |st, a| {
        commands::finalize_delete_paths(a.plan_id, a.trashed_paths, st)?;
        Ok(SuccessResult { success: true })
    }),
    heavy_unit_ep!("flush_recovery_snapshots", usize, commands::flush_recovery_snapshots),
    heavy_unit_ep!("get_asset_audit", basalt_vault::AssetAuditReport, commands::get_asset_audit),
    heavy_unit_ep!("get_assets", Vec<basalt_types::AssetInfo>, commands::get_assets),
    async_ep!("get_backlinks", PathArgs, Vec<basalt_vault::BacklinkContext>, |st, a| {
        commands::get_backlinks_async(a.path, st)
    }),
    sync_unit_ep!("get_clock_anchor", commands::dev::ClockAnchor, |_st| {
        Ok::<_, crate::error::AppError>(commands::get_clock_anchor())
    }),
    sync_unit_ep!("get_default_vault_parent", Option<String>, |_st| Ok::<_, crate::error::AppError>(commands::get_default_vault_parent())),
    sync_ep!("get_file_view_state", PathArgs, Option<String>, |st, a| {
        commands::get_file_view_state(a.path, st)
    }),
    heavy_ep!("get_metadata_bundle", commands::metadata_bundle::MetadataBundleArgs, commands::metadata_bundle::MetadataBundleResult, commands::get_metadata_bundle),
    async_ep!("get_outgoing_links", PathArgs, Vec<basalt_vault::OutgoingLink>, |st, a| {
        commands::get_outgoing_links_async(a.path, st)
    }),
    heavy_ep!("get_outgoing_unlinked_mentions", PathArgs, Vec<basalt_vault::OutgoingUnlinkedMatch>, |st, a| commands::get_outgoing_unlinked_mentions(a.path, st)),
    heavy_ep!("get_recovery_version", RecoveryVersionArgs, Option<String>, |st, a| {
        commands::get_recovery_version(a.path, a.timestamp.0, st)
    }),
    async_ep!("get_system_fonts", EmptyArgs, Vec<String>, |_st, _a| async move {
        commands::get_system_fonts()
            .await
            .map_err(crate::error::AppError::Other)
    }),
    heavy_unit_ep!("get_tag_counts", Vec<commands::notes::tags::TagCount>, commands::get_tag_counts),
    heavy_unit_ep!("get_tag_hygiene", commands::notes::tag_browse::TagHygiene, commands::get_tag_hygiene),
    sync_ep!("get_tag_notes", TagNotesArgs, Vec<String>, |st, a| commands::get_tag_notes(a.tag, a.include_descendants, st)),
    heavy_unit_ep!("get_tag_records", Vec<crate::workspace::TagRecord>, commands::get_tag_records),
    async_ep!("get_task_line", LineArgs, commands::tasks::TaskLineResult, |st, a| {
        commands::get_task_line(a.path, a.line_number, st)
    }),
    async_ep!("get_tasks", EmptyArgs, basalt_tables::QueryResult, |st, _a| {
        commands::get_tasks(None, st)
    }),
    heavy_ep!("get_unlinked_mentions", PathArgs, Vec<basalt_vault::BacklinkContext>, |st, a| commands::get_unlinked_mentions(a.path, st)),
    heavy_unit_ep!("get_unresolved_links", std::collections::HashMap<String, std::collections::HashMap<String, usize>>, commands::get_unresolved_links),
    heavy_unit_ep!("get_untagged_notes", Vec<String>, commands::get_untagged_notes),
    sync_unit_ep!("get_vault_revision", commands::VaultRevision, commands::get_vault_revision),
    heavy_unit_ep!("get_workspace_snapshot", basalt_types::WorkspaceSnapshot, commands::get_workspace_snapshot),
    sync_ep!("graph_session_close", commands::graph_session::GraphSessionCloseArgs, bool, commands::graph_session::graph_session_close),
    sync_unit_ep!("list_named_workspaces", Vec<String>, commands::list_named_workspaces),
    async_ep!("list_plugins", EmptyArgs, Vec<basalt_plugin_host::PluginInfo>, |st, _a| {
        commands::list_plugins(st)
    }),
    heavy_unit_ep!("list_recovery_files", Vec<String>, commands::list_recovery_files),
    heavy_ep!("list_recovery_versions", PathArgs, Vec<crate::core::workspace::RecoveryVersion>, |st, a| {
        commands::list_recovery_versions(a.path, st)
    }),
    sync_unit_ep!("list_snippets", Vec<crate::core::workspace::SnippetMeta>, commands::list_snippets),
    sync_unit_ep!("list_templates", Vec<String>, commands::list_templates),
    sync_unit_ep!("list_vaults", Vec<crate::config::VaultRegistryEntry>, |st| Ok::<_, crate::error::AppError>(commands::list_vaults(st))),
    sync_unit_ep!("load_bookmarks", JsonValue, |st| {
        commands::load_bookmarks(st).map(JsonValue)
    }),
    sync_unit_ep!("load_hotkeys", JsonValue, |st| {
        commands::load_hotkeys(st).map(JsonValue)
    }),
    sync_ep!("load_named_workspace", NameArgs, Option<JsonValue>, |st, a| {
        commands::load_named_workspace(a.name, st).map(|opt| opt.map(JsonValue))
    }),
    heavy_ep!("materialize_paste_artifact", MaterializePasteArtifactArgs, PasteArtifactResult, |st, a| {
        if !matches!(a.extension.as_str(), "svg" | "html") {
            Err(crate::error::AppError::Validation(
                "paste artifact must be svg or html".to_string(),
            ))
        } else {
            let name = format!(
                "pasted-{}.{}",
                if a.extension == "svg" { "chart" } else { "widget" },
                a.extension
            );
            let result = commands::paste::materialize_artifact(
                &name,
                a.content.as_bytes(),
                a.note_path.as_deref(),
                st,
            )
            .map_err(crate::error::AppError::Other)?;
            Ok(PasteArtifactResult {
                path: result.path,
                name: result.name,
            })
        }
    }),
    async_ep!("materialize_paste_assets", MaterializePasteAssetsArgs, Vec<commands::paste::MaterializedAsset>, |_st, a| async move {
        Ok::<_, crate::error::AppError>(commands::materialize_paste_assets(a.note_path, a.assets).await)
    }),
    heavy_ep!("move_paths", MovePathsArgs, SuccessResult, |st, a| {
        commands::move_paths(a.source_paths, a.destination_rel_path, st)?;
        Ok(SuccessResult { success: true })
    }),
    heavy_ep!("mutate_base_properties", commands::bases::MutateBasePropertiesArgs, commands::bases::MutateBasePropertiesResult, |st, a| {
        commands::bases::mutate_base_properties(a.mutations, st)
    }),
    heavy_ep!("normalize_paste", NormalizePasteArgs, NormalizePasteResult, |_st, a| {
        let input = basalt_paste::PasteInput {
            html: a.html,
            plain: a.plain,
            source_url: a.source_url,
            options: basalt_paste::PasteOptions::default(),
        };
        let pasting = basalt_paste::normalize(&input);
        let lane = match pasting.lane {
            basalt_paste::Lane::Markdown => PasteLane::Markdown,
            basalt_paste::Lane::InlineHtml => PasteLane::InlineHtml,
            basalt_paste::Lane::SvgAsset => PasteLane::SvgAsset,
            basalt_paste::Lane::WidgetAsset => PasteLane::WidgetAsset,
        };
        Ok::<_, crate::error::AppError>(NormalizePasteResult {
            markdown: pasting.markdown,
            lane,
            artifact: pasting.artifact.map(|artifact| PasteArtifact {
                extension: artifact.extension.to_string(),
                content: artifact.content,
            }),
            assets: pasting
                .assets
                .into_iter()
                .map(|asset| PasteAsset {
                    url: asset.url,
                    alt: asset.alt,
                })
                .collect(),
            islands: pasting
                .islands
                .into_iter()
                .map(|island| PasteIsland {
                    extension: island.extension.to_string(),
                    content: island.content,
                })
                .collect(),
            warnings: pasting.warnings.into_iter().map(|w| w.message).collect(),
        })
    }),
    heavy_ep!("open_base", PathArgs, String, |st, a| commands::open_base(a.path, st)),
    heavy_ep!("open_base_with_rev", PathArgs, commands::bases::OpenBaseWithRevResult, |st, a| {
        commands::open_base_with_rev(a.path, st)
    }),
    heavy_text_ep!("open_canvas", "open_canvas", PathArgs, |st, a| {
        commands::open_canvas(a.path, st)
    }),
    heavy_ep!("open_canvas_with_rev", PathArgs, commands::OpenNoteResult, |st, a| {
        commands::open_canvas_with_rev(a.path, st)
    }),
    heavy_ep!("open_daily_note", OpenDailyNoteArgs, commands::notes::CreateNoteResult, |st, a| {
        commands::open_daily_note(a.parent, a.name, a.content, st)
    }),
    heavy_text_ep!("open_note", "read_file", PathArgs, commands::open_note),
    heavy_ep!("open_note_bundle", PathArgs, commands::OpenNoteBundleResult, commands::open_note_bundle),
    heavy_ep!("open_note_with_rev", PathArgs, commands::OpenNoteResult, commands::open_note_with_rev),
    async_ep!("open_vault", PathArgs, commands::boot::BootResult, |st, a| commands::set_vault(a.path, st)),
    heavy_ep!("parse_calendar_content", ContentArgs, basalt_calendar::CalendarModel, |_st, a| {
        commands::parse_calendar_content(a.content)
    }),
    heavy_ep!("parse_drawing", ContentArgs, basalt_drawing::DrawingPayload, |_st, a| {
        Ok::<_, crate::error::AppError>(commands::parse_drawing(a.content))
    }),
    heavy_ep!("parse_kanban_content", ContentArgs, basalt_kanban::KanbanBoard, |_st, a| {
        commands::parse_kanban_content(a.content)
    }),
    heavy_ep!("patch_base", PatchBaseArgs, commands::bases::SaveBaseResult, |st, a| {
        commands::patch_base(a.path, a.patch, ExpectedRev::from_wire(&a.expected_rev), st)
    }),
    heavy_ep!("patch_base_and_query", commands::bases::PatchBaseAndQueryArgs, commands::bases::PatchBaseAndQueryResult, |st, a| {
        commands::bases::patch_base_and_query(a.path, a.patch, a.count, a.search, ExpectedRev::from_wire(&a.expected_rev), st)
    }),
    heavy_ep!("patch_folder_view", commands::folder_view::PatchFolderViewArgs, basalt_folder_view::FolderViewResult, |st, a| {
        commands::patch_folder_view(a, st)
    }),
    async_ep!("plan_obsidian_import", PlanObsidianImportArgs, commands::onboarding::ObsidianImportStatus, |st, a| {
        commands::plan_obsidian_import(st, a.force)
    }),
    heavy_ep!("plan_tag_rename", TagRenameArgs, commands::notes::tags::TagRenamePlan, |st, a| {
        commands::plan_tag_rename(a.old_tag, a.new_tag, st)
    }),
    sync_ep!("plugin_ui_prompt_result", PluginUiPromptResultArgs, (), |st, a| {
        commands::plugin_ui_prompt_result(a.prompt_id.0, a.value, st)
    }),
    sync_ep!("prepare_delete_paths", PathsArgs, commands::PrepareDeleteResult, |st, a| {
        commands::prepare_delete_paths(a.paths, st)
    }),
    heavy_unit_ep!("purge_expired_versions", usize, commands::purge_expired_versions),
    heavy_ep!("read_calendar", PathArgs, basalt_calendar::CalendarModel, |st, a| {
        commands::read_calendar(a.path, st)
    }),
    heavy_ep!("read_calendar_with_rev", PathArgs, commands::event_calendar::ReadCalendarWithRevResult, |st, a| {
        commands::read_calendar_with_rev(a.path, st)
    }),
    heavy_ep!("read_drawing", PathArgs, basalt_drawing::DrawingPayload, |st, a| {
        if !crate::ipc::trace::is_enabled() {
            commands::read_drawing(a.path, st)
        } else {
            let (res, disk_io_us, parse_us) = commands::drawing::read_drawing_timed(a.path, st)?;
            let payload_bytes = res.data_json.len() + res.raw_markdown.len();
            crate::ipc::trace::push(crate::ipc::trace::RustIpcSpan {
                cmd: "read_drawing",
                payload_format: "json",
                payload_bytes,
                lock_wait_us: 0,
                disk_io_us,
                parse_us,
                serialize_us: 0,
                rust_total_us: disk_io_us + parse_us,
            });
            Ok(res)
        }
    }),
    heavy_ep!("read_drawing_with_rev", PathArgs, commands::drawing::ReadDrawingWithRevResult, |st, a| {
        commands::read_drawing_with_rev(a.path, st)
    }),
    heavy_text_ep!("read_file", "read_file", PathArgs, commands::open_note),
    heavy_ep!("read_kanban", PathArgs, basalt_kanban::KanbanBoard, |st, a| {
        commands::read_kanban(a.path, st)
    }),
    heavy_ep!("read_kanban_with_rev", PathArgs, commands::kanban::ReadKanbanWithRevResult, |st, a| {
        commands::read_kanban_with_rev(a.path, st)
    }),
    heavy_ep!("read_template", NameArgs, String, |st, a| {
        commands::read_template(a.name, st)
    }),
    heavy_unit_ep!("reindex_vault", SuccessResult, |st| {
        commands::reindex_vault(st)?;
        Ok::<_, crate::error::AppError>(SuccessResult { success: true })
    }),
    sync_ep!("remove_vault", IdArgs, bool, |st, a| Ok::<_, crate::error::AppError>(commands::remove_vault(a.id, st))),
    heavy_ep!("rename_file", RenamePathArgs, commands::folders::RenamePathResult, |st, a| {
        commands::rename_path(a.path, a.new_name, st)
    }),
    heavy_ep!("rename_note", RenamePathArgs, commands::notes::RenameNoteResult, |st, a| {
        commands::rename_note(a.path, a.new_name, st)
    }),
    heavy_ep!("rename_path", RenamePathArgs, commands::folders::RenamePathResult, |st, a| {
        commands::rename_path(a.path, a.new_name, st)
    }),
    heavy_unit_ep!("reorganize_assets", commands::assets::ReorganizeResult, commands::reorganize_assets),
    heavy_ep!("reset_folder_view", commands::folder_view::ResetFolderViewArgs, basalt_folder_view::FolderViewResult, |st, a| {
        commands::reset_folder_view(a, st)
    }),
    sync_ep!("resolve_system_open_path", PathArgs, String, commands::resolve_system_open_path),
    heavy_ep!("restore_recovery_version", RecoveryVersionArgs, (), |st, a| {
        commands::restore_recovery_version(a.path, a.timestamp.0, st)
    }),
    heavy_ep!("revert_obsidian_import", ExpectedGenerationArgs, commands::onboarding::RevertReport, |st, a| {
        commands::revert_obsidian_import(st, a.expected_generation)
    }),
    heavy_ep!("run_base", RunBaseArgs, basalt_bases::BaseResult, |st, a| {
        commands::run_base(a.path, a.view, a.page, a.page_size, a.search, st)
    }),
    heavy_ep!("run_base_window", commands::bases::RunBaseWindowArgs, basalt_bases::BaseResult, |st, a| {
        commands::bases::run_base_window(a.path, a.view, a.offset, a.count, a.search, st)
    }),
    heavy_ep!("run_folder_view_window", commands::folder_view::RunFolderViewWindowArgs, basalt_folder_view::FolderViewResult, |st, a| {
        commands::run_folder_view_window(a, st)
    }),
    async_ep!("run_plugin_command", RunPluginCommandArgs, (), |st, a| {
        commands::run_plugin_command(a.command_id, st)
    }),
    async_ep!("run_query", QueryArgs, basalt_tables::QueryResult, |st, a| commands::run_query(a.dql, st)),
    heavy_ep!("save_attachment", SaveAttachmentArgs, commands::assets::SaveAttachmentResult, |st, a| {
        commands::save_attachment(a.name, a.data, a.note_path, st)
    }),
    heavy_ep!("save_base", SaveBaseArgs, commands::bases::SaveBaseResult, |st, a| {
        commands::save_base(a.path, a.content, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    sync_ep!("save_bookmarks", BookmarksArgs, (), |st, a| commands::save_bookmarks(st, a.data)),
    heavy_ep!("save_calendar", SaveCalendarArgs, String, |st, a| {
        commands::save_calendar(a.path, a.model, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    heavy_ep!("save_canvas", SaveCanvasArgs, String, |st, a| {
        commands::save_canvas(a.path, a.content, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    heavy_ep!("save_conflict_copy", SaveNoteArgs, commands::SaveConflictCopyResult, commands::save_conflict_copy),
    async_ep!("save_drawing", SaveDrawingArgs, String, |st, a| {
        commands::save_drawing(a.path, a.data_json, a.raw_markdown, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    async_ep!("save_file_view_state", SaveFileViewStateArgs, (), |st, a| {
        commands::save_file_view_state(a.path, a.state, st)
    }),
    sync_ep!("save_hotkeys", BookmarksArgs, (), |st, a| commands::save_hotkeys(st, a.data)),
    heavy_ep!("save_kanban", SaveKanbanArgs, String, |st, a| {
        commands::save_kanban(a.path, a.board, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    sync_ep!("save_named_workspace", SaveNamedWorkspaceArgs, (), |st, a| {
        commands::save_named_workspace(a.name, a.value, st)
    }),
    heavy_ep!("save_note", SaveNoteArgs, String, |st, a| commands::save_note(a.path, a.content, st)),
    heavy_ep!("save_note_with_rev", SaveNoteWithRevArgs, commands::SaveNoteResult, commands::save_note_with_rev),
    async_ep!("save_workspace_state", SaveWorkspaceStateArgs, SuccessResult, commands::save_workspace_state),
    async_ep!("search_content", SearchContentArgs, basalt_types::SearchContentResult, |st, a| async move {
        let options = a.options.and_then(|v| serde_json::from_value(v).ok());
        commands::search_content(st, a.query, a.limit, options, a.channel).await
    }),
    async_ep!("search_files", SearchFilesArgs, Vec<basalt_types::FileResult>, |st, a| {
        commands::search_files(st, a.query, a.limit, a.channel)
    }),
    heavy_ep!("serialize_drawing", SerializeDrawingArgs, String, |_st, a| {
        Ok::<_, crate::error::AppError>(commands::serialize_drawing(a.data_json, a.existing_markdown))
    }),
    async_ep!("set_plugin_enabled", SetSnippetEnabledArgs, Vec<basalt_plugin_host::PluginInfo>, |st, a| {
        commands::set_plugin_enabled(a.id, a.enabled, st)
    }),
    sync_ep!("set_plugin_leaf_extensions", PluginLeafExtensionsArgs, PluginLeafExtensionsResult, |st, a| {
        commands::set_plugin_leaf_extensions(st, a.extensions)
    }),
    sync_ep!("set_setting", SetSettingArgs, (), |st, a| {
        commands::set_setting(a.key, a.value, st)
    }),
    sync_ep!("set_snippet_enabled", SetSnippetEnabledArgs, crate::core::workspace::ThemeBundle, |st, a| {
        commands::set_snippet_enabled(a.id, a.enabled, st)
    }),
    sync_ep!("set_tag_record", crate::workspace::TagRecordPatch, crate::workspace::TagRecord, |st, patch| {
        commands::set_tag_record(patch, st)
    }),
    async_ep!("set_vault", PathArgs, commands::boot::BootResult, |st, a| commands::set_vault(a.path, st)),
    heavy_ep!("suggest", SuggestArgs, Vec<basalt_search::Suggestion>, commands::suggest),
    heavy_ep!("tag_delete", TagDeleteArgs, CountResult, |st, a| {
        let count = commands::tag_delete(a.tag, st)?;
        Ok(CountResult { count })
    }),
    heavy_ep!("tag_rename", TagRenameArgs, CountResult, |st, a| {
        let count = commands::tag_rename(a.old_tag, a.new_tag, st)?;
        Ok(CountResult { count })
    }),
    async_ep!("toggle_task", ToggleTaskArgs, String, |st, a| {
        commands::toggle_task(a.path, a.line_number, a.expected_line, a.status_sequence, st)
    }),
    heavy_unit_ep!("undo_tag_rename", CountResult, |st| {
        let count = commands::undo_tag_rename(st)?;
        Ok::<_, crate::error::AppError>(CountResult { count })
    }),
    async_ep!("update_task", commands::tasks::UpdateTaskInput, (), |st, a| {
        commands::update_task(a, st)
    }),
    sync_ep!("write_dev_report", WriteDevReportArgs, String, |_st, a| {
        commands::write_dev_report(a.file_name, a.contents)
    }),
    heavy_ep!("write_file", SaveNoteArgs, String, |st, a| commands::save_note(a.path, a.content, st)),
];


/// Manifest audit (ADR-0140 decision 9): every endpoint whose body does
/// vault-scale IO or compute. Registration must use the `heavy_*` macros
/// for exactly these names — the router runs them on the blocking pool —
/// so the list of heavy sync handlers is empty by construction and the
/// audit test below pins the two sets together.
pub static HEAVY_ENDPOINTS: &[&str] = &[
    "boot",
    "calendar_activity",
    "classify_entry",
    "cleanup_assets",
    "copy_attachment_from_path",
    "create_base",
    "create_base_item",
    "create_folder",
    "create_note",
    "create_untitled_calendar",
    "create_untitled_canvas",
    "create_untitled_drawing",
    "create_untitled_kanban",
    "create_untitled_note",
    "diff_recovery_versions",
    "duplicate_file",
    "finalize_delete_paths",
    "flush_recovery_snapshots",
    "get_asset_audit",
    "get_assets",
    "get_metadata_bundle",
    "get_outgoing_unlinked_mentions",
    "get_recovery_version",
    "get_tag_counts",
    "get_tag_hygiene",
    "get_tag_records",
    "get_unlinked_mentions",
    "get_unresolved_links",
    "get_untagged_notes",
    "get_workspace_snapshot",
    "list_recovery_files",
    "list_recovery_versions",
    "materialize_paste_artifact",
    "move_paths",
    "mutate_base_properties",
    "normalize_paste",
    "open_base",
    "open_base_with_rev",
    "open_canvas",
    "open_canvas_with_rev",
    "open_daily_note",
    "open_note",
    "open_note_bundle",
    "open_note_with_rev",
    "parse_calendar_content",
    "parse_drawing",
    "parse_kanban_content",
    "patch_base",
    "patch_base_and_query",
    "patch_folder_view",
    "plan_tag_rename",
    "purge_expired_versions",
    "read_calendar",
    "read_calendar_with_rev",
    "read_drawing",
    "read_drawing_with_rev",
    "read_file",
    "read_kanban",
    "read_kanban_with_rev",
    "read_template",
    "reindex_vault",
    "rename_file",
    "rename_note",
    "rename_path",
    "reorganize_assets",
    "reset_folder_view",
    "restore_recovery_version",
    "revert_obsidian_import",
    "run_base",
    "run_base_window",
    "run_folder_view_window",
    "save_attachment",
    "save_base",
    "save_calendar",
    "save_canvas",
    "save_conflict_copy",
    "save_kanban",
    "save_note",
    "save_note_with_rev",
    "serialize_drawing",
    "suggest",
    "tag_delete",
    "tag_rename",
    "undo_tag_rename",
    "write_file",
];

#[rustfmt::skip]
pub static BULK_ENDPOINTS: &[BulkEndpointSpec] = &[
    bulk_sync_ep!("get_vault_tree", GetVaultTreeArgs, crate::commands::get_vault_tree),
    bulk_async_ep!("graph_session_open", commands::graph_session::GraphSessionOpenArgs, crate::commands::graph_session::graph_session_open),
    bulk_async_ep!("graph_session_step", commands::graph_session::GraphSessionStepArgs, crate::commands::graph_session::graph_session_step),
];

pub fn find_bulk(name: &str) -> Option<&'static BulkEndpointSpec> {
    BULK_ENDPOINTS.iter().find(|spec| spec.name == name)
}

/// Coded-envelope twins of query endpoints (ADR-0140 decision 10): the same
/// implementation the legacy table serves, answering `{ ok, value|error }`
/// so `AppError` variants cross as `ErrorCode`s. Expand-phase registry —
/// endpoints join as consumers migrate to the direct transport.
pub static CODED_ENDPOINTS: &[EndpointSpec] = &[
    coded_ep!("get_metadata_bundle", commands::metadata_bundle::MetadataBundleArgs, commands::metadata_bundle::MetadataBundleResult, commands::get_metadata_bundle),
    coded_ep!("save_note_with_rev", SaveNoteWithRevArgs, commands::SaveNoteResult, commands::save_note_with_rev),
    // Document-leaf CAS saves (canvas/kanban/drawing/calendar): the coded twin is
    // what carries `AppError::Conflict` to the direct transport as the
    // `conflict` code the document hook branches on.
    coded_ep!("save_canvas", SaveCanvasArgs, String, |st, a| {
        commands::save_canvas(a.path, a.content, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    coded_ep!("save_kanban", SaveKanbanArgs, String, |st, a| {
        commands::save_kanban(a.path, a.board, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    coded_ep!("save_calendar", SaveCalendarArgs, String, |st, a| {
        commands::save_calendar(a.path, a.model, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    // Base writes: the coded twin carries a revision mismatch as the
    // `conflict` code, like the document-leaf saves above.
    coded_ep!("save_base", SaveBaseArgs, commands::bases::SaveBaseResult, |st, a| {
        commands::save_base(a.path, a.content, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    coded_ep!("patch_base", PatchBaseArgs, commands::bases::SaveBaseResult, |st, a| {
        commands::patch_base(a.path, a.patch, ExpectedRev::from_wire(&a.expected_rev), st)
    }),
    coded_ep!("patch_base_and_query", commands::bases::PatchBaseAndQueryArgs, commands::bases::PatchBaseAndQueryResult, |st, a| {
        commands::bases::patch_base_and_query(a.path, a.patch, a.count, a.search, ExpectedRev::from_wire(&a.expected_rev), st)
    }),
    coded_async_ep!("save_drawing", SaveDrawingArgs, String, |st, a| {
        commands::save_drawing(a.path, a.data_json, a.raw_markdown, ExpectedRev::from_wire(&a.expected_rev), a.force == Some(true), st)
    }),
    // Search queries answer `superseded` for a stale per-channel ticket
    // (ADR-0140 decision 40). The coded twin keeps that typed code on the
    // envelope instead of flattening it through the legacy string fallback.
    coded_async_ep!("search_content", SearchContentArgs, basalt_types::SearchContentResult, |st, a| async move {
        let options = a.options.and_then(|v| serde_json::from_value(v).ok());
        commands::search_content(st, a.query, a.limit, options, a.channel).await
    }),
    coded_async_ep!("search_files", SearchFilesArgs, Vec<basalt_types::FileResult>, |st, a| {
        commands::search_files(st, a.query, a.limit, a.channel)
    }),
];

pub fn find_coded(name: &str) -> Option<&'static EndpointSpec> {
    CODED_ENDPOINTS.iter().find(|spec| spec.name == name)
}

/// Byte-input endpoints: JSON args plus one raw blob (attachments move as
/// raw bytes over the direct port, never base64-in-JSON).
pub static BYTE_ENDPOINTS: &[ByteEndpointSpec] = &[
    bytes_ep!("save_attachment_bytes", commands::metadata_bundle::SaveAttachmentBytesArgs, commands::assets::SaveAttachmentResult, |st, a, b| {
        commands::save_attachment_bytes(st, a, b)
    }),
];

pub fn find_bytes(name: &str) -> Option<&'static ByteEndpointSpec> {
    BYTE_ENDPOINTS.iter().find(|spec| spec.name == name)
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
    fn names_are_sorted_and_unique() {
        let mut names = ENDPOINTS.iter().map(|spec| spec.name).collect::<Vec<_>>();
        let mut sorted = names.clone();
        sorted.sort_unstable();
        assert_eq!(names, sorted, "ENDPOINTS must stay sorted by name");
        names.dedup();
        assert_eq!(names.len(), ENDPOINTS.len(), "duplicate endpoint name");
    }

    #[test]
    fn heavy_audit_matches_registration_exactly() {
        // The audit list is empty of offenders by construction: every
        // heavy endpoint registered blocking, and no other endpoint is.
        let heavy: Vec<&str> = ENDPOINTS
            .iter()
            .filter(|spec| spec.heavy)
            .map(|spec| spec.name)
            .collect();
        let mut sorted = heavy.clone();
        sorted.sort_unstable();
        assert_eq!(heavy, sorted, "HEAVY_ENDPOINTS must stay sorted");
        assert_eq!(
            heavy,
            HEAVY_ENDPOINTS.to_vec(),
            "heavy registrations must match the audit list exactly"
        );
        assert!(find_bulk("get_vault_tree").unwrap().heavy);
        assert!(find_coded("get_metadata_bundle").unwrap().heavy);
        assert!(find_bytes("save_attachment_bytes").unwrap().heavy);
    }

    #[test]
    fn coded_and_byte_registries_carry_the_new_endpoints() {
        assert!(find_coded("get_metadata_bundle").is_some());
        assert!(find("get_metadata_bundle").is_some());
        assert!(find_bytes("save_attachment_bytes").is_some());
        assert!(find("save_attachment_bytes").is_none());
        // Document-leaf CAS saves carry coded twins so a revision mismatch
        // reaches the caller as the `conflict` code, never a string prefix.
        assert!(find_coded("save_canvas").is_some());
        assert!(find_coded("save_kanban").is_some());
        assert!(find_coded("save_drawing").is_some());
        assert!(find_coded("save_calendar").is_some());
        assert!(find_coded("save_base").is_some());
        assert!(find_coded("patch_base").is_some());
        assert!(find_coded("patch_base_and_query").is_some());
        assert!(find("read_calendar_with_rev").is_some());
        assert!(find("open_base_with_rev").is_some());
        // Search keeps its typed `superseded` code on the envelope.
        assert!(find_coded("search_content").is_some());
        assert!(find_coded("search_files").is_some());
        assert!(!find_coded("search_content").unwrap().heavy);
        assert!(!find_coded("search_files").unwrap().heavy);
        assert!(find_coded("save_canvas").unwrap().heavy);
        assert!(find_coded("save_kanban").unwrap().heavy);
        assert!(find_coded("save_calendar").unwrap().heavy);
        assert!(find_coded("save_base").unwrap().heavy);
        assert!(find_coded("patch_base").unwrap().heavy);
        assert!(!find_coded("save_drawing").unwrap().heavy);
    }

    #[test]
    fn bulk_endpoints_are_findable_and_not_in_the_query_table() {
        assert!(find_bulk("get_vault_tree").is_some());
        assert!(find("get_vault_tree").is_none());
    }
}
