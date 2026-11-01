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
    pub fn app_data_dir(&self) -> Result<std::path::PathBuf, String> {
        dirs::data_dir().map(|d| d.join("basalt")).ok_or_else(|| "no data dir".to_string())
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

pub trait Emitter {
    #[inline]
    fn emit<S: serde::Serialize>(&self, _event: &str, _payload: S) -> Result<(), String> {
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
    pub fn emit<S: serde::Serialize>(&self, _event: &str, _payload: S) -> Result<(), String> { Ok(()) }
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
