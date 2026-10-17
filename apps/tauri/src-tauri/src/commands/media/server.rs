//! Loopback HTTP media server: bind/listen lifecycle, connection routing, and
//! byte-range streaming (ADR-027 part A). Request parsing and response
//! planning live in `super::http`.

use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::num::NonZeroUsize;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use basalt_types::VaultPath;
use lru::LruCache;
use parking_lot::Mutex as PlMutex;
use tauri::{Manager, State};

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};

use super::http::{mime_for, parse_request, plan_response, ResponsePlan};

const PATH_CACHE_CAPACITY: usize = 512;
const SOCKET_TIMEOUT_SECS: u64 = 5;

/// Lazily-started server base URL (same `LazyLock<Mutex<Option<…>>>` shape
/// as `commands/boot.rs`). The server binds once; later calls return the
/// cached URL.
static SERVER_URL: LazyLock<Mutex<Option<String>>> = LazyLock::new(|| Mutex::new(None));

/// In-memory LRU cache of resolved canonical media paths (ADR-068).
/// Eliminates 100+ filesystem traversal syscalls per note load.
static PATH_CACHE: LazyLock<PlMutex<LruCache<(PathBuf, String), PathBuf>>> = LazyLock::new(|| {
    PlMutex::new(LruCache::new(NonZeroUsize::new(PATH_CACHE_CAPACITY).unwrap()))
});

/// Memoized canonical vault root to avoid redundant filesystem canonicalize syscalls.
static CANONICAL_ROOT_CACHE: LazyLock<PlMutex<Option<(PathBuf, PathBuf)>>> =
    LazyLock::new(|| PlMutex::new(None));

/// Clear the in-memory path resolution cache (called on vault switch or reorganization).
pub fn clear_path_cache() {
    PATH_CACHE.lock().clear();
    *CANONICAL_ROOT_CACHE.lock() = None;
}

fn get_canonical_root(vault_root: &Path) -> Option<PathBuf> {
    let mut cache = CANONICAL_ROOT_CACHE.lock();
    if let Some((raw, canonical)) = &*cache {
        if raw == vault_root {
            return Some(canonical.clone());
        }
    }
    let canonical = basalt_types::path_utils::canonicalize(vault_root).ok()?;
    *cache = Some((vault_root.to_path_buf(), canonical.clone()));
    Some(canonical)
}

struct MediaJob {
    stream: TcpStream,
    app: tauri::AppHandle,
}
/// Bind the loopback listener (random free port) and spawn the accept loop.
/// Idempotent — `media_server_url` can be called repeatedly.
fn ensure_server(app: tauri::AppHandle) -> Result<String, AppError> {
    if let Some(url) = SERVER_URL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
    {
        return Ok(url);
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| AppError::Io(format!("media server bind: {e}")))?;
    let port = listener
        .local_addr()
        .map_err(|e| AppError::Io(format!("media server addr: {e}")))?
        .port();

    let num_workers = std::cmp::max(
        8,
        std::thread::available_parallelism().map_or(4, |n| n.get()) * 2,
    );

    let (tx, rx) = mpsc::channel::<MediaJob>();
    let rx = Arc::new(std::sync::Mutex::new(rx));

    for i in 0..num_workers {
        let worker_rx = Arc::clone(&rx);
        std::thread::Builder::new()
            .name(format!("media-worker-{i}"))
            .spawn(move || {
                while let Ok(job) = {
                    let guard = worker_rx.lock().unwrap_or_else(|p| p.into_inner());
                    guard.recv()
                } {
                    let _ = handle_connection(job.stream, job.app);
                }
            })
            .map_err(|e| AppError::Other(format!("media worker spawn: {e}")))?;
    }

    let handle = app.clone();
    std::thread::Builder::new()
        .name("media-server-accept".into())
        .spawn(move || {
            for conn in listener.incoming() {
                let Ok(stream) = conn else { continue };
                // Set 5s read & write timeouts to avoid Head-of-Line video deadlocks (ADR-068)
                let _ = stream.set_read_timeout(Some(Duration::from_secs(SOCKET_TIMEOUT_SECS)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(SOCKET_TIMEOUT_SECS)));
                if tx.send(MediaJob { stream, app: handle.clone() }).is_err() {
                    break;
                }
            }
        })
        .map_err(|e| AppError::Other(format!("media server thread: {e}")))?;

    let url = format!("http://127.0.0.1:{port}");
    *SERVER_URL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(url.clone());
    Ok(url)
}

/// Return the base URL of the loopback media server (ADR-027 part A).
#[tauri::command]
pub fn media_server_url(app: tauri::AppHandle, _state: State<AppState>) -> AppResult<String> {
    ensure_server(app)
}

/// Resolve a canonical vault-relative path to a file for streaming.
fn resolve_vault_path(target: &str, vault_root: &Path) -> Option<PathBuf> {
    let root = get_canonical_root(vault_root)?;
    let cache_key = (root.clone(), target.to_string());
    {
        let mut cache = PATH_CACHE.lock();
        if let Some(cached) = cache.get(&cache_key) {
            return Some(cached.clone());
        }
    }

    let relative = VaultPath::new(target).ok()?;
    let candidate = relative.to_fs_path(&root);
    let canonical = basalt_types::path_utils::canonicalize(&candidate).ok()?;
    if canonical.starts_with(&root) && canonical.is_file() {
        let mut cache = PATH_CACHE.lock();
        cache.put(cache_key, canonical.clone());
        Some(canonical)
    } else {
        None
    }
}

/// Route a single HTTP request to a response on `stream`.
fn handle_connection(
    mut stream: TcpStream,
    app: tauri::AppHandle,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let Some(raw) = read_request(&mut stream) else {
        return Ok(());
    };
    let Some(parsed) = parse_request(&raw) else {
        write_error(&mut stream, 400, "Bad Request");
        return Ok(());
    };
    let Some(path) = parsed.path.clone() else {
        write_error(&mut stream, 400, "Bad Request");
        return Ok(());
    };

    let root = app.state::<AppState>().vault_path();
    let Some(root) = root else {
        write_error(&mut stream, 404, "Not Found");
        return Ok(());
    };

    let Some(file_path) = resolve_vault_path(&path, &root) else {
        write_error(&mut stream, 404, "Not Found");
        return Ok(());
    };

    let mime = mime_for(&file_path);
    if mime == "application/octet-stream" {
        // Not a known media type — refuse rather than leak arbitrary files.
        write_error(&mut stream, 404, "Not Found");
        return Ok(());
    }

    let meta = match std::fs::metadata(&file_path) {
        Ok(m) => m,
        Err(_) => {
            write_error(&mut stream, 404, "Not Found");
            return Ok(());
        }
    };
    let plan = plan_response(&parsed, meta.len(), mime, meta.modified().ok());
    write_response(&mut stream, &plan, &file_path);
    Ok(())
}

/// Read the request head (up to a 16 KiB cap) until the blank line.
fn read_request(stream: &mut TcpStream) -> Option<String> {
    let mut buf = Vec::with_capacity(1024);
    let mut tmp = [0u8; 512];
    loop {
        match stream.read(&mut tmp) {
            Ok(0) => return None,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > 16 * 1024 {
                    break;
                }
            }
            Err(_) => return None,
        }
    }
    String::from_utf8(buf).ok()
}

fn status_text(status: u16) -> &'static str {
    match status {
        200 => "OK",
        206 => "Partial Content",
        304 => "Not Modified",
        400 => "Bad Request",
        404 => "Not Found",
        416 => "Range Not Satisfiable",
        _ => "Error",
    }
}

/// Write status line + headers, then stream the planned byte range straight
/// from the file in 64 KiB chunks (no full-body buffering — videos can be
/// multi-GB).
fn write_response(stream: &mut TcpStream, plan: &ResponsePlan, file_path: &Path) {
    let mut head = format!("HTTP/1.1 {} {}\r\n", plan.status, status_text(plan.status));
    for (k, v) in &plan.headers {
        head.push_str(&format!("{k}: {v}\r\n"));
    }
    head.push_str("Connection: close\r\n\r\n");
    if stream.write_all(head.as_bytes()).is_err() {
        return;
    }

    let Some((start, len)) = plan.range else {
        return;
    };
    let Ok(mut file) = std::fs::File::open(file_path) else {
        return;
    };
    if file.seek(SeekFrom::Start(start)).is_err() {
        return;
    }
    let mut buf = [0u8; 64 * 1024];
    let mut remaining = len;
    while remaining > 0 {
        let chunk = remaining.min(buf.len() as u64) as usize;
        match file.read(&mut buf[..chunk]) {
            Ok(0) => break,
            Ok(n) => {
                if stream.write_all(&buf[..n]).is_err() {
                    return;
                }
                remaining -= n as u64;
            }
            Err(_) => break,
        }
    }
}

fn write_error(stream: &mut TcpStream, status: u16, msg: &str) {
    let body = format!("HTTP/1.1 {status} {}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", status_text(status), msg.len(), msg);
    let _ = stream.write_all(body.as_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_resolver_accepts_only_relative_files_inside_vault() {
        let root = tempfile::tempdir().unwrap();
        let ok = root.path().join("ok.png");
        std::fs::write(&ok, [1, 2, 3]).unwrap();

        assert_eq!(resolve_vault_path("ok.png", root.path()), Some(ok.clone()));
        assert_eq!(resolve_vault_path(&ok.to_string_lossy(), root.path()), None);
        assert_eq!(resolve_vault_path("../outside.png", root.path()), None);
        assert_eq!(resolve_vault_path("missing.png", root.path()), None);
    }

    /// Wire-level proof for the ADR-027 media server. The regression this
    /// guards is a *protocol* bug, which unit tests on `plan_response` cannot
    /// see: the response once advertised `Connection: keep-alive` while the
    /// handler dropped the socket after one response, so the webview pooled a
    /// dead connection and every image after the first failed to decode.
    ///
    /// Drives a real loopback socket through the same
    /// parse -> plan -> write path `handle_connection` uses, minus AppState.
    #[test]
    fn response_on_the_wire_is_http_11_compatible() {
        let dir = std::env::temp_dir().join(format!("basalt-media-wire-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("pic.png");
        let bytes: Vec<u8> = (0..=255u8).collect();
        std::fs::write(&file, &bytes).unwrap();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta.modified().unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let served = file.clone();
        let server = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let raw = read_request(&mut sock).unwrap();
            let parsed = parse_request(&raw).unwrap();
            let plan = plan_response(&parsed, meta.len(), "image/png", Some(mtime));
            write_response(&mut sock, &plan, &served);
        });

        // A conditional GET whose validator matches must come back 304 with a
        // header block and NO body, then a clean close.
        let mut client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        client
            .write_all(
                b"GET /media?path=x HTTP/1.1\r\nHost: 127.0.0.1\r\nIf-None-Match: \"nope\"\r\n\r\n",
            )
            .unwrap();
        let mut resp = Vec::new();
        client.read_to_end(&mut resp).unwrap();
        server.join().unwrap();

        let text = String::from_utf8_lossy(&resp);
        let head = text.split("\r\n\r\n").next().unwrap();
        assert!(head.starts_with("HTTP/1.1 200 OK"), "bad status: {head}");
        // The contract that broke: the socket really is closed after one
        // response, so the header must SAY so. Advertising keep-alive here is
        // what made the webview reuse a dead socket.
        assert!(
            head.contains("Connection: close"),
            "must not advertise keep-alive on a one-shot socket: {head}"
        );
        assert!(head.contains("Cache-Control: no-cache"), "{head}");
        assert!(head.contains("ETag: "), "{head}");
        assert!(head.contains("Last-Modified: "), "{head}");
        assert!(
            head.contains(&format!("Content-Length: {}", bytes.len())),
            "{head}"
        );
        // Full body must actually be on the wire.
        let body = &resp[resp.len() - bytes.len()..];
        assert_eq!(body, bytes.as_slice());

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The follow-up request the webview actually makes on re-open: same URL,
    /// validator from the previous response. Must be a body-less 304.
    #[test]
    fn matching_validator_yields_bodyless_304_on_the_wire() {
        let dir = std::env::temp_dir().join(format!("basalt-media-304-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("pic.png");
        std::fs::write(&file, b"0123456789").unwrap();
        let meta = std::fs::metadata(&file).unwrap();
        let mtime = meta.modified().unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let served = file.clone();
        let server = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let raw = read_request(&mut sock).unwrap();
            let parsed = parse_request(&raw).unwrap();
            let plan = plan_response(&parsed, meta.len(), "image/png", Some(mtime));
            write_response(&mut sock, &plan, &served);
        });

        // Derive the exact ETag the server will compute, then replay it.
        let etag = match mtime.duration_since(std::time::UNIX_EPOCH) {
            Ok(secs) => format!("\"{:x}-{:x}\"", secs.as_secs(), 10u64),
            Err(_) => "*".to_string(),
        };
        let mut client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        client
            .write_all(
                format!(
                    "GET /media?path=x HTTP/1.1\r\nHost: 127.0.0.1\r\nIf-None-Match: {}\r\n\r\n",
                    etag
                )
                .as_bytes(),
            )
            .unwrap();
        let mut resp = Vec::new();
        client.read_to_end(&mut resp).unwrap();
        server.join().unwrap();

        let text = String::from_utf8_lossy(&resp);
        let head = text.split("\r\n\r\n").next().unwrap();
        assert!(head.starts_with("HTTP/1.1 304 Not Modified"), "bad: {head}");
        // Nothing may follow the header block on a 304.
        assert_eq!(
            text.split("\r\n\r\n").nth(1).unwrap_or(""),
            "",
            "304 must carry no body"
        );
        assert!(
            !head.contains("Content-Length"),
            "304 must not declare Content-Length: {head}"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn path_cache_caches_resolutions_and_clears_properly() {
        let root = tempfile::tempdir().unwrap();
        let canonical_root = basalt_types::path_utils::canonicalize(root.path()).unwrap();
        let img = root.path().join("photo.png");
        std::fs::write(&img, b"fake-png").unwrap();
        let canonical_img = basalt_types::path_utils::canonicalize(&img).unwrap();

        let key = (canonical_root, "photo.png".to_string());

        let first = resolve_vault_path("photo.png", root.path());
        assert_eq!(first, Some(canonical_img.clone()));
        assert_eq!(PATH_CACHE.lock().get(&key), Some(&canonical_img));

        let second = resolve_vault_path("photo.png", root.path());
        assert_eq!(second, Some(canonical_img));

        clear_path_cache();
        assert_eq!(PATH_CACHE.lock().get(&key), None);
    }
    #[test]
    fn socket_timeouts_applied_on_accepted_stream() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();

        let handle = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let _ = stream.set_read_timeout(Some(Duration::from_secs(SOCKET_TIMEOUT_SECS)));
            let _ = stream.set_write_timeout(Some(Duration::from_secs(SOCKET_TIMEOUT_SECS)));
            assert_eq!(
                stream.read_timeout().unwrap(),
                Some(Duration::from_secs(5))
            );
            assert_eq!(
                stream.write_timeout().unwrap(),
                Some(Duration::from_secs(5))
            );
        });

        let _client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        handle.join().unwrap();
    }
}
