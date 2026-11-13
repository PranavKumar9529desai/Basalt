# ADR-053: Pre-Electron Runtime Migration

**Status:** Superseded by [ADR-091](091-desktop-runtime-migration-electron-napi.md).

**Decision (TL;DR):** The pre-Electron webview was replaced by an embedded Chromium runtime to remove engine variance, codec gaps, drag/key-repeat bugs, and boot contention.

## Why superseded

ADR-091 replaced that runtime with Electron + Node-API. The failure analysis, measurements, and migration record live in ADR-091. This stub exists only to preserve the decision trail; do not extend it.
