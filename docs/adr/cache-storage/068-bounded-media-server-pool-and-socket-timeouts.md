# ADR-068: Bounded Media Server Pool and Socket Timeouts

**Status:** Superseded by [ADR-084](../ui-layout/084-asset-format-capability-table.md) and [ADR-091](../foundations/091-desktop-runtime-migration-electron-napi.md).

**Decision (TL;DR):** Media was streamed through a bounded loopback HTTP server with socket timeouts because the pre-Electron webview could not serve `<video>`/`<audio>` over a custom scheme.

## Why superseded

Electron's `asset://` scheme serves media directly with range support; no loopback server exists. ADR-084 owns the current in-app/system format split.
