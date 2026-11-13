# ADR-027: Embed Rendering — Real Media in Every Surface

**Decision (TL;DR):** Embedded media (`![[...]]`) renders as real `<img>`, `<video>`, or `<audio>` elements in every editor surface, resolved through the shared asset URL seam.

**Status:** Superseded by [ADR-084](../ui-layout/084-asset-format-capability-table.md) and [ADR-091](../foundations/091-desktop-runtime-migration-electron-napi.md).

## Why superseded

This ADR's loopback HTTP media server existed because the pre-Electron webview could not serve `<video>`/`<audio>` over a custom scheme. Electron's `asset://` scheme serves media directly, and ADR-084 owns the format/surface contract.

The embed pipeline decisions that remain in the code are:

- table cells and live preview render real media;
- wikilink clicks resolve through the shared link identity;
- extension-less stems resolve by unique filename;
- unresolved targets fall back to an editable chip.

See ADR-084 for the current in-app/system surface split.
