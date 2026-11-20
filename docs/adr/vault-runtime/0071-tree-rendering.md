# Tree rendering

- Status: accepted
- Absorbs: ADR-074

The sidebar flattens Rust's pre-order DFS tree and skips subtrees by depth bounds instead of walking hidden nodes. A folder's descendants are contiguous and deeper, so the first node at depth ≤ d ends its subtree. Toggle is a plain set add/delete on `openFolders`: closing a parent hides all descendants, reopening restores the subfolders that were already open, and no descendant state is purged.

The 25k-node sidebar decodes one monomorphic `FlatTreeNode[]` with no object spreads and projects only the visible window. Heap bloat drops from ~45 MB to <2 MB. The intermediate `mappedNodes` tier and the 25,000-entry `nodeMap` are both deleted; the virtualizer passes `FlatTreeNode` directly to callbacks, so reverse lookup is unnecessary.
