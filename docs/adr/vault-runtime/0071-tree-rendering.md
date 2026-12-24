# Tree rendering

> **Amended by [ADR-0153](0153-v5-direct-wire-lifecycle-and-columnar-tree.md):**
> the mono-morphic `FlatTreeNode[]` decode is replaced by a versioned columnar
> `VaultTreeIndex` decoded directly from BTRE, with ancestor-stack visibility,
> cached visible rows, separate link-key row/rank storage, and Rust-owned
> sorting. Subtree skipping and presence-only tree disclosure semantics stand.

- Status: accepted
- Absorbs: ADR-074

The sidebar flattens Rust's pre-order DFS tree and skips subtrees by depth bounds instead of walking hidden nodes. A folder's descendants are contiguous and deeper, so the first node at depth ≤ d ends its subtree. Toggle is a plain set add/delete on `openFolders`: closing a parent hides all descendants, reopening restores the subfolders that were already open, and no descendant state is purged.

The 25k-node sidebar decodes one monomorphic `FlatTreeNode[]` with no object spreads and projects only the visible window. Heap bloat drops from ~45 MB to <2 MB. The intermediate `mappedNodes` tier and the 25,000-entry `nodeMap` are both deleted; the virtualizer passes `FlatTreeNode` directly to callbacks, so reverse lookup is unnecessary.
