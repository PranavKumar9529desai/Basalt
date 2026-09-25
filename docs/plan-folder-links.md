# Implementation Plan: `[[FolderName]]` Links — Folders as First-Class Link Targets

**Goal:** Allow wikilink syntax `[[Projects/Active]]` to resolve to a folder node that, when clicked, reveals/opens that folder in the File Explorer. Also render folders as nodes in the Graph View.

---

## Current State Analysis

### What Works

- Notes: `[[NoteName]]` → resolves via `findNoteByName` → opens in editor
- Graph: Shows notes + tags (from `build_graph_snapshot` in `basalt-vault/src/snapshot.rs`)
- File Explorer: Shows folders, supports toggle/expand via `openFolder`/`toggleFolder`

### What's Missing

1. **Link parsing** — `[[FolderName]]` treated as note, creates `FolderName.md` instead
2. **Graph nodes** — Folders not in graph snapshot (only notes + tags)
3. **Click handler** — No "reveal folder in explorer" action for links
4. **Graph rendering** — No folder node type, no folder styling

---

## Phase 1: Types & Data Structures

### 1.1 Add Folder Link Target Type (TS)

**File:** `apps/tauri/src/features/vault/types.ts`

```typescript
export type LinkTargetType = "note" | "folder";

export interface LinkTarget {
  type: LinkTargetType;
  path: string; // vault-relative: "Projects/Active"
  name: string; // display name: "Active"
  relPath: string; // same as path for folders
}
```

### 1.2 Extend GraphNodeMeta for Folders (Rust + TS)

**Rust:** `crates/basalt-vault/src/snapshot.rs` → `GraphNodeMeta`

```rust
pub struct GraphNodeMeta {
    path: String,
    tags: Vec<String>,
    is_attachment: bool,
    is_tag: bool,
    is_folder: bool,        // NEW
    cluster: u32,
    leaf_kind: Option<String>,
}
```

**TS:** `apps/tauri/src/features/graph/types.ts`

```typescript
export interface GraphNodeMeta {
  path: string;
  tags: string[];
  is_attachment: boolean;
  is_tag: boolean;
  is_folder: boolean; // NEW
  cluster: number;
  leaf_kind?: string | null;
}
```

### 1.3 Update FlatTreeNode (Already Supports Folders ✓)

`kind: "folder"` already exists. Need to ensure `findNoteByName` can find folders.

---

## Phase 2: Rust — Graph Snapshot Includes Folders

### 2.1 Modify `build_graph_snapshot` (crates/basalt-vault/src/snapshot.rs)

```rust
pub fn build_graph_snapshot(vault: &Vault, vault_path: &Path) -> Result<GraphSnapshot> {
    // 1. Collect all folders from vault tree (not just notes)
    let mut folder_paths: Vec<String> = vault
        .tree()  // or iterate vault.notes() parent paths
        .folders()
        .map(|p| p.to_string())
        .filter(|p| Path::new(p).exists())
        .collect();

    // 2. Add folder nodes to `nodes` vec with `is_folder: true`
    // 3. Add parent→child edges for folder hierarchy (strong spring)
    // 4. Add folder→note edges for notes directly in folder (medium spring)
    // 5. Register folder paths in resolver so `[[folder]]` resolves
}
```

**Key decisions:**

- Folder nodes get `is_folder: true`, `is_tag: false`, `is_attachment: false`
- Folder edges: parent→child weight = 10 (strong), folder→note weight = 5
- Cluster: folders and their notes share cluster (connected components)

### 2.2 Update Binary Encoding

No change needed — `is_folder` serializes via JSON in `nodes` array.

---

## Phase 3: Frontend — Link Resolution

### 3.1 Update `findNoteByName` → `findLinkTarget` (TS)

**File:** `apps/tauri/src/features/vault/hooks/useVaultTree.ts`

```typescript
export function findLinkTarget(
  treeNodes: FlatTreeNode[],
  name: string,
): LinkTarget | undefined {
  // 1. Try exact folder match
  const folder = treeNodes.find(
    (n) => n.kind === "folder" && (n.name === name || n.relPath === name),
  );
  if (folder)
    return {
      type: "folder",
      path: folder.relPath,
      name: folder.name,
      relPath: folder.relPath,
    };

  // 2. Try note match (existing logic)
  const note = treeNodes.find(
    (n) => n.kind === "file" && (n.name === name || n.name === `${name}.md`),
  );
  if (note)
    return {
      type: "note",
      path: note.relPath,
      name: note.name,
      relPath: note.relPath,
    };

  return undefined;
}
```

### 3.2 Update `resolveLinkedNote` (linkFetch.ts)

**File:** `apps/tauri/src/features/editor/lib/controller/linkFetch.ts`

```typescript
export function resolveLinkedNote(
  linkName: string,
  services: Pick<LeafServices, "findNote" | "openNote" | "revealFolder">,
): { target: LinkTarget; isFolder: boolean } | undefined {
  const target =
    services.findLinkTarget?.(linkName) ??
    services.findNote(linkName) ?? // fallback
    services.findNote(`${linkName}.md`);

  if (!target) return undefined;

  return {
    target,
    isFolder: target.type === "folder",
  };
}
```

### 3.3 Update `openLinkedNote` (linkFetch.ts)

```typescript
export function openLinkedNote(
  linkName: string,
  services: Pick<LeafServices, "findLinkTarget" | "openNote" | "revealFolder">,
  setStatus: (status: string | null) => void,
): void {
  const result = resolveLinkedNote(linkName, services);
  if (!result) {
    setStatus(`Could not find linked note: "${linkName}"`);
    return;
  }

  if (result.isFolder) {
    services.revealFolder?.(result.target.path);
  } else {
    services.openNote(result.target.path);
  }
}
```

### 3.4 Add `revealFolder` to LeafServices

**File:** `apps/tauri/src/shared/useWorkspace.ts` (AppContextValue)

```typescript
interface AppContextValue {
  // ...existing
  revealFolder: (relPath: string) => void;
}
```

Implementation in `AppProvider.tsx`:

```typescript
const revealFolder = useCallback(
  (relPath: string) => {
    // 1. Ensure folder is open in tree
    openFolder(relPath);
    // 2. Select it in File Explorer
    controller.selectNode(relPath);
    // 3. Focus the File Explorer dock
    activateDock("left", "file-explorer");
  },
  [openFolder, controller],
);
```

---

## Phase 4: Frontend — Graph View Renders Folder Nodes

### 4.1 Graph Data Includes Folder Flag

**File:** `apps/tauri/src/features/graph/lib/graphData.ts`

```typescript
export function snapshotToGraphData(g: GraphSnapshot): GraphData {
  // ...existing
  const isFolder = g.nodes.map((n) => n.is_folder ?? false); // NEW
  return {
    // ...existing
    isFolder, // NEW
  };
}
```

### 4.2 Update Engine Context (hook.ts)

Pass `isFolder` to renderer via context.

### 4.3 Renderer: Folder Node Styling

**Package:** `@workspace/graph` (or `packages/graph` if exists)

- **Shape:** Square (vs circle for notes, diamond for tags)
- **Color:** Distinct from notes — e.g., `--sat-accent-folder` (new token)
- **Size:** Based on child count (note count in folder)
- **Label:** Folder icon + name

### 4.4 Click Handler in Graph

**File:** `apps/tauri/src/features/graph/components/Graph.tsx` or interaction module

```typescript
const handleNodeClick = (nodeIndex: number) => {
  const path = graphData.paths[nodeIndex];
  const isFolder = graphData.isFolder[nodeIndex];

  if (isFolder) {
    services.revealFolder?.(path);
  } else {
    services.openNote(path);
  }
};
```

---

## Phase 5: File Explorer — Reveal Folder

### 5.1 Add `selectNode` to Vault Controller

**File:** `apps/tauri/src/features/vault/hooks/useVaultController.ts`

```typescript
export interface UseVaultControllerReturn {
  // ...existing
  selectNode: (relPath: string) => void;
}

// In hook:
const selectNode = useCallback(
  (relPath: string) => {
    selection.handleSelect({ path: relPath, add: false, range: false });
    // Ensure folder is visible
    if (!visibleNodes.find((n) => n.relPath === relPath)) {
      openFolder(relPath); // expands parent folders
    }
  },
  [selection, visibleNodes, openFolder],
);
```

### 5.2 Wire `revealFolder` in AppProvider

```typescript
const revealFolder = useCallback(
  (relPath: string) => {
    // Ensure left dock is open with file-explorer
    ws.setActiveView("left", "file-explorer");
    // Use controller from vault context
    ws.controller?.selectNode(relPath);
  },
  [ws],
);
```

---

## Phase 6: Editor Integration

### 6.1 Update `handleOpenLink` in EditorController

**File:** `apps/tauri/src/features/editor/lib/controller/controller.ts`

```typescript
handleOpenLink = (linkName: string) => {
  openLinkedNote(linkName, this.services, (status) =>
    this.io.setStatus(status),
  );
};
```

`services` already includes `findNote` and `openNote` — need to add `findLinkTarget` and `revealFolder`.

### 6.2 Update PreviewDeps onOpenLink

**File:** `apps/tauri/src/shared/usePreviewDeps.ts`

```typescript
onOpenLink: (name: string) => {
  const target = findLinkTarget?.(name)
    ?? findNote(name)
    ?? findNote(`${name}.md`);
  if (!target) {
    openExternalLink(`https://example.com/search?q=${encodeURIComponent(name)}`); // or status
    return;
  }
  if (target.type === "folder") {
    revealFolder?.(target.path);
  } else {
    openNote(target.path);
  }
},
```

---

## Phase 7: Graph View — Folder Color Mode

### 7.1 Add "folder" to GraphColorMode

**File:** `apps/tauri/src/features/graph/types.ts`

```typescript
export type GraphColorMode = "single" | "tag" | "folder" | "cluster";
```

### 7.2 Implement Folder Coloring in Recolor

**File:** `apps/tauri/src/features/graph/hooks/use-graph-engine/theme.ts`

```typescript
case "folder":
  // Color by folder depth or folder path hash
  return nodeIsFolder ? folderColor(path) : noteColor;
```

---

## Phase 8: Link Autocomplete (Quick Switcher)

### 8.1 Update `autocomplete_links` IPC

**Rust:** `crates/basalt-vault/src/lib.rs` command handler

- Include folders in suggestions
- Prefix folder suggestions with `📁 ` or similar

### 8.2 Update LinkSuggestion Type

**File:** `apps/tauri/src/features/vault/types.ts`

```typescript
export interface LinkSuggestion {
  name: string;
  path: string;
  type: "note" | "folder"; // NEW
}
```

---

## Dependency Graph

```
Rust: build_graph_snapshot (folders + edges)
    ↓
Binary snapshot → Frontend graphData (isFolder[])
    ↓
Graph renderer (folder nodes, click → revealFolder)
    ↓
Link resolution (findLinkTarget → folder vs note)
    ↓
Editor/Preview click handlers (revealFolder vs openNote)
    ↓
File Explorer (selectNode, openFolder, activate dock)
```

---

## Testing Checklist

| Test                                           | Location                  |
| ---------------------------------------------- | ------------------------- |
| `[[Projects/Active]]` resolves to folder       | `useVaultTree.test.ts`    |
| Folder click in graph → explorer reveals       | Graph E2E test            |
| Folder nodes appear in graph with square shape | Graph snapshot test       |
| Folder color mode works                        | GraphControls test        |
| Autocomplete shows folders                     | Search/QuickSwitcher test |
| Backlinks show folder references               | BacklinksView test        |

---

## Rollout Order (Ponytail: Minimal Viable)

1. **Rust: Add folders to graph snapshot** (core enabler)
2. **TS: findLinkTarget + revealFolder plumbing** (link resolution)
3. **Graph: Render folder nodes + click handler** (visual payoff)
4. **File Explorer: selectNode + dock activation** (navigation payoff)
5. **Editor/Preview: Wire new handlers** (consistency)
6. **Autocomplete + Color mode** (polish)

---

## Estimated Effort

| Component           | Files   | Complexity    |
| ------------------- | ------- | ------------- |
| Rust graph snapshot | 1       | Medium        |
| TS link resolution  | 3       | Low           |
| Graph renderer      | 2       | Medium        |
| File Explorer       | 2       | Low           |
| Editor/Preview      | 2       | Low           |
| Tests               | 4       | Medium        |
| **Total**           | **~14** | **~3-4 days** |

---

## Risks & Mitigations

| Risk                                       | Mitigation                                                   |
| ------------------------------------------ | ------------------------------------------------------------ |
| Graph node count doubles (folders + notes) | Virtualization already in WASM; folder nodes ~10% of notes   |
| Folder edges create layout instability     | Use stronger spring for parent-child, weaker for folder→note |
| `[[folder]]` vs `[[note]]` ambiguity       | Folders take precedence if exact match; fallback to note     |
| Mobile File Explorer UX                    | Reveal scrolls into view; dock auto-opens                    |

---

## ADR Alignment

- **ADR-018 (Registry-Driven Workbench):** `revealFolder` is a dock command
- **ADR-021 (Graph View):** Folder nodes = new node type in force graph
- **ADR-052 (Leaf-Kind Resolution):** `leaf_kind: "folder"` for graph nodes
- **ADR-046 (Two-Tier Boot):** Folder tree available at boot → graph includes folders immediately
