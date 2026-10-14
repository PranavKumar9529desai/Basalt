# Obsidian workspace and vault: first-party findings

**Research date:** 2026-10-14  
**Scope:** Obsidian's actual coding-workspace model and vault layout, using official Obsidian Help and Developer Documentation as the authoritative sources, with the local REA-extracted bundle included only as labelled corroboration.

> A local artifact is present at `/home/pranav/Projects/obsidian-bundle/`, but it is a reverse-engineering bundle extracted/analyzed with REA rather than an official Obsidian publication. It is cited only as lower-confidence corroborating context below; the factual findings and URLs in this note are anchored to linked first-party documentation. Sections labelled **[Inference]** translate those facts into architecture implications for Basalt.

## Executive summary

- An Obsidian desktop workspace is a container around a central content area, left/right sidebars, a left-side ribbon, and a bottom-right status bar. The central area and sidebars are composed of tab groups that can be split and rearranged. [Obsidian Help: Workspace](https://help.obsidian.md/workspace), [Tabs](https://help.obsidian.md/tabs), [Sidebar](https://help.obsidian.md/sidebar)
- The Developer Documentation models the workspace as a tree: parent nodes are splits or tab groups, and leaves host typed views. The built-in workspace has special left, right, and root splits. [Obsidian Developer Documentation: Workspace](https://docs.obsidian.md/Plugins/User+interface/Workspace)
- A vault is a normal local folder with subfolders containing Markdown notes, attachments, and an Obsidian configuration folder. Obsidian also supports several non-Markdown formats and can embed many of them. [How Obsidian stores data](https://help.obsidian.md/data-storage), [Manage vaults](https://help.obsidian.md/manage-vaults), [Accepted file formats](https://help.obsidian.md/file-formats), [Attachments](https://help.obsidian.md/attachments)
- Workspace state is persisted separately from note content. The documented `.obsidian/workspace.json` and `.obsidian/workspaces.json` files hold the current and named workspace layouts; global settings and IndexedDB data live outside the vault. [How Obsidian stores data](https://help.obsidian.md/data-storage)
- Plugins extend the app by registering commands and typed custom views, creating or finding workspace leaves, adding ribbon/status-bar UI, and using Vault APIs for files. [Views](https://docs.obsidian.md/Plugins/User+interface/Views), [Workspace](https://docs.obsidian.md/Plugins/User+interface/Workspace), [Vault](https://docs.obsidian.md/Plugins/Vault), [Build a plugin](https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin)

## 1. Workspace structure

### 1.1 Desktop regions

The Help documentation identifies these desktop workspace components:

- **Ribbon:** vertical strip on the left.
- **Sidebars:** left and right, each collapsible; sidebar tab groups can be split vertically and sidebar tabs are icon-oriented.
- **Central content area:** tab groups that can split vertically or horizontally.
- **Status bar:** bottom-right area. [Workspace](https://help.obsidian.md/workspace)

The left sidebar holds plugin-created tabs such as Backlinks, Outgoing links, and File explorer. Desktop users can also drag notes into a sidebar to keep them visible alongside the main editor. The left sidebar includes the ribbon. [Sidebar](https://help.obsidian.md/sidebar)

The ribbon is a command surface. Desktop users can reorder or hide actions and hide/show the ribbon; its customized layout is remembered across sessions. [Ribbon](https://help.obsidian.md/ribbon)

The status bar displays small pieces of file, vault, or status information. Both core and community plugins can add status items; items can be interactive or informational. [Status bar](https://help.obsidian.md/status-bar)

### 1.2 Tabs, groups, splits, and stacking

Obsidian permits arbitrarily many tabs and allows custom layouts to persist across app openings. Every tab belongs to a tab group. Tabs can be reordered, moved between groups, split right or down, dragged into sidebars, and (on desktop) dragged into a separate pop-out window. A tab group can also stack tabs so they slide over one another. [Tabs](https://help.obsidian.md/tabs)

Sidebar behavior is deliberately different from the central editor: plugins normally create sidebar tabs, one tab is visible per pane, and sidebar tabs can be rearranged, pinned, or moved into the main editor. Sidebar tab groups can be created by dragging a tab above or below an existing group. [Sidebar](https://help.obsidian.md/sidebar)

### 1.3 Tree and leaf/view model

The Developer Documentation gives the structural model explicitly:

- The workspace is a **tree data structure**.
- Parent nodes are either **splits** (lay children out along a vertical or horizontal direction) or **tabs** (show one child while hiding the others).
- The workspace has special `left`, `right`, and `root` split items.
- A **leaf** is a window that displays content through a typed **view**. The view type determines how content is rendered (for example, a graph view).
- The root split defaults to vertical; side splits have constrained nesting and put tab items directly under their split. [Developer Documentation: Workspace](https://docs.obsidian.md/Plugins/User+interface/Workspace)

This is more specific than a generic “pane” abstraction: layout topology, tab selection, dock placement, and leaf view type are separate concepts.

### 1.4 Linked views

A linked view is a tab that references another tab and changes when the referenced tab changes. The Help documentation gives Graph view, Backlinks, and Outline as linked-view examples for a note tab. [Tabs — Linked views](https://help.obsidian.md/tabs#Linked%20views)

## 2. Vault structure

### 2.1 Filesystem boundary

A vault is a folder on the local filesystem, including subfolders. It contains notes, attachments, and the configuration folder. An existing ordinary folder can be opened as a vault, and multiple folders can be opened as separate vaults. [Manage vaults](https://help.obsidian.md/manage-vaults)

Obsidian stores notes as Markdown-formatted plain-text files. Other editors and file managers can edit them, and Obsidian refreshes the vault after external changes. Obsidian warns against nesting one vault inside another because internal links are local to a vault and may not update correctly. [How Obsidian stores data](https://help.obsidian.md/data-storage)

### 2.2 Configuration folder and workspace files

By default, Obsidian creates a hidden `.obsidian` folder at the vault root. It contains vault-specific settings such as hotkeys, themes, and community plugins. The folder name can be overridden (for example, `.obsidian-awesome`) to use profiles or accommodate syncing setups. [Configuration folder](https://help.obsidian.md/configuration-folder), [How Obsidian stores data](https://help.obsidian.md/data-storage)

The data-storage documentation specifically identifies two layout files:

- `.obsidian/workspace.json` — current workspace layout.
- `.obsidian/workspaces.json` — saved workspace layouts.

Both update when opening a new file, and the documentation suggests that users managing vaults with Git may wish to put these files in `.gitignore`. [How Obsidian stores data](https://help.obsidian.md/data-storage)

The core **Workspaces** plugin saves and loads named layouts. A saved workspace includes open files and tabs plus the width and visibility of each sidebar. [Workspaces](https://help.obsidian.md/plugins/workspaces)

### 2.3 Notes, assets, and accepted formats

The documented built-in file types are:

- Markdown (`.md`), Bases (`.base`), and JSON Canvas (`.canvas`)
- Images (`.avif`, `.bmp`, `.gif`, `.jpeg`, `.jpg`, `.png`, `.svg`, `.webp`)
- Audio (`.flac`, `.m4a`, `.mp3`, `.ogg`, `.wav`, `.webm`, `.3gp`)
- Video (`.mkv`, `.mov`, `.mp4`, `.ogv`, `.webm`)
- PDF (`.pdf`)

Many image, audio, video, and PDF files can be embedded directly in notes. Community plugins can extend support for other formats. [Accepted file formats](https://help.obsidian.md/file-formats)

Attachments are regular filesystem files. By default, newly added attachments go at the vault root, but the user can configure the destination as the vault root, a specified folder, the current note's folder, or a subfolder under the current folder. [Attachments](https://help.obsidian.md/attachments)

### 2.4 Links and graph identity

Internal links support both Obsidian wikilinks (`[[Note]]`) and Markdown links (`[Note](Note.md)`). Folder-qualified links are rooted at the vault and use `/` separators. Obsidian can automatically update internal links when a file is renamed, and links to headings and blocks are supported. Block references are explicitly Obsidian-specific rather than standard Markdown. [Internal links](https://help.obsidian.md/links)

The data-storage documentation says the metadata cache powers features including Graph view and Outline view and can be rebuilt if it gets out of sync with vault files. [How Obsidian stores data](https://help.obsidian.md/data-storage)

## 3. Persistence and restoration

There are several distinct persistence mechanisms:

1. **Session/layout persistence:** tab arrangements and the workspace layout are persisted; the current layout is represented by `workspace.json`. [Tabs](https://help.obsidian.md/tabs), [How Obsidian stores data](https://help.obsidian.md/data-storage)
2. **Named layout persistence:** the Workspaces core plugin saves and restores named layouts containing open files/tabs and sidebar dimensions/visibility. [Workspaces](https://help.obsidian.md/plugins/workspaces)
3. **UI customization persistence:** the ribbon customization is remembered across sessions and can synchronize when app settings (including workspace files) are synchronized. [Ribbon](https://help.obsidian.md/ribbon)
4. **Index/cache persistence:** IndexedDB stores backend state such as Sync connections and preserves the metadata cache when the app is closed. [How Obsidian stores data](https://help.obsidian.md/data-storage)
5. **Plugin leaf lifecycle:** leaves added by a plugin remain in the workspace after that plugin is disabled unless the plugin removes them. After a plugin update, open leaves are reinitialized at their original position. [Developer Documentation: Workspace](https://docs.obsidian.md/Plugins/User+interface/Workspace), [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines)

The docs therefore describe restoration as more than “reopen the last note”: it includes a serializable layout tree, open-file/view state, dock geometry/visibility, named layouts, plugin-created leaves, and a separate metadata/index cache.

## 4. Plugin extensibility and view model

### 4.1 Typed views in leaves

Views determine how Obsidian displays content. A plugin can define a custom view by extending `ItemView`, returning a unique string from `getViewType()`, providing display text, and implementing `onOpen()`/`onClose()`. The plugin registers the view type with `registerView()` and can activate it in an existing or newly created workspace leaf. [Views](https://docs.obsidian.md/Plugins/User+interface/Views)

The view documentation warns that Obsidian may call a view factory more than once; plugins should not keep their own view references and should use workspace queries such as `getLeavesOfType()`. [Views](https://docs.obsidian.md/Plugins/User+interface/Views)

### 4.2 Workspace integration

Plugins can inspect all leaves, create leaves in the root or either sidebar, explicitly create a leaf under a chosen parent, set linked-view groups, and detach leaves. A plugin is responsible for removing leaves it created if it wants them gone when disabled. [Developer Documentation: Workspace](https://docs.obsidian.md/Plugins/User+interface/Workspace)

### 4.3 Vault/file integration

The Vault API exposes Markdown files and all visible files, cached reads, writes, atomic `process()` updates, deletion/trashing, and file/folder lookup. The docs recommend Vault APIs over the lower-level adapter because Vault provides caching and serializes file operations to avoid races. [Vault](https://docs.obsidian.md/Plugins/Vault), [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines)

Obsidian's plugin tutorial places an installable plugin under `.obsidian/plugins/<plugin-id>`, compiles it to `main.js`, and loads it through Community plugins. The tutorial also recommends a separate development vault to avoid unintended vault changes. [Build a plugin](https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin)

Plugins can also add ribbon actions and status-bar items, which makes those chrome regions extension points rather than fixed-only application UI. [Build a plugin](https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin), [Status bar](https://help.obsidian.md/status-bar)

## 5. Local reverse-engineering artifact (corroboration only)

The local bundle README describes itself as an “Obsidian Architecture & Implementation Blueprint,” extracted and analyzed from Obsidian 1.14+ using REA. Relevant local artifacts are:

- `obsidian-bundle/workspace/README.md` — reverse-engineered split-tree, leaf lifecycle, and workspace persistence notes.
- `obsidian-bundle/vault/README.md` — reverse-engineered virtual file tree, IndexedDB recovery, and global multi-vault notes.
- `obsidian-bundle/api/obsidian.d.ts` — local copy of the public TypeScript declarations.

These local files are **not treated as authoritative first-party source**: the bundle README identifies them as extracted/analyzed material, and its internal schemas/runtime claims are not independently verified here. The official Help and Developer Documentation links above therefore carry **high confidence** for documented public behavior; the local bundle is **medium/low confidence** corroboration for implementation details and should not define Basalt contracts. The REA analysis evidence identifier supplied for this artifact is `ev_cfe1979e27615c86898345c0d85e21d733d280cc21a02fa0e3a124a39a5fcd73`.


## 6. Implications for Basalt architecture **[Inference]**

These are design implications derived from the documented Obsidian model, not claims about Basalt's current implementation:

1. **Keep three persistence domains separate.** Model vault content (user files), per-vault configuration/layout (`.obsidian`-equivalent), and global/index data (system settings and metadata cache) independently. This prevents workspace restoration or cache rebuilds from being coupled to note writes.
2. **Represent layout as a typed tree.** Use explicit split, tabs, and leaf nodes with orientation, selected child, dock (`left`/`right`/`root`), dimensions, and view state. Avoid flattening every pane into one list; the documented tree model requires nested topology and different side-dock rules.
3. **Treat view types as a registry boundary.** A leaf should resolve its view from a stable type identifier and serialized state. This lets core and plugin views share the same layout/restoration machinery while allowing multiple instances and factory re-creation.
4. **Make plugin lifecycle ownership explicit.** Provide registration/disposal for commands, ribbon/status-bar items, event listeners, views, and created leaves. Do not retain stale view instances; query the workspace by type/leaf when needed.
5. **Separate file identity, link resolution, and indexing.** Vault-root-relative paths, Markdown/wikilink syntax, heading/block targets, rename updates, and a metadata cache are distinct concerns. A watcher plus incremental metadata index is a better seam than making view code scan the filesystem.
6. **Use safe, serialized file mutation.** External edits are expected, and the first-party API emphasizes cached reads for display and atomic processing for writes. Basalt's vault service should centralize conflict-aware, serialized mutations rather than allowing each plugin to write files directly.
7. **Persist layout deliberately and cheaply.** Because workspace files change as users open files and adjust layout, persistence should be debounced and failure-tolerant, while note writes remain durable and independent. Named workspace snapshots should be versioned separately from the live session layout.
8. **Preserve interoperability deliberately.** Supporting ordinary Markdown links alongside wikilinks improves portability; block references, embeds, and custom view state can remain explicit Basalt extensions when they are not standard Markdown.

## Limitations

- This research used the local reverse-engineering artifact only as explicitly labelled corroboration; it does not claim that that artifact is official or that its internal schemas are stable.
- Official Help describes user-visible behavior and named files but does not specify every field/schema in `workspace.json` or `workspaces.json`; exact serialization should not be inferred from this note.
- The Developer Documentation describes the public plugin model, not Obsidian's private renderer, event-loop, database, or undocumented plugin behavior.
- Platform-specific differences (desktop, mobile, and tablet) exist; the workspace details above focus on desktop unless a source explicitly says otherwise.
- Architecture implications are labelled **[Inference]** and should be validated against Basalt's current code and product requirements.
