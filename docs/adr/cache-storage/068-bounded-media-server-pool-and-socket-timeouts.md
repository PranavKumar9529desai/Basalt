# ADR-068: Bounded MediaServerPool, Socket Timeouts & Canonical Path Cache

- **Status:** Accepted (Implemented 2026-10-17)
- **Deciders:** Basalt Core
- **Consulted:** Architecture, Performance Baseline, Media Streaming, CEF Runtime

---

## Context and Problem Statement

`apps/tauri/src-tauri/src/commands/media/server.rs` implements a loopback HTTP server (`127.0.0.1:port`) to serve images, audio, and video embeds to the webview.

### Why Loopback HTTP is Mandatory (ADR-027 Re-affirmation)
1. **Linux WebKitGTK / GStreamer Architecture:** On Linux, WebKit delegates HTML5 `<video>` and `<audio>` decoding directly to system GStreamer (`uridecodebin`). GStreamer's network backend (`souphttpsrc`) only supports standard `http://` and `file://` schemes (WebKit Bug 146351, Tauri #3725). Custom URI schemes (`asset://` or `tauri://`) fail completely for media playback.
2. **HTTP 206 Partial Content (Byte-Range Requests):** Video seeking requires `Range: bytes=start-end` streaming and `Content-Range` responses. Native browser engines scrub and buffer media via HTTP range semantics.

### The Current Failure Modes in `server.rs`
Lines 44–55 currently execute:
```rust
for conn in listener.incoming() {
    let Ok(stream) = conn else { continue };
    let h = handle.clone();
    std::thread::spawn(move || handle_connection(stream, h));
}
```
1. **Thread Allocation Storms:**
   Because `server.rs` sets `Connection: close` on responses, browsers cannot pool sockets via HTTP keep-alive. Opening a note or canvas containing 50 screenshots spawns **50 operating system threads simultaneously**, allocating ~400 MiB virtual memory and creating severe CPU context-switching churn.
2. **Filesystem Syscall Amplification:**
   For every single image request, `resolve_vault_path` runs:
   ```rust
   let root = basalt_types::path_utils::canonicalize(vault_root).ok()?;
   let canonical = basalt_types::path_utils::canonicalize(&candidate).ok()?;
   ```
   50 image tiles trigger **100 `canonicalize()` syscalls** + **50 `is_file()` stats**. Each canonicalize traverses every path segment from `/` to leaf, creating kernel dentry cache contention.

### The Head-of-Line (HoL) Video Deadlock Hazard
A naive fixed threadpool (e.g., 4 worker threads) introduces a catastrophic deadlock:
- When a user pauses or buffers a `<video>`, Chromium pauses socket reads (TCP receive window drops to zero).
- In `write_response`:
  ```rust
  if stream.write_all(&buf[..n]).is_err() { return; }
  ```
  `write_all` blocks synchronously on kernel TCP backpressure.
- If 4 video elements are loaded, **all 4 worker threads become permanently blocked**.
- **Result:** The media server deadlocks. Subsequent image requests (`<img>`) on the canvas wait in the queue indefinitely.

---

## Decision

We replace unpooled `std::thread::spawn` with a **Bounded Worker Pool with Mandatory Socket Timeouts** and an **In-Memory Target Path LRU Cache**:

### 1. Bounded Worker Pool with Socket Timeouts
- Use a worker pool sized to `std::cmp::max(8, num_cpus * 2)` threads.
- **Mandatory Socket Timeouts:** Immediately upon accepting a connection:
  ```rust
  stream.set_read_timeout(Some(std::time::Duration::from_secs(5)))?;
  stream.set_write_timeout(Some(std::time::Duration::from_secs(5)))?;
  ```
  If a paused or slowly buffering video stream stalls on TCP backpressure for >5 seconds, the socket write times out, closing the connection and freeing the worker thread for image requests.

### 2. Vault Root Memoization & LRU Target Path Cache
1. **Vault Root Memoization:** Stop calling `canonicalize(vault_root)` on every request. The canonical vault root is cached once when the vault is opened or switched (`AppState` / `VaultSession`).
2. **LRU Canonicalization Cache:** Maintain a thread-safe LRU cache in `server.rs` (`parking_lot::Mutex<LruCache<String, PathBuf>>`, capacity 512):
   ```rust
   // Target resolution:
   if let Some(cached_abs) = path_cache.lock().get(target) {
       return Some(cached_abs.clone());
   }
   // Miss: resolve, canonicalize once, and insert
   ```
   - Target resolution drops from two filesystem traversals down to **~30 nanoseconds** in memory.
   - Cache is invalidated on vault switches and asset reorganize commands.

---

## Consequences

### Positive
- **Thread Stability:** Caps media server OS thread consumption to a deterministic upper bound (8–16 threads) regardless of asset density.
- **Deadlock-Free Streaming:** Socket timeouts prevent paused video players from blocking image loading.
- **60 FPS Canvas Navigation:** Eliminates 100+ filesystem canonicalization syscalls during infinite canvas pans and image gallery loads.

- Video scrubbing over extremely high-latency network tunnels (>5s stall) will trigger a timeout and reconnect. (Standard HTTP streaming behavior).

---

## Implementation Notes

Implemented in commits `c4285402` and `21c4a93a`:
1. **Worker Pool Architecture (`apps/tauri/src-tauri/src/commands/media/server.rs`):**
   - Bounded thread pool sized to `std::cmp::max(8, available_parallelism * 2)` worker threads named `media-worker-{i}`.
   - Decoupled `media-server-accept` thread dispatching bare `TcpStream`s via an internal `mpsc::channel`.
   - Concurrent worker-side 5-second socket read and write timeouts applied on dequeue, eliminating `setsockopt` serialization bottlenecks on the accept thread.
2. **Zero-Allocation LRU Cache & Invalidation:**
   - `PATH_CACHE: LazyLock<parking_lot::Mutex<LruCache<String, PathBuf>>>` (512 entries).
   - Zero-allocation fast-path lookup via `cache.get(target)` using `&str`.
   - Canonical vault root memoized in `CANONICAL_ROOT_CACHE`.
   - Invalidation via `clear_path_cache()` wired into `commands/boot/set_vault.rs`, `commands/boot/perform.rs`, and `commands/assets/reorganize.rs`.
3. **Automated Verification:**
   - Unit test `path_cache_caches_resolutions_and_clears_properly` verifying zero-syscall hits and post-switch eviction.
   - Unit test `socket_timeouts_applied_on_accepted_stream` validating SO_RCVTIMEO and SO_SNDTIMEO duration.
   - Wire-level protocol tests covering HTTP 200, Range 206, and bodyless 304 responses.
