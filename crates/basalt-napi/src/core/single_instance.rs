//! Single-instance guard + relaunch relay.
//!
//! CEF runs a process singleton keyed on the Chromium profile directory, and
//! `cef::initialize` returns false for the process that loses the race. Tauri
//! creates the runtime inside `Builder::build`, i.e. before any plugin hook
//! and before `setup`, so a second launch must be recognised here — at the top
//! of `run()` — or the process dies before a line of our code executes.

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::tauri::{AppHandle, Emitter};

use crate::config::app_data_dir_from_disk;

/// Emitted on the running instance when a new launch is relayed to it. The
/// frontend raises its window in response (see `main.tsx`).
pub const FOCUS_EVENT: &str = "app://instance-focus";

/// Relay endpoint file prefix. Scoped per runtime so CEF and Native editions can run side-by-side.
const ENDPOINT_FILE_PREFIX: &str = "instance";
const CONNECT_TIMEOUT: Duration = Duration::from_millis(400);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_millis(500);

/// Outcome of claiming the slot. `run()` keeps the relay alive for the process
/// lifetime and exits on [`Acquired::FocusedRunning`].
pub enum Acquired {
    /// This process owns the slot; [`Primary`] carries the relay listener.
    Owned(Primary),
    /// No slot involvement: a CEF child process, or a relay socket that could not
    /// be bound. Startup continues normally, just without a relay.
    Unclaimed,
    /// Another instance owns the slot and has been told to focus itself.
    FocusedRunning,
}

/// The relay side of the single-instance slot: a loopback listener that raises
/// the window of the running instance when another launch arrives.
pub struct Primary {
    listener: TcpListener,
    token: String,
}

impl Primary {
    /// Serves focus requests until the process exits. Consumes the relay, so
    /// the endpoint file is left behind deliberately — a stale entry is
    /// self-healing because the connect in `acquire` fails for a dead port, the
    /// same way Chromium leaves `SingletonLock` symlinks behind.
    pub fn forward_focus(self, app: AppHandle) {
        let Primary { listener, token } = self;
        let spawned = std::thread::Builder::new()
            .name("instance-relay".into())
            .spawn(move || {
                eprintln!(
                    "[single-instance] relay listening on {}",
                    listener
                        .local_addr()
                        .map(|addr| addr.to_string())
                        .unwrap_or_default()
                );
                for stream in listener.incoming() {
                    let Ok(mut stream) = stream else { continue };
                    let _ = stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT));
                    if focus_requested(&mut stream, &token) {
                        eprintln!("[single-instance] relaying focus from a new launch");
                        let _ = app.emit(FOCUS_EVENT, ());
                    }
                }
            });
        if spawned.is_err() {
            eprintln!(
                "[single-instance] relay thread unavailable; a second launch still exits cleanly"
            );
        }
    }
}

/// Claims the slot, or reports the running instance after asking it to focus.
///
/// Called before the Tauri builder exists: the runtime (and its CEF singleton)
/// is constructed inside `Builder::build`, so this is the only point where a
/// second launch can still be intercepted.
pub fn acquire() -> Acquired {
    if !is_browser_process() {
        return Acquired::Unclaimed;
    }

    let path = endpoint_path();
    if let Some(running) = read_endpoint(&path) {
        if focus_running(&running) {
            eprintln!("[single-instance] another Basalt instance is already running; focusing it");
            return Acquired::FocusedRunning;
        }
    }

    match TcpListener::bind((Ipv4Addr::LOCALHOST, 0)) {
        Ok(listener) => {
            let port = match listener.local_addr() {
                Ok(SocketAddr::V4(addr)) => addr.port(),
                // Bound to a loopback IPv4 literal, so a non-IPv4 local address
                // is unreachable; treat it as "no relay".
                _ => return Acquired::Unclaimed,
            };
            let token = new_token();
            write_endpoint(&path, port, &token);
            Acquired::Owned(Primary { listener, token })
        }
        Err(error) => {
            eprintln!("[single-instance] relay socket unavailable ({error})");
            Acquired::Unclaimed
        }
    }
}

/// True for the browser process only.
///
/// CEF spawns its zygote, renderer, GPU and utility processes by exec'ing this
/// same binary, and on macOS helpers are separate executables beside it. A
/// child that claimed or consumed the slot would tear the browser's relay
/// listener down with it, so both shapes are recognised and left alone.
/// Chromium's own marker is a `--type` switch, which only children carry.
fn is_browser_process() -> bool {
    if std::env::args().any(|arg| arg.starts_with("--type")) {
        return false;
    }
    const HELPER_SUFFIXES: &[&str] = &[
        " Helper (GPU)",
        " Helper (Renderer)",
        " Helper (Plugin)",
        " Helper (Alerts)",
        " Helper",
    ];
    let exe = std::env::current_exe().unwrap_or_default();
    let name = exe.file_name().and_then(|n| n.to_str()).unwrap_or_default();
    !HELPER_SUFFIXES.iter().any(|suffix| name.ends_with(suffix))
}

/// Sends the handshake to the running instance and reports whether the slot is
/// genuinely held. A write that fails after a successful connect still means an
/// instance is there.
fn focus_running(endpoint: &Endpoint) -> bool {
    let Ok(mut stream) = TcpStream::connect_timeout(&endpoint.addr(), CONNECT_TIMEOUT) else {
        return false;
    };
    let message = format!("FOCUS {}\n", endpoint.token);
    let _ = stream.write_all(message.as_bytes());
    let _ = stream.flush();
    true
}

/// Accepts one handshake line and checks it against the primary's token. A
/// single small write arrives as one loopback segment, so one read is the whole
/// message; anything else is treated as a foreign connection.
fn focus_requested(stream: &mut TcpStream, token: &str) -> bool {
    let mut buffer = [0u8; 128];
    let Ok(read) = stream.read(&mut buffer) else {
        return false;
    };
    String::from_utf8_lossy(&buffer[..read]).trim() == format!("FOCUS {token}")
}

struct Endpoint {
    port: u16,
    token: String,
}

impl Endpoint {
    fn addr(&self) -> SocketAddr {
        SocketAddr::from((Ipv4Addr::LOCALHOST, self.port))
    }
}

fn endpoint_path() -> PathBuf {
    let filename = format!(
        "{}-{}.json",
        ENDPOINT_FILE_PREFIX,
        crate::runtime_adapter::Adapter::runtime_name()
    );
    app_data_dir_from_disk()
        .unwrap_or_else(std::env::temp_dir)
        .join(filename)
}

/// Two-line format: the loopback port, then the token a relaunch must echo. A
/// file that does not parse is treated as absent — the next launch claims the
/// slot and overwrites it.
fn read_endpoint(path: &Path) -> Option<Endpoint> {
    let contents = std::fs::read_to_string(path).ok()?;
    let (port, token) = contents.trim().split_once('\n')?;
    Some(Endpoint {
        port: port.trim().parse().ok()?,
        token: token.trim().to_owned(),
    })
}

fn write_endpoint(path: &Path, port: u16, token: &str) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    // Owner-only: the file holds the secret a relaunch must echo.
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let Ok(mut file) = options.open(path) else {
        eprintln!("[single-instance] could not write {}", path.display());
        return;
    };
    let _ = file.write_all(format!("{port}\n{token}\n").as_bytes());
}

/// Process-unique handshake secret. `RandomState` is seeded per process by the
/// OS, so hashing through it needs no `getrandom` dependency; the ceiling is a
/// local user who can already read this file, which is the same trust level as
/// the profile directory CEF locks itself.
fn new_token() -> String {
    use std::hash::{BuildHasher, Hasher};
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or_default();
    let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
    hasher.write_u128(nanos);
    hasher.write_u32(std::process::id());
    format!("{:016x}", hasher.finish())
}
