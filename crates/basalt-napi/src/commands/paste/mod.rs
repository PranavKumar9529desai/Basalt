//! Paste asset materialization: turn the asset plan a paste produced into
//! vault files, through the one save pipeline (`save_attachment_impl`), so
//! remote or inline images obey the same placement, naming, extension and
//! content-hash dedupe rules as a pasted image.
//!
//! Three outcomes per asset:
//!
//! - **Inline** (`data:image/(png|jpeg|gif|webp|avif);base64,...`): decoded
//!   locally under a 10 MiB cap and magic-checked. Never touches the network.
//!   Everything else under `data:` (HTML, SVG, oversized, mismatched bytes)
//!   stays a URL — it must never become a vault asset.
//! - **Remote** (`https://`): fetched through `basalt_media::fetch_image`,
//!   which owns the host allowlist, DNS pinning, redirect and body gates. A
//!   non-allowlisted host fails with `HostNotAllowed` before any socket and is
//!   reported as a pass-through (no warning); any other failure keeps the
//!   original URL and carries a warning.
//! - **Anything else** (`http:`, `blob:`, relative, ...): returned unchanged
//!   with no warning.
//!
//! ## Concurrency and lifetime
//!
//! Blocking work runs on the tokio **blocking pool** (`spawn_blocking`), never
//! inline on the napi async pool. At most [`MAX_IN_FLIGHT`] assets are in
//! flight; one [`CancellationToken`] is shared by the whole call and tripped by
//! a watchdog thread after [`DEADLINE`]. The token is re-checked immediately
//! before every write, so a file is never written after the deadline.

use std::sync::Arc;
use std::time::Duration;

use basalt_media::{
    fetch_image_with_policy, CancellationToken, FetchError, FetchedImage, HostPolicy,
};
use base64::Engine as _;
use serde::{Deserialize, Serialize};

use crate::app_state::AppState;
use crate::commands::assets::save::save_attachment_impl;
use crate::commands::assets::{SaveAttachmentResult, Settings};

/// Cap on decoded asset bytes — identical to the media crate's body cap.
const MAX_ASSET_BYTES: usize = 10 * 1024 * 1024;
/// Base64 inflates by 4/3; reject over-cap payloads before decoding them.
const MAX_BASE64_LEN: usize = MAX_ASSET_BYTES / 3 * 4 + 4;
/// One deadline for the whole call.
const DEADLINE: Duration = Duration::from_secs(8);
/// Assets processed concurrently. `basalt-media` independently caps fetches at
/// 4 per process, so this is the paste-level budget, not a second limiter.
const MAX_IN_FLIGHT: usize = 4;

/// Media types an inline `data:` URI may carry, and the extension the bytes
/// must sniff to. `image/svg+xml` is deliberately absent: SVG is text and
/// active content, so it is never materialized from a paste.
const INLINE_IMAGE_TYPES: [(&str, &str); 5] = [
    ("image/png", "png"),
    ("image/jpeg", "jpg"),
    ("image/gif", "gif"),
    ("image/webp", "webp"),
    ("image/avif", "avif"),
];

/// One asset from the paste plan (`basalt_paste::AssetRequest`).
#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct MaterializeAsset {
    pub url: String,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub alt: Option<String>,
}

/// One materialized asset. `path` is the vault-relative file when the bytes
/// were written; `warning` is present only for an eligible asset that failed.
#[derive(Debug, Clone, Serialize, PartialEq, Eq, ts_rs::TS)]
pub struct MaterializedAsset {
    pub url: String,
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[ts(optional)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

/// A fetch used when the URL passed every cheap gate. Injected so tests never
/// open a socket.
type FetchFn<'f> =
    dyn Fn(&str, &CancellationToken, HostPolicy) -> Result<FetchedImage, FetchError> + 'f;

fn host_policy_from_setting(value: Option<&serde_json::Value>) -> HostPolicy {
    match value {
        Some(serde_json::Value::Bool(false)) => HostPolicy::Off,
        Some(serde_json::Value::String(s)) => match s.as_str() {
            "off" => HostPolicy::Off,
            "ai-only" => HostPolicy::AiChatsOnly,
            _ => HostPolicy::AllHttps,
        },
        _ => HostPolicy::AllHttps,
    }
}

/// What a URL is, before any I/O.
enum Source {
    /// Inline, fully validated bytes.
    Inline(Vec<u8>),
    /// `https://` — eligible for the guarded fetcher.
    Remote,
    /// Not ours: keep the URL verbatim.
    Passthrough,
}

fn classify(url: &str) -> Source {
    if url.starts_with("data:") {
        return match decode_inline(url) {
            Ok(bytes) => Source::Inline(bytes),
            Err(()) => Source::Passthrough,
        };
    }
    if url
        .get(..8)
        .is_some_and(|scheme| scheme.eq_ignore_ascii_case("https://"))
    {
        return Source::Remote;
    }
    Source::Passthrough
}

/// Decode `data:image/<allowed>;base64,...` under the byte cap.
///
/// Rejects (as `Err`) every `data:` that is not one of [`INLINE_IMAGE_TYPES`],
/// is not base64, exceeds the cap, or whose bytes do not sniff to the declared
/// type. A rejection is a pass-through, not a warning.
fn decode_inline(url: &str) -> Result<Vec<u8>, ()> {
    let rest = url.strip_prefix("data:").ok_or(())?;
    let (meta, payload) = rest.split_once(',').ok_or(())?;
    let mut parts = meta.split(';');
    let media = parts.next().unwrap_or_default().trim().to_ascii_lowercase();
    let expected_ext = INLINE_IMAGE_TYPES
        .iter()
        .find(|(media_type, _)| *media_type == media)
        .map(|(_, ext)| *ext)
        .ok_or(())?;
    if !parts.any(|part| part.trim().eq_ignore_ascii_case("base64")) {
        return Err(());
    }
    if payload.len() > MAX_BASE64_LEN {
        return Err(());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|_| ())?;
    if bytes.len() > MAX_ASSET_BYTES {
        return Err(());
    }
    // Magic bytes are authoritative: a `data:image/png` carrying HTML is not
    // an image, whatever its label says.
    match basalt_types::infer_ext_from_data(&bytes) {
        Some(ext) if ext == expected_ext => Ok(bytes),
        _ => Err(()),
    }
}

/// Write bytes through the shared save pipeline. Returns `None` when the file
/// could not be written (cancelled, no vault, or an I/O failure).
fn write_asset(
    bytes: &[u8],
    ext: &str,
    note_path: Option<&str>,
    state: &AppState,
    cancel: &CancellationToken,
) -> Result<String, String> {
    if cancel.is_cancelled() {
        return Err("cancelled".to_string());
    }
    let session = state.session().map_err(|e| e.to_string())?;
    let settings = Settings::from_map(&state.effective_settings());
    let name = format!("pasted-image.{ext}");
    save_attachment_impl(&name, bytes, note_path, &settings, &session.path, state)
        .map(|result| result.path)
        .map_err(|error| error.to_string())
}

/// Write a lane-3/lane-4 paste (SVG or widget document) through the shared save
/// pipeline, so placement, naming and dedupe are the same as any other asset.
pub(crate) fn materialize_artifact(
    name: &str,
    bytes: &[u8],
    note_path: Option<&str>,
    state: &AppState,
) -> Result<SaveAttachmentResult, String> {
    let session = state.session().map_err(|e| e.to_string())?;
    let settings = Settings::from_map(&state.effective_settings());
    save_attachment_impl(name, bytes, note_path, &settings, &session.path, state)
        .map_err(|error| error.to_string())
}

/// Materialize one asset. Sync and I/O-bound by design: the caller runs it on
/// the blocking pool.
fn process_asset(
    asset: &MaterializeAsset,
    note_path: Option<&str>,
    state: &AppState,
    cancel: &CancellationToken,
    fetch: &FetchFn<'_>,
) -> MaterializedAsset {
    let unchanged = |warning: Option<String>| MaterializedAsset {
        url: asset.url.clone(),
        path: None,
        warning,
    };

    match classify(&asset.url) {
        Source::Passthrough => unchanged(None),
        Source::Inline(bytes) => {
            let ext = basalt_types::infer_ext_from_data(&bytes).unwrap_or("png");
            match write_asset(&bytes, ext, note_path, state, cancel) {
                Ok(path) => MaterializedAsset {
                    url: asset.url.clone(),
                    path: Some(path),
                    warning: None,
                },
                Err(reason) => unchanged(Some(reason)),
            }
        }
        Source::Remote => {
            let policy =
                host_policy_from_setting(state.effective_settings().get("pasteMediaFetch"));
            if policy == HostPolicy::Off {
                return unchanged(None);
            }
            match fetch(&asset.url, cancel, policy) {
                // `fetched.script_untrusted` is deliberately not persisted: an
                // SVG that reaches the vault is only ever rendered through `<img>`,
                // where scripts and external refs are inert, and `asset://` now
                // refuses markup outright. If an iframe surface ever claims `.svg`,
                // that flag must be carried into the asset record first.
                Ok(fetched) => {
                    match write_asset(&fetched.bytes, fetched.ext, note_path, state, cancel) {
                        Ok(path) => MaterializedAsset {
                            url: asset.url.clone(),
                            path: Some(path),
                            warning: None,
                        },
                        Err(reason) => unchanged(Some(reason)),
                    }
                }
                // Under AiChatsOnly (non-allowlisted) or Off, the URL stays a silent pass-through.
                Err(FetchError::HostNotAllowed(_) | FetchError::PolicyDisabled) => unchanged(None),
                Err(error) => unchanged(Some(error.to_string())),
            }
        }
    }
}

/// Materialize every planned asset, bounded to [`MAX_IN_FLIGHT`] concurrent
/// blocking tasks under one 8 s deadline.
///
/// The watchdog is a plain thread: it makes the deadline independent of which
/// runtime features the host enable, and it lives at most [`DEADLINE`].
pub async fn materialize_paste_assets(
    note_path: Option<String>,
    assets: Vec<MaterializeAsset>,
) -> Vec<MaterializedAsset> {
    use futures::StreamExt as _;

    if assets.is_empty() {
        return Vec::new();
    }

    let cancel = CancellationToken::new();
    {
        let cancel = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(DEADLINE);
            cancel.cancel();
        });
    }

    let note_path = Arc::new(note_path);
    futures::stream::iter(assets.into_iter().map(|asset| {
        let cancel = cancel.clone();
        let note_path = Arc::clone(&note_path);
        async move {
            let fallback_url = asset.url.clone();
            let handle = tokio::task::spawn_blocking(move || {
                process_asset(
                    &asset,
                    note_path.as_deref(),
                    crate::get_state(),
                    &cancel,
                    &fetch_image_with_policy,
                )
            });
            handle.await.unwrap_or_else(|_| MaterializedAsset {
                url: fallback_url,
                path: None,
                warning: Some("asset task failed".to_string()),
            })
        }
    }))
    .buffered(MAX_IN_FLIGHT)
    .collect()
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::common::tests::temp_vault;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89";

    fn png_data_uri() -> String {
        format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(PNG)
        )
    }

    fn asset(url: impl Into<String>) -> MaterializeAsset {
        MaterializeAsset {
            url: url.into(),
            alt: Some("alt".to_string()),
        }
    }

    /// No network in tests: every remote assertion injects its own answer.
    fn refuses(
        url: &str,
        _cancel: &CancellationToken,
        _policy: HostPolicy,
    ) -> Result<FetchedImage, FetchError> {
        panic!("unexpected fetch of {url}")
    }

    fn fetched_png(
        _url: &str,
        _cancel: &CancellationToken,
        _policy: HostPolicy,
    ) -> Result<FetchedImage, FetchError> {
        Ok(FetchedImage {
            bytes: PNG.to_vec(),
            ext: "png",
            content_type: "image/png".to_string(),
            script_untrusted: false,
        })
    }

    #[test]
    fn inline_png_is_written_through_the_save_pipeline() {
        let (root, state) = temp_vault();
        let asset = asset(png_data_uri());
        let cancel = CancellationToken::new();

        let result = process_asset(&asset, None, &state, &cancel, &refuses);

        let path = result.path.expect("inline png is materialized");
        assert!(result.warning.is_none());
        assert!(
            path.ends_with(".png"),
            "extension comes from the bytes: {path}"
        );
        assert_eq!(std::fs::read(root.join(&path)).unwrap(), PNG);
    }

    #[test]
    fn inline_html_is_never_materialized() {
        let (root, state) = temp_vault();
        let html = format!(
            "data:text/html;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(b"<script>alert(1)</script>")
        );
        let cancel = CancellationToken::new();

        let result = process_asset(&asset(html), None, &state, &cancel, &refuses);

        assert!(result.path.is_none());
        assert!(
            result.warning.is_none(),
            "ineligible input is a silent pass-through"
        );
        assert!(std::fs::read_dir(&root).unwrap().all(|e| {
            let name = e.unwrap().file_name().to_string_lossy().to_string();
            name.ends_with(".md")
        }));
    }

    #[test]
    fn inline_svg_is_not_materialized() {
        let (root, state) = temp_vault();
        let svg = format!(
            "data:image/svg+xml;base64,{}",
            base64::engine::general_purpose::STANDARD
                .encode(br#"<svg xmlns="http://www.w3.org/2000/svg"/>"#)
        );
        let cancel = CancellationToken::new();
        let result = process_asset(&asset(svg), None, &state, &cancel, &refuses);
        assert!(result.path.is_none());
        assert!(!root.join("_attachments").exists());
    }

    #[test]
    fn inline_png_with_non_image_bytes_is_rejected_by_the_magic_check() {
        let (_root, state) = temp_vault();
        let fake = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(b"<html>not a png</html>")
        );
        let cancel = CancellationToken::new();
        let result = process_asset(&asset(fake), None, &state, &cancel, &refuses);
        assert!(result.path.is_none());
    }

    #[test]
    fn allowlisted_host_writes_the_fetched_bytes() {
        let (root, state) = temp_vault();
        let cancel = CancellationToken::new();
        let result = process_asset(
            &asset("https://cdn.claudeusercontent.com/chart.png"),
            None,
            &state,
            &cancel,
            &fetched_png,
        );

        let path = result.path.expect("fetched image is saved");
        assert!(result.warning.is_none());
        assert_eq!(std::fs::read(root.join(&path)).unwrap(), PNG);
    }

    #[test]
    fn non_allowlisted_host_is_left_untouched_and_silent() {
        let (_root, state) = temp_vault();
        let cancel = CancellationToken::new();
        let url = "https://example.com/tracker.png";
        let deny = |_: &str, _: &CancellationToken, _: HostPolicy| {
            Err::<FetchedImage, _>(FetchError::HostNotAllowed("example.com".to_string()))
        };

        let result = process_asset(&asset(url), None, &state, &cancel, &deny);

        assert!(result.path.is_none());
        assert!(
            result.warning.is_none(),
            "never eligible, so never a warning"
        );
        assert_eq!(result.url, url);
    }

    #[test]
    fn non_https_urls_never_reach_the_fetcher() {
        let (_root, state) = temp_vault();
        let cancel = CancellationToken::new();
        for url in [
            "http://cdn.claudeusercontent.com/a.png",
            "blob:abc",
            "image.png",
        ] {
            let result = process_asset(&asset(url), None, &state, &cancel, &refuses);
            assert!(result.path.is_none(), "{url} was materialized");
            assert!(result.warning.is_none());
        }
    }

    #[test]
    fn fetch_failure_keeps_the_url_and_reports_a_warning() {
        let (_root, state) = temp_vault();
        let cancel = CancellationToken::new();
        let url = "https://cdn.claudeusercontent.com/gone.png";
        let fail = |_: &str, _: &CancellationToken, _: HostPolicy| {
            Err::<FetchedImage, _>(FetchError::HttpStatus(404))
        };

        let result = process_asset(&asset(url), None, &state, &cancel, &fail);

        assert_eq!(result.url, url);
        assert!(result.path.is_none());
        assert!(result.warning.is_some());
    }

    #[test]
    fn the_same_payload_twice_reuses_one_file() {
        let (root, state) = temp_vault();
        let cancel = CancellationToken::new();

        let first = process_asset(&asset(png_data_uri()), None, &state, &cancel, &refuses);
        let second = process_asset(&asset(png_data_uri()), None, &state, &cancel, &refuses);

        assert_eq!(
            first.path, second.path,
            "content-hash dedupe reuses the file"
        );
        let dir = root
            .join(first.path.as_ref().unwrap())
            .parent()
            .unwrap()
            .to_path_buf();
        let images: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .filter_map(|entry| {
                let path = entry.unwrap().path();
                (path.extension().and_then(|e| e.to_str()) == Some("png")).then_some(path)
            })
            .collect();
        assert_eq!(images.len(), 1, "one file, not a copy: {images:?}");
    }

    #[test]
    fn a_cancelled_run_writes_nothing() {
        let (root, state) = temp_vault();
        let cancel = CancellationToken::new();
        cancel.cancel();

        let result = process_asset(&asset(png_data_uri()), None, &state, &cancel, &refuses);

        assert!(result.path.is_none());
        assert!(!root.join("_attachments").exists());
    }

    #[test]
    fn host_policy_from_setting_maps_modes_and_legacy_booleans() {
        assert_eq!(host_policy_from_setting(None), HostPolicy::AllHttps);
        assert_eq!(
            host_policy_from_setting(Some(&serde_json::Value::Bool(true))),
            HostPolicy::AllHttps
        );
        assert_eq!(
            host_policy_from_setting(Some(&serde_json::json!("all"))),
            HostPolicy::AllHttps
        );
        assert_eq!(
            host_policy_from_setting(Some(&serde_json::json!("ai-only"))),
            HostPolicy::AiChatsOnly
        );
        assert_eq!(
            host_policy_from_setting(Some(&serde_json::Value::Bool(false))),
            HostPolicy::Off
        );
        assert_eq!(
            host_policy_from_setting(Some(&serde_json::json!("off"))),
            HostPolicy::Off
        );
        assert_eq!(
            host_policy_from_setting(Some(&serde_json::json!("unexpected"))),
            HostPolicy::AllHttps
        );
    }

    #[test]
    fn paste_media_fetch_off_skips_remote_but_keeps_inline_data_uri() {
        let (root, state) = temp_vault();
        state.sync_vault_settings_cache("pasteMediaFetch".to_string(), serde_json::json!("off"));
        let cancel = CancellationToken::new();

        let remote = process_asset(
            &asset("https://example.com/chart.png"),
            None,
            &state,
            &cancel,
            &refuses,
        );
        assert!(remote.path.is_none());
        assert!(remote.warning.is_none());

        let inline = process_asset(&asset(png_data_uri()), None, &state, &cancel, &refuses);
        let path = inline.path.expect("inline png still materializes");
        assert_eq!(std::fs::read(root.join(&path)).unwrap(), PNG);
    }

    #[test]
    fn paste_media_fetch_ai_only_passes_ai_chats_only_policy() {
        let (_root, state) = temp_vault();
        state.sync_vault_settings_cache("pasteMediaFetch".to_string(), serde_json::json!("ai-only"));
        let cancel = CancellationToken::new();
        let check_policy = |_url: &str, _cancel: &CancellationToken, policy: HostPolicy| {
            assert_eq!(policy, HostPolicy::AiChatsOnly);
            Err::<FetchedImage, _>(FetchError::HostNotAllowed("example.com".to_string()))
        };

        let result = process_asset(
            &asset("https://example.com/chart.png"),
            None,
            &state,
            &cancel,
            &check_policy,
        );
        assert!(result.path.is_none());
        assert!(result.warning.is_none());
    }

    #[test]
    fn paste_media_fetch_all_passes_all_https_and_writes_arbitrary_host() {
        let (root, state) = temp_vault();
        state.sync_vault_settings_cache("pasteMediaFetch".to_string(), serde_json::json!("all"));
        let cancel = CancellationToken::new();
        let fetch_all = |url: &str, cancel: &CancellationToken, policy: HostPolicy| {
            assert_eq!(policy, HostPolicy::AllHttps);
            fetched_png(url, cancel, policy)
        };

        let result = process_asset(
            &asset("https://example.com/chart.png"),
            None,
            &state,
            &cancel,
            &fetch_all,
        );
        let path = result.path.expect("arbitrary https host is saved");
        assert!(result.warning.is_none());
        assert_eq!(std::fs::read(root.join(&path)).unwrap(), PNG);
    }
}
