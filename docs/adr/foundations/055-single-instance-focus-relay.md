# ADR-055: Single Instance — A Relaunch Focuses the Running Window

**Status:** Superseded by [ADR-091](091-desktop-runtime-migration-electron-napi.md).

**Decision (TL;DR):** A relaunch becomes a focus request on the running window. The process singleton is acquired before the runtime initializes, and a failed acquisition exits cleanly instead of aborting.

## Why superseded

Electron's `app.requestSingleInstanceLock()` plus the `second-instance` event replaced the custom loopback relay. The behavior is unchanged: a second launch focuses the existing window and exits.
