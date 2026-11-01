use std::future::Future;

#[derive(Clone, Copy)]
pub struct State<'r, T: ?Sized>(pub &'r T);

impl<'r, T: ?Sized> std::ops::Deref for State<'r, T> {
    type Target = T;
    #[inline]
    fn deref(&self) -> &Self::Target {
        self.0
    }
}

impl<'r, T> State<'r, T> {
    #[inline]
    pub fn inner(&self) -> &T {
        self.0
    }
}

#[derive(Clone, Default)]
pub struct AppHandle;

impl AppHandle {
    #[inline]
    fn path(&self) -> AppPathResolver {
        AppPathResolver
    }
    #[inline]
    pub fn dialog(&self) -> DialogExt {
        DialogExt
    }
    #[inline]
    fn state<T: 'static>(&self) -> State<'static, crate::AppState> {
        State(crate::get_state())
    }
}

#[derive(Clone, Default)]
pub struct AppPathResolver;

impl AppPathResolver {
    #[inline]
    /// Mirrors Tauri's `app_data_dir()` on Linux: `$XDG_DATA_HOME/<identifier>`.
    /// The identifier MUST match `core::config::APP_IDENTIFIER`, otherwise the
    /// persisted vault list is looked for in the wrong directory and boot
    /// silently reports `no_vault` even though a vault was opened before.
    pub fn app_data_dir(&self) -> Result<std::path::PathBuf, String> {
        dirs::data_dir()
            .map(|d| d.join(crate::core::config::APP_IDENTIFIER))
            .ok_or_else(|| "no data dir".to_string())
    }
    #[inline]
    pub fn home_dir(&self) -> Result<std::path::PathBuf, String> {
        dirs::home_dir().ok_or_else(|| "no home dir".to_string())
    }
    #[inline]
    pub fn document_dir(&self) -> Result<std::path::PathBuf, String> {
        dirs::document_dir().ok_or_else(|| "no doc dir".to_string())
    }
    pub fn app_cache_dir(&self) -> Result<std::path::PathBuf, String> {
        dirs::cache_dir().map(|d| d.join("basalt")).ok_or_else(|| "no cache dir".to_string())
    }
}

/// Event emission across the N-API seam.
///
/// Tauri delivered `app.emit(...)` to the renderer through its own IPC. In
/// Electron the equivalent is `webContents.send`. This holds the JS callback
/// registered from the main process; every `emit()` serializes the payload and
/// hands it over on the Node thread.
static EVENT_EMITTER: std::sync::Mutex<
    Option<napi::threadsafe_function::ThreadsafeFunction<String>>,
> = std::sync::Mutex::new(None);

/// Register the renderer-facing event sink. Called once from Electron main.
pub fn set_event_emitter(cb: napi::threadsafe_function::ThreadsafeFunction<String>) {
    *EVENT_EMITTER.lock().unwrap_or_else(|e| e.into_inner()) = Some(cb);
}

/// Deliver one event to the renderer. No-op until an emitter is registered,
/// which keeps headless tests and the boot path before window creation safe.
pub fn emit_event<S: serde::Serialize>(event: &str, payload: S) {
    let payload = serde_json::to_value(payload).unwrap_or(serde_json::Value::Null);
    let envelope = serde_json::json!({ "event": event, "payload": payload }).to_string();
    if let Some(cb) = EVENT_EMITTER.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        // `ThreadsafeFunction` defaults to `ErrorStrategy::CalleeHandled`, so
        // the argument is a `Result`; the JS sink receives `(err, envelope)`.
        let _ = cb.call(
            Ok(envelope),
            napi::threadsafe_function::ThreadsafeFunctionCallMode::NonBlocking,
        );
    }
}

pub trait Emitter {
    #[inline]
    fn emit<S: serde::Serialize>(&self, event: &str, payload: S) -> Result<(), String> {
        emit_event(event, payload);
        Ok(())
    }
}
impl Emitter for AppHandle {}

pub trait Manager {
    #[inline]
    fn app_handle(&self) -> &AppHandle {
        &AppHandle
    }
    #[inline]
    fn path(&self) -> AppPathResolver {
        AppPathResolver
    }
    #[inline]
    fn state<T: 'static>(&self) -> State<'static, crate::AppState> {
        State(crate::get_state())
    }
}
impl Manager for AppHandle {}

pub struct DialogExt;
impl DialogExt {
    #[inline]
    pub fn file(&self) -> FileDialogBuilder { FileDialogBuilder }
}
pub struct FileDialogBuilder;
impl FileDialogBuilder {
    #[inline]
    pub fn set_title(&self, _t: &str) -> &Self { self }
    #[inline]
    pub fn blocking_pick_folder(&self) -> Option<std::path::PathBuf> { None }
    #[inline]
    pub fn save_file(&self) -> Option<std::path::PathBuf> { None }
    #[inline]
    pub fn pick_folder(&self) -> Option<std::path::PathBuf> { None }
}

#[derive(Clone, Default)]
pub struct Window;

impl Window {
    #[inline]
    pub fn close(&self) -> Result<(), String> { Ok(()) }
    #[inline]
    pub fn emit<S: serde::Serialize>(&self, event: &str, payload: S) -> Result<(), String> {
        emit_event(event, payload);
        Ok(())
    }
}

pub mod ipc {
    pub struct Response(pub Vec<u8>);
    impl Response {
        #[inline]
        pub fn new(data: Vec<u8>) -> Self { Self(data) }
    }
}

pub mod async_runtime {
    use std::future::Future;
    pub use tokio::task::spawn_blocking;
    #[inline]
    pub fn block_on<F: Future>(f: F) -> F::Output {
        tokio::runtime::Handle::current().block_on(f)
    }
}
