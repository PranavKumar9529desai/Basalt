# Ui Layout ADRs

| ADR | Decision |
| --- | --- |
| [0001](0001-design-tokens.md) | All colors via `--sat-*` tokens and shadcn primitives; alias chain, contrast/depth gates, seed-based palette engine, real-chrome previews, Obsidian fill parity |
| [0009](0009-typography.md) | Inter + one heading scale; tokenized editor surface rhythm; one closed `sat-type-*` scale with a single prose font wired into the editor |
| [0022](0022-single-renderer.md) | One CM6 view for edit and reading mode; read-only extension stack reused by search preview and PDF export |
| [0043](0043-workspace-layout.md) | One geometry authority: recursive split tree + dock-of-groups, normalized partition tree, direct-DOM sash resizing, windowed stack tabs, desktop-tier performance — geometry amended by [0139](0139-unified-imperative-workspace-and-app-hub.md) |
| [0061](0061-live-preview-interactions.md) | Pointer-gated syntax reveal, selection-aware link/tag hits, mouse-up toolbar, and `.cm-scroller` as the sole scroll owner |
| [0062](0062-navigation-surfaces.md) | Rust content facts → registry ownership → one `openNote` dispatch; durable Obsidian tab model with modes and v3 persistence |
| [0077](0077-entry-architecture.md) | Pure route loader, `bootstrapSession`, deferred tree seed, `WorkspaceShell`, declarative preloading and React 19 primitives |
| [0084](0084-asset-formats.md) | One generated `ext → kind/mime/surface` table; `system` is first-class; `html` only via `widget://`, never `asset://` |
| [0117](0117-file-picker-seam.md) | One shared file picker module; shell-installed candidate sources; caller-owned confirmation; no global picker or registry |
| [0118](0118-tab-strip-motion.md) | One measured-FLIP path for open, close and reorder; 140 ms, rapid-close width freeze, strip-local module, no store intent |
| [0125](0125-unified-card-preview-surface.md) | Unified `--sat-surface-2` card previews with transparent thumbnail editors, static asset badges, and `ViewServices.showNotice` toasts |
| [0126](0126-workspace-state-architecture.md) | Four-tier workspace state architecture: Rust `WorkspaceDb` + Moka + sorted tree, headless `WorkspaceRuntime` (`DisposableStore`), `AppShell`/`Workspace` rename, TkDodo per-leaf stores, `TabModel`/`tabRuntime` split — Tier 2 superseded by [0139](0139-unified-imperative-workspace-and-app-hub.md) |
| [0136](0136-ui-sdk-primitive-seam.md) | UI SDK primitives behind `packages/ui` adapters only (lint-enforced seam); exact beta pin and upgrade policy; agent bridge as ADR-0092 catalog tools; chunk band gates in `chunks.test.ts` |
| [0132](0132-shared-reflow-player.md) | One shared measured-FLIP player for the tab strip and keyed lists; fixed membership policy, no public list interface yet |
| [0134](0134-document-preview-pipeline.md) | Unified `document preview` pipeline: keep Excalidraw `exportToSvg` with `0ms` compact debounce and 2-slot frame-yielding queue, single renderer `PreviewLruCache` tier (no Rust preview cache), `8ms` CM6 cold-mount stagger, idle `preview adapter` prefetch |
| [0139](0139-unified-imperative-workspace-and-app-hub.md) | One imperative `Workspace` tree (`main`/`left`/`right` all recursive), `LeafPortalHost` single-React-tree portals, zero-dependency pointer `DragController` (no `@dnd-kit`), v4 `WorkspaceSnapshot` with one-way v3→v4 migration, headless `App` hub with push-invalidation / pull-on-read |
