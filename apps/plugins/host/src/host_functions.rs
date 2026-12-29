//! Host function implementations: WIT-call handlers that enforce
//! capabilities (crate::capabilities), then route to the app's ports.
//!
//! The `bindgen!` macro (crate::engine) generates `Host` traits shaped after
//! the WIT interfaces. Each impl reads the per-plugin `PluginData` from the
//! store: plugin id, granted capabilities, and the shared `PluginContext`
//! with its ports.

use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path};

use crate::capabilities::*;
use crate::engine::basalt::plugin::search::SearchResult;
use crate::engine::basalt::plugin::types::{ExtensionSpec, HttpResponse};
use crate::engine::PluginData;
use crate::types::PluginContext;

/// The WIT error type for fallible host calls is `string`, matching the
/// canonical WIT (`result<T, string>`).
pub type WitResult<T> = std::result::Result<T, String>;

/// Resolve a plugin-supplied path against the vault root, confining it to the
/// vault (T18 vector 2). Paths are vault-relative by contract (ADR-046 §Manifest & capabilities).
/// Absolute paths, `..` escapes, and symlink escapes are rejected — including
/// a symlinked directory whose target file does not yet exist (writes through
/// the parent) and a dangling leaf symlink. Fails closed when no vault root is
/// configured.
///
/// Segments come from [`Path::components`], not a manual `split('/')`. That is
/// the platform-correct tokenizer: on Windows it also splits on `\`, so
/// `notes\..\..\etc\passwd` cannot walk out as a single opaque name, and it
/// yields `Prefix` for drive-relative forms like `C:foo` — which a leading-`/`
/// check alone lets through, because `PathBuf::push` then replaces the whole
/// path rather than appending. On Unix a backslash is an ordinary filename
/// character and stays part of the segment, which is correct there.
fn resolve_vault_path(ctx: &PluginContext, input: &str) -> WitResult<String> {
    let root = ctx.vault_root.as_path();
    if root.as_os_str().is_empty() {
        return Err("vault root is not configured".to_string());
    }
    if input.is_empty() {
        return Err("vault path is empty".to_string());
    }
    if input.starts_with('/') || input.starts_with('\\') {
        return Err(format!(
            "vault path `{input}` must be relative to the vault root"
        ));
    }
    let mut parts: Vec<String> = Vec::new();
    for component in Path::new(input).components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if parts.pop().is_none() {
                    return Err(format!("vault path `{input}` escapes the vault root"));
                }
            }
            Component::Normal(seg) => parts.push(seg.to_string_lossy().into_owned()),
            // `RootDir` is already caught by the leading-`/` check above;
            // `Prefix` is the Windows drive-relative form that check misses.
            Component::RootDir | Component::Prefix(_) => {
                return Err(format!(
                    "vault path `{input}` must be relative to the vault root"
                ));
            }
        }
    }
    if parts.is_empty() {
        return Err(format!("vault path `{input}` resolves to the vault root"));
    }
    let rel = parts.join("/");
    let fallback_root;
    let real_root: &Path = if ctx.real_vault_root.as_os_str().is_empty() {
        fallback_root =
            fs::canonicalize(root).map_err(|e| format!("vault root is not readable: {e}"))?;
        &fallback_root
    } else {
        &ctx.real_vault_root
    };

    // Canonicalize the deepest EXISTING ancestor: a write to a not-yet-created
    // file under a symlinked directory resolves the symlink through the parent
    // and is caught here before the target file exists.
    let cand = root.join(&rel);
    let mut anc = cand.as_path();
    while !anc.exists() && anc != root {
        anc = anc.parent().unwrap_or(root);
    }
    if anc != root {
        let real_anc = fs::canonicalize(anc)
            .map_err(|e| format!("vault path `{input}` is not canonicalizable: {e}"))?;
        if !real_anc.starts_with(real_root) {
            return Err(format!(
                "vault path `{input}` escapes the vault root via symlink"
            ));
        }
    }

    // A dangling leaf symlink (target missing) skips the canonicalize above but
    // is still followed at write/read time; verify its target stays inside.
    if let Ok(sym_meta) = fs::symlink_metadata(&cand) {
        if sym_meta.file_type().is_symlink() {
            let target = fs::read_link(&cand).map_err(|e| format!("read symlink: {e}"))?;
            let resolved = if target.is_absolute() {
                target
            } else {
                fs::canonicalize(cand.parent().unwrap_or(root))
                    .unwrap_or_else(|_| std::path::PathBuf::from(""))
                    .join(&target)
            };
            let inside = if resolved.exists() {
                fs::canonicalize(&resolved)
                    .map(|r| r.starts_with(real_root))
                    .unwrap_or(false)
            } else {
                resolved.starts_with(real_root)
            };
            if !inside {
                return Err(format!(
                    "vault path `{input}` escapes the vault root via symlink"
                ));
            }
        }
    }
    Ok(rel)
}

impl PluginData {
    /// Capability check that converts the typed error into the WIT `string`
    /// error for a fallible host call (`result<T, string>`).
    fn require_cap(&self, cap: &str) -> WitResult<()> {
        require(&self.id, &self.caps, cap).map_err(|e| e.to_string())
    }

    /// Capability check for infallible WIT calls (no result to carry the
    /// denial back in). Denials are logged, never silently dropped.
    fn granted(&self, cap: &str) -> bool {
        match require(&self.id, &self.caps, cap) {
            Ok(()) => true,
            Err(e) => {
                self.ctx.log.warn(&format!("{e} — call ignored"));
                false
            }
        }
    }
}

// Vault ----------------------------------------------------------------
// Read ops enforce `vault:read`, writes `vault:write`; every path argument is
// confined to the vault root (ADR-046 §Manifest & capabilities, T18).

impl crate::engine::basalt::plugin::vault::Host for PluginData {
    fn read_note(&mut self, path: String) -> WitResult<String> {
        self.require_cap(CAP_VAULT_READ)?;
        let path = resolve_vault_path(&self.ctx, &path)?;
        self.ctx
            .vault
            .read_note(&path)
            .map_err(|e| format!("vault::read_note: {e}"))
    }

    fn list_notes(&mut self, dir: Option<String>) -> Vec<String> {
        if !self.granted(CAP_VAULT_READ) {
            return Vec::new();
        }
        let dir = match dir {
            Some(d) => match resolve_vault_path(&self.ctx, &d) {
                Ok(d) => Some(d),
                Err(e) => {
                    self.ctx
                        .log
                        .warn(&format!("vault::list_notes: {e} — call ignored"));
                    return Vec::new();
                }
            },
            None => None,
        };
        self.ctx.vault.list_notes(dir.as_deref())
    }

    fn path_exists(&mut self, path: String) -> bool {
        if !self.granted(CAP_VAULT_READ) {
            return false;
        }
        match resolve_vault_path(&self.ctx, &path) {
            Ok(path) => self.ctx.vault.path_exists(&path),
            Err(e) => {
                self.ctx
                    .log
                    .warn(&format!("vault::path_exists: {e} — call ignored"));
                false
            }
        }
    }

    fn write_note(&mut self, path: String, content: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        let path = resolve_vault_path(&self.ctx, &path)?;
        self.ctx
            .vault
            .write_note(&path, &content)
            .map_err(|e| format!("vault::write_note: {e}"))
    }

    fn create_note(&mut self, path: String, content: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        let path = resolve_vault_path(&self.ctx, &path)?;
        self.ctx
            .vault
            .create_note(&path, &content)
            .map_err(|e| format!("vault::create_note: {e}"))
    }

    fn delete_note(&mut self, path: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        let path = resolve_vault_path(&self.ctx, &path)?;
        self.ctx
            .vault
            .delete_note(&path)
            .map_err(|e| format!("vault::delete_note: {e}"))
    }

    fn rename_note(&mut self, from_path: String, to_path: String) -> WitResult<()> {
        self.require_cap(CAP_VAULT_WRITE)?;
        let from_path = resolve_vault_path(&self.ctx, &from_path)?;
        let to_path = resolve_vault_path(&self.ctx, &to_path)?;
        self.ctx
            .vault
            .rename_note(&from_path, &to_path)
            .map_err(|e| format!("vault::rename_note: {e}"))
    }
}

// Metadata -------------------------------------------------------------
// `metadata:read` gates every call; path arguments are confined to the vault
// root (same escape rules as the vault port).

impl crate::engine::basalt::plugin::metadata::Host for PluginData {
    fn frontmatter(&mut self, path: String) -> WitResult<HashMap<String, String>> {
        self.require_cap(CAP_METADATA_READ)?;
        let path = resolve_vault_path(&self.ctx, &path)?;
        self.ctx
            .metadata
            .frontmatter(&path)
            .map(|pairs| pairs.into_iter().collect())
            .map_err(|e| format!("metadata::frontmatter: {e}"))
    }

    fn all_tags(&mut self) -> Vec<String> {
        if self.granted(CAP_METADATA_READ) {
            self.ctx.metadata.all_tags()
        } else {
            Vec::new()
        }
    }

    fn backlinks(&mut self, path: String) -> Vec<String> {
        if !self.granted(CAP_METADATA_READ) {
            return Vec::new();
        }
        match resolve_vault_path(&self.ctx, &path) {
            Ok(path) => self.ctx.metadata.backlinks(&path),
            Err(e) => {
                self.ctx
                    .log
                    .warn(&format!("metadata::backlinks: {e} — call ignored"));
                Vec::new()
            }
        }
    }

    fn outgoing_links(&mut self, path: String) -> Vec<String> {
        if !self.granted(CAP_METADATA_READ) {
            return Vec::new();
        }
        match resolve_vault_path(&self.ctx, &path) {
            Ok(path) => self.ctx.metadata.outgoing_links(&path),
            Err(e) => {
                self.ctx
                    .log
                    .warn(&format!("metadata::outgoing_links: {e} — call ignored"));
                Vec::new()
            }
        }
    }
}

// Storage --------------------------------------------------------------
// Namespaced by plugin id inside the port (ADR-046 Tier 3); capability
// `storage:kv` gates every read/write.

impl crate::engine::basalt::plugin::storage::Host for PluginData {
    fn get(&mut self, key: String) -> Option<String> {
        if !self.granted(CAP_STORAGE_KV) {
            return None;
        }
        self.ctx.storage.get(&self.id, &key)
    }

    fn set(&mut self, key: String, value: String) {
        if self.granted(CAP_STORAGE_KV) {
            self.ctx.storage.set(&self.id, &key, &value);
        }
    }

    fn delete(&mut self, key: String) {
        if self.granted(CAP_STORAGE_KV) {
            self.ctx.storage.delete(&self.id, &key);
        }
    }

    fn keys(&mut self) -> Vec<String> {
        if self.granted(CAP_STORAGE_KV) {
            self.ctx.storage.keys(&self.id)
        } else {
            Vec::new()
        }
    }
}

// Logging --------------------------------------------------------------

impl crate::engine::basalt::plugin::logging::Host for PluginData {
    fn log_info(&mut self, message: String) {
        self.ctx.log.info(&message);
    }

    fn log_warn(&mut self, message: String) {
        self.ctx.log.warn(&message);
    }

    fn log_error(&mut self, message: String) {
        self.ctx.log.error(&message);
    }
}

// UI -------------------------------------------------------------------
// `ui:register` gates contribution registration; execute/show pass through
// toward the app's registries (ADI-018) regardless.

impl crate::engine::basalt::plugin::ui::Host for PluginData {
    fn register_view(&mut self, view_id: String, title: String, icon: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.contributions
                .register_view(&self.id, &view_id, &title, &icon);
            self.ctx
                .registry
                .register_view(&self.id, &view_id, &title, &icon);
        }
    }

    fn register_leaf(
        &mut self,
        leaf_type: String,
        name: String,
        extensions: Vec<String>,
        icon: String,
    ) {
        if self.granted(CAP_UI_REGISTER) {
            let dir = self.ctx.plugins_dir.join(self.id.as_str());
            self.contributions
                .register_leaf(&self.id, &dir, &leaf_type, &name, &extensions, &icon);
            self.ctx
                .registry
                .register_leaf(&self.id, &leaf_type, &name, &extensions, &icon);
        }
    }

    fn open_leaf(&mut self, leaf_type: String) -> WitResult<()> {
        self.require_cap(CAP_UI_REGISTER)?;
        // Ownership check: a plugin may only open a leaf IT registered
        // (ADR-049), so a rogue guest cannot yank another plugin's leaf.
        if self.contributions.owner_of_leaf(&leaf_type) != Some(self.id.clone()) {
            return Err(format!(
                "ui::open_leaf: leaf `{leaf_type}` is not registered by this plugin"
            ));
        }
        self.ctx
            .registry
            .open_leaf(&self.id, &leaf_type)
            .map_err(|e| format!("ui::open_leaf: {e}"))
    }

    fn prompt(&mut self, title: String, placeholder: Option<String>) -> WitResult<String> {
        self.require_cap(CAP_UI_REGISTER)?;
        self.ctx
            .prompt
            .request(&title, placeholder.as_deref())
            .map_err(|e| format!("ui::prompt: {e}"))
    }

    fn register_command(&mut self, command_id: String, title: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.contributions
                .register_command(&self.id, &command_id, &title, "");
            self.ctx
                .registry
                .register_command(&self.id, &command_id, &title, "");
        }
    }

    fn register_command_with_icon(&mut self, command_id: String, title: String, icon: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.contributions
                .register_command(&self.id, &command_id, &title, &icon);
            self.ctx
                .registry
                .register_command(&self.id, &command_id, &title, &icon);
        }
    }

    fn execute_command(&mut self, command_id: String) {
        self.ctx.registry.execute_command(&command_id);
    }

    fn add_ribbon_icon(&mut self, icon: String, tooltip: String, command_id: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.ctx
                .registry
                .add_ribbon_icon(&self.id, &icon, &tooltip, &command_id);
        }
    }

    fn add_status_bar(&mut self, text: String, tooltip: String) {
        if self.granted(CAP_UI_REGISTER) {
            self.ctx.registry.add_status_bar(&self.id, &text, &tooltip);
        }
    }

    fn show_notice(&mut self, message: String, timeout_ms: Option<u32>) {
        self.ctx.registry.show_notice(&message, timeout_ms);
    }

    fn show_modal(&mut self, title: String, body: String) {
        self.ctx.registry.show_modal(&title, &body);
    }
}

// Events ---------------------------------------------------------------
// T1 namespacing enforced by the HOST: a plugin may only emit under its own
// id prefix. Subscriptions are recorded in the lifecycle record; the host
// drops them on deinit (WIT docblock).

impl crate::engine::basalt::plugin::events::Host for PluginData {
    fn emit(&mut self, name: String, payload: String) -> WitResult<()> {
        let prefix = format!("{}:", self.id);
        if !name.starts_with(&prefix) {
            return Err(format!(
                "events::emit: event `{name}` must start with this plugin's id prefix `{prefix}`"
            ));
        }
        self.ctx.events.emit(&self.id, &name, &payload);
        Ok(())
    }

    fn on(&mut self, name: String) -> WitResult<()> {
        // T1: hoisted into the host's subscription table, dropped on
        // deinit/disable. The delivery pass (future slice) consults it.
        self.subscriptions.subscribe(&self.id, &name);
        Ok(())
    }
}

// Editor / search / net — Phase 1/3 features; capability-gated and explicit
// not-implemented for net (pomodoro declares none of these).

impl crate::engine::basalt::plugin::editor::Host for PluginData {
    fn register_extension(&mut self, spec: ExtensionSpec) {
        if self.granted(CAP_EDITOR_CM6) {
            self.ctx
                .editor
                .register_extension(&self.id, &spec.kind, &spec.json_payload);
        }
    }
}

impl crate::engine::basalt::plugin::search::Host for PluginData {
    fn query(&mut self, text: String, limit: Option<u32>) -> Vec<SearchResult> {
        if self.granted(CAP_SEARCH_QUERY) {
            self.ctx
                .search
                .query(&self.id, &text, limit)
                .into_iter()
                .map(|path| SearchResult { path })
                .collect()
        } else {
            Vec::new()
        }
    }
}

impl crate::engine::basalt::plugin::net::Host for PluginData {
    fn http_request(
        &mut self,
        url: String,
        method: String,
        body: Option<String>,
        headers: Option<HashMap<String, String>>,
    ) -> WitResult<HttpResponse> {
        self.require_cap(CAP_NET_HTTP)?;
        let response = self.ctx.net.http_request(&url, &method, body.as_deref())?;
        let _ = headers; // Phase 1: forward request headers when the port grows.
        Ok(HttpResponse {
            status: response.status,
            headers: response.headers.into_iter().collect(),
            body: response.body,
        })
    }
}
