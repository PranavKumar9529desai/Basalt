// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! Linux/BSD backend for the CEF external message pump.
//!
//! Upstream cefclient:
//! <https://github.com/chromiumembedded/cef/blob/b41c5c64fc50871630678e3d0c8c9bfe77cc6353/tests/shared/browser/main_message_loop_external_pump_linux.cc>
//!
//! Mirrors cefclient's `main_message_loop_external_pump_linux.cc`: a custom
//! low-priority `GSource` is attached to the default GLib context, delayed work
//! is tracked as an absolute deadline, and cross-thread scheduling wakes the
//! GLib poll through a pipe.

use std::{
  mem,
  os::raw::{c_int, c_uint},
  sync::Weak,
  time::{Duration, Instant},
};

use gtk::glib::{self, ffi, translate::ToGlibPtr};

use super::PumpState;

#[repr(C)]
struct WorkSource {
  source: ffi::GSource,
  source_state: *mut SourceState,
}

struct SourceState {
  state: Weak<PumpState>,

  // The time when we need to do delayed work.
  delayed_work_time: Option<Instant>,

  // We use a wakeup pipe to make sure we'll get out of the glib polling phase
  // when another thread has scheduled us to do some work. There is a glib
  // mechanism g_main_context_wakeup, but this won't guarantee that our event's
  // Dispatch() will be called.
  wakeup_pipe_read: c_int,
  wakeup_pipe_write: c_int,

  // Boxed to keep the GPollFD address stable while it is registered with the
  // work source.
  wakeup_gpollfd: Box<ffi::GPollFD>,
}

pub(super) struct PlatformPump {
  // The work source. It is destroyed when the message pump is destroyed.
  work_source: *mut ffi::GSource,
  source_state: Box<SourceState>,
}

// SAFETY: `on_schedule_message_pump_work` is the only method called from other
// threads, and it only writes to the wakeup pipe. GLib source/timer state is
// mutated on the owner thread when GLib dispatches the attached source.
unsafe impl Send for PlatformPump {}

impl PlatformPump {
  pub(super) fn new(state: Weak<PumpState>) -> Self {
    // winit-gtk4 drives callbacks from GLib's default MainContext.
    let context = glib::MainContext::default();

    // Create our wakeup pipe, which is used to flag when work was scheduled.
    let mut fds = [0; 2];
    let ret = unsafe { libc::pipe(fds.as_mut_ptr()) };
    assert_eq!(ret, 0, "failed to create CEF message pump wakeup pipe");

    let mut source_state = Box::new(SourceState {
      state,
      delayed_work_time: None,
      wakeup_pipe_read: fds[0],
      wakeup_pipe_write: fds[1],
      wakeup_gpollfd: Box::new(ffi::GPollFD {
        fd: fds[0],
        events: ffi::G_IO_IN as _,
        revents: 0,
      }),
    });

    let work_source = unsafe {
      let source = ffi::g_source_new(
        &raw mut WORK_SOURCE_FUNCS,
        mem::size_of::<WorkSource>() as c_uint,
      );
      assert!(
        !source.is_null(),
        "failed to create CEF message pump GSource"
      );

      (*(source as *mut WorkSource)).source_state = &mut *source_state;
      ffi::g_source_add_poll(source, &mut *source_state.wakeup_gpollfd);
      // Use a low priority so that we let other events in the queue go first.
      ffi::g_source_set_priority(source, ffi::G_PRIORITY_DEFAULT_IDLE);
      // This is needed to allow Run calls inside Dispatch.
      ffi::g_source_set_can_recurse(source, ffi::GTRUE);
      ffi::g_source_attach(source, context.to_glib_none().0);
      source
    };

    Self {
      work_source,
      source_state,
    }
  }

  pub(super) fn on_schedule_message_pump_work(&mut self, delay_ms: i64) {
    // This can be called on any thread, so we don't want to touch any state
    // variables as we would then need locks all over. This ensures that if we
    // are sleeping in a poll that we will wake up.
    let written = retry_eintr(|| unsafe {
      libc::write(
        self.source_state.wakeup_pipe_write,
        (&delay_ms as *const i64).cast(),
        mem::size_of::<i64>(),
      )
    });
    if written != mem::size_of::<i64>() as isize {
      log::error!("could not write to the CEF message pump wakeup pipe");
    }
  }

  pub(super) fn set_timer(&mut self, delay_ms: i64) {
    debug_assert!(delay_ms > 0);

    let now = Instant::now();
    self.source_state.delayed_work_time = Some(now + Duration::from_millis(delay_ms as u64));
  }

  pub(super) fn kill_timer(&mut self) {
    self.source_state.delayed_work_time = None;
  }

  pub(super) fn is_timer_pending(&self) -> bool {
    get_time_interval_milliseconds(self.source_state.delayed_work_time) > 0
  }
}

impl Drop for PlatformPump {
  fn drop(&mut self) {
    unsafe {
      ffi::g_source_destroy(self.work_source);
      ffi::g_source_unref(self.work_source);
      libc::close(self.source_state.wakeup_pipe_read);
      libc::close(self.source_state.wakeup_pipe_write);
    }
  }
}

// Return a timeout suitable for the glib loop, -1 to block forever,
// 0 to return right away, or a timeout in milliseconds from now.
fn get_time_interval_milliseconds(from: Option<Instant>) -> c_int {
  let Some(from) = from else {
    return -1;
  };

  // Be careful here. Instant has finer precision than milliseconds, but GLib
  // wants a value in milliseconds. If there are 5.5ms left, should the delay be
  // 5 or 6? It should be 6 to avoid executing delayed work too early.
  let now = Instant::now();
  let delay = from
    .checked_duration_since(now)
    .map(|duration| (duration.as_secs_f64() * 1000.0).ceil() as c_int)
    .unwrap_or(-1);

  // If this value is negative, then we need to run delayed work soon.
  if delay < 0 { 0 } else { delay }
}

// From base/posix/eintr_wrapper.h.
// This provides a wrapper around system calls which may be interrupted by a
// signal and return EINTR. See man 7 signal.
fn retry_eintr<F>(mut f: F) -> isize
where
  F: FnMut() -> isize,
{
  loop {
    let result = f();
    if result != -1 || std::io::Error::last_os_error().raw_os_error() != Some(libc::EINTR) {
      return result;
    }
  }
}

unsafe fn source_state(source: *mut ffi::GSource) -> *mut SourceState {
  unsafe { (*(source as *mut WorkSource)).source_state }
}

// Return the timeout we want passed to poll.
unsafe fn handle_prepare(source_state: *mut SourceState) -> c_int {
  // We don't think we have work to do, but make sure not to block longer than
  // the next time we need to run delayed work.
  let delayed_work_time = unsafe { (*source_state).delayed_work_time };
  get_time_interval_milliseconds(delayed_work_time)
}

unsafe fn handle_check(source_state: *mut SourceState) -> bool {
  // We usually have a single message on the wakeup pipe, since we are only
  // signaled when the queue went from empty to non-empty, but there can be
  // two messages if a task posted a task, hence we read at most two bytes.
  // The glib poll will tell us whether there was data, so this read shouldn't
  // block.
  let have_wakeup = {
    let wakeup_gpollfd = unsafe { &*(*source_state).wakeup_gpollfd };
    (wakeup_gpollfd.revents & ffi::G_IO_IN as u16) != 0
  };
  if have_wakeup {
    let mut delay_ms = [0_i64; 2];
    let num_bytes = retry_eintr(|| unsafe {
      libc::read(
        (*source_state).wakeup_pipe_read,
        delay_ms.as_mut_ptr().cast(),
        mem::size_of::<i64>() * 2,
      )
    });

    if num_bytes < mem::size_of::<i64>() as isize {
      log::error!("error reading from the CEF message pump wakeup pipe");
    }
    if num_bytes == mem::size_of::<i64>() as isize
      && let Some(state) = unsafe { (*source_state).state.upgrade() }
    {
      state.on_schedule_work(delay_ms[0]);
    }
    if num_bytes == (mem::size_of::<i64>() * 2) as isize
      && let Some(state) = unsafe { (*source_state).state.upgrade() }
    {
      state.on_schedule_work(delay_ms[1]);
    }
  }

  let delayed_work_time = unsafe { (*source_state).delayed_work_time };
  if get_time_interval_milliseconds(delayed_work_time) == 0 {
    // The timer has expired. That condition will stay true until we process
    // that delayed work, so we don't need to record this differently.
    return true;
  }

  false
}

unsafe fn handle_dispatch(source_state: *mut SourceState) {
  if let Some(state) = unsafe { (*source_state).state.upgrade() } {
    state.on_timer_timeout();
  }
}

unsafe extern "C" fn work_source_prepare(
  source: *mut ffi::GSource,
  timeout_ms: *mut c_int,
) -> ffi::gboolean {
  if !timeout_ms.is_null() {
    let source_state = unsafe { source_state(source) };
    unsafe { *timeout_ms = handle_prepare(source_state) };
  }

  // We always return FALSE, so that our timeout is honored.  If we were
  // to return TRUE, the timeout would be considered to be 0 and the poll
  // would never block.  Once the poll is finished, Check will be called.
  ffi::GFALSE
}

unsafe extern "C" fn work_source_check(source: *mut ffi::GSource) -> ffi::gboolean {
  let source_state = unsafe { source_state(source) };
  // Only return TRUE if Dispatch should be called.
  if unsafe { handle_check(source_state) } {
    ffi::GTRUE
  } else {
    ffi::GFALSE
  }
}

unsafe extern "C" fn work_source_dispatch(
  source: *mut ffi::GSource,
  _callback: ffi::GSourceFunc,
  _user_data: ffi::gpointer,
) -> ffi::gboolean {
  let source_state = unsafe { source_state(source) };
  unsafe { handle_dispatch(source_state) };
  // Always return TRUE so our source stays registered.
  ffi::GTRUE
}

// I wish these could be const, but g_source_new wants non-const.
static mut WORK_SOURCE_FUNCS: ffi::GSourceFuncs = ffi::GSourceFuncs {
  prepare: Some(work_source_prepare),
  check: Some(work_source_check),
  dispatch: Some(work_source_dispatch),
  finalize: None,
  closure_callback: None,
  closure_marshal: None,
};

/// What [`destroy_chromium_work_source`] found, kept distinct so a missing source can be
/// diagnosed instead of looking like a fix that silently stopped working.
pub(crate) enum WorkSourceRemoval {
  /// Found and destroyed; carries how many matched.
  Destroyed(usize),
  /// libcef resolved but no source matched. Either upstream already stopped attaching it,
  /// or the identification criteria below no longer describe it.
  NotFound,
  /// `cef_initialize`'s address did not resolve to a loaded module, so no source could be
  /// compared against it. The `dladdr` assumption broke; nothing was inspected.
  NoLibcef,
}

/// Upper bound for the id scan when a probe source cannot be attached (an unusable
/// context returns id 0). Sources attached before the main loop runs are few and their
/// ids small, so this is generous.
const SOURCE_SCAN_CEILING: c_uint = 4096;

/// Destroys the work source Chromium's `base::MessagePumpGlib` left attached to the
/// default GLib context.
///
/// Ported from <https://github.com/tauri-apps/tauri/issues/16189>. With
/// `external_message_pump` set, CEF runs the UI thread on `MessagePumpExternal`, a
/// `MessagePumpForUI` (i.e. `MessagePumpGlib` on Linux) whose `Run` never executes.
/// The base-class constructor still attaches `work_source_` to
/// `g_main_context_default()`, and `MessagePumpGlib::HandlePrepare` short-circuits to a
/// zero timeout while `state_` is null — which it is for the whole life of an
/// external-pump process, since only `Run` sets it. Its `check` consequently never
/// succeeds, so every blocking `g_main_context_iteration(TRUE)` the host makes returns
/// immediately and the main thread spins at 100% of a core, focused or not.
///
/// Scheduling reaches this runtime's own pump through `OnScheduleMessagePumpWork`, so
/// that source has nothing left to do. Destroying it early is safe: `MessagePumpGlib`'s
/// destructor calls `g_source_destroy` again later, which GLib treats as a no-op for an
/// already-destroyed source.
///
/// Identified structurally rather than by symbol: `prepare` living in libcef,
/// `G_PRIORITY_DEFAULT_IDLE` (`kPriorityWork`), and a single pollfd that is a FIFO (its
/// wakeup pipe; Chromium's X11 event source polls a socket instead).
///
/// Two assumptions are load-bearing and silent if broken: taking `cef_initialize`'s
/// address resolves to libcef itself (not a PLT stub in our executable), and GLib hands
/// out source ids sequentially from 1 in this context. Both are reported rather than
/// assumed — see [`WorkSourceRemoval`].
///
/// RETIRE THIS once the vendored `tauri-runtime-cef` ships its own fix: upstream landing
/// it makes this report `NotFound`, which is expected and harmless rather than a
/// conflict.
///
/// Must run on the thread that owns the default context, after `cef::initialize`.
pub(crate) fn destroy_chromium_work_source() -> WorkSourceRemoval {
  let Some(cef_base) = module_base(cef::sys::cef_initialize as *const libc::c_void) else {
    return WorkSourceRemoval::NoLibcef;
  };

  let mut destroyed = 0;

  // SAFETY: this runs on the thread that owns the default context, before the main loop
  // starts, so no source can be dispatched or freed underneath the walk. Within it:
  // - `g_main_context_default` is GLib's singleton; it is never freed and this borrows it.
  // - the probe source is owned by us, attached, then destroyed and unref'd here.
  // - `g_main_context_find_source_by_id` returns a borrowed pointer that stays valid while
  //   the source remains attached; we never unref or free a source we looked up, and the
  //   only source we destroy is the one matched below.
  // - `source_funcs`, when non-null, points at a static function table in a loaded DSO, so
  //   reading `prepare` through it is valid for the process lifetime.
  // - a source with exactly one pollfd got it from `g_source_add_poll`, whose `data` is the
  //   caller's `GPollFD`; that is the only case the walk dereferences.
  // - the fd is open for as long as its source is attached, so `fstat` is valid here.
  unsafe {
    let context = ffi::g_main_context_default();

    // Source ids are allocated sequentially, so a fresh attach yields the next one and
    // bounds the scan without walking a context we cannot enumerate directly. Ids of
    // already-destroyed sources come back null and must not end the scan. An attach that
    // fails (id 0) falls back to a fixed ceiling rather than scanning nothing.
    let probe = ffi::g_idle_source_new();
    let attached = ffi::g_source_attach(probe, context);
    ffi::g_source_destroy(probe);
    ffi::g_source_unref(probe);
    let upper = if attached == 0 {
      SOURCE_SCAN_CEILING
    } else {
      attached
    };

    for id in 1..upper {
      let source = ffi::g_main_context_find_source_by_id(context, id);
      if source.is_null() || (*source).source_funcs.is_null() {
        continue;
      }
      let Some(prepare) = (*(*source).source_funcs).prepare else {
        continue;
      };
      if module_base(prepare as *const libc::c_void) != Some(cef_base)
        || ffi::g_source_get_priority(source) != ffi::G_PRIORITY_DEFAULT_IDLE
      {
        continue;
      }
      let poll_fds = (*source).poll_fds;
      if poll_fds.is_null() || !(*poll_fds).next.is_null() {
        continue;
      }
      let fd = (*((*poll_fds).data as *const ffi::GPollFD)).fd;
      let mut stat: libc::stat = mem::zeroed();
      if libc::fstat(fd, &mut stat) != 0 || (stat.st_mode & libc::S_IFMT) != libc::S_IFIFO {
        continue;
      }
      ffi::g_source_destroy(source);
      destroyed += 1;
    }
  }

  if destroyed == 0 {
    WorkSourceRemoval::NotFound
  } else {
    WorkSourceRemoval::Destroyed(destroyed)
  }
}

fn module_base(address: *const libc::c_void) -> Option<*mut libc::c_void> {
  // SAFETY: `Dl_info` is plain old data, so an all-zero value is valid; `dladdr` fills it
  // for a code address and leaves it untouched on failure, which is why the result is
  // checked before the base is read. `address` is a code pointer from a loaded module (or
  // its PLT stub — see the caller's note on resolution).
  let mut info: libc::Dl_info = unsafe { mem::zeroed() };
  (unsafe { libc::dladdr(address, &mut info) } != 0).then_some(info.dli_fbase)
}
