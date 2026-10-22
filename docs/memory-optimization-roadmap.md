# Memory Optimization Roadmap: Rust Engine Scale Hardening

- **Target:** Shrink 25k-note memory footprint from **~246 MB** to **< 80 MB**.
- **Empirical Baseline:** Recorded in `docs/compute-baseline.md` on 25,029 notes and 362,960 edges.
- **Audience:** Next agent picking up deep-dive implementation and crate refactoring.

---

## 1. Context & Objective

Basalt currently indexes 25,029 notes in 716 ms and uses 245.95 MB of RAM in the Rust core. While this is already significantly lighter than Electron-based competitors (which consume 800 MB to 1.8 GB), architectural analysis indicates the Rust memory footprint can be tightened by another **$3\times$** (targeting sub-80 MB).

This document outlines the 4 concrete architectural hotspots to investigate.

---

## 2. Investigation Areas for Deep-Dive

### Area A: Graph Storage — Compressed Sparse Row (CSR) vs. SmallVec Spillover
- **Primary Source:** `crates/basalt-graph/src/graph.rs`
- **Current State:**
  ```rust
  forward_links: HashMap<NodeId, SmallVec<[NodeId; 8]>>,
  back_links: HashMap<NodeId, SmallVec<[NodeId; 8]>>,
  ```
- **The Issue:**
  Each `SmallVec<[NodeId; 8]>` reserves 40 bytes inline (room for 8 `u32` IDs). On large vaults with dense connections (the 25k vault averages 14.5 links per note), notes with >8 links spill to a separate heap buffer, leaving the 40-byte inline slot wasted. Across 25,000 forward entries and 25,000 backlink entries, this causes substantial memory bloat and fragmentation.
- **Direction to Explore:**
  - Investigate **Compressed Sparse Row (CSR)** layout: all 362,960 edge IDs stored in a single contiguous `Vec<NodeId>` (~1.45 MB), indexed by an offset array `Vec<u32>` (~100 KB).
  - Evaluate how dynamic single-note updates interact with a frozen CSR buffer vs. a two-tier layout (frozen CSR for cold index + small dynamic overlay for active edits).

---

### Area B: Table Indexing — Dense Arrays vs. `HashMap<NodeId, T>`
- **Primary Sources:** `crates/basalt-vault/src/vault.rs`, `crates/basalt-graph/src/arena.rs`
- **Current State:**
  ```rust
  metadata: HashMap<NodeId, FileMetadata>,
  timestamps: HashMap<NodeId, (Option<u64>, Option<u64>)>,
  ```
- **The Issue:**
  `NodeId(u32)` is an integer allocated sequentially (`0, 1, 2, ... N`) by `StringArena`. Storing sequential integers in standard `HashMap` incurs hashing overhead, bucket entry overhead, and power-of-two load-factor padding (up to 50% wasted slots).
- **Direction to Explore:**
  - Replace `HashMap<NodeId, T>` with dense vectors `Vec<T>` or `Vec<Option<T>>` indexed directly by `NodeId.0 as usize`.
  - Profile lookup latency and memory reduction from eliminating hash tables for integer keys.

---

### Area C: String Interning Storage
- **Primary Source:** `crates/basalt-graph/src/arena.rs`
- **Current State:**
  ```rust
  id_to_string: Vec<String>,
  string_to_id: HashMap<String, NodeId>,
  ```
- **The Issue:**
  `id_to_string` allocates 25,000+ individual heap `String` instances. Each `String` carries 24 bytes of pointer/capacity/length metadata on the stack/vector, plus allocator slab padding on the heap.
- **Direction to Explore:**
  - Investigate single-buffer string arenas (e.g. one contiguous `String` buffer where identities are `(u32 offset, u32 len)` slices).
  - Check whether `string_to_id` can store string hashes or string views to avoid duplicating string allocations during lookup.

---

### Area D: Rayon Worker & Allocator Retention Post-Index
- **Primary Sources:** `crates/basalt-vault/src/indexer.rs`, `apps/tauri/src-tauri/src/main.rs`
- **The Issue:**
  During cold indexing, Rayon spins up threads across all available CPU cores. Thread call stacks (2–4 MB each) and `mimalloc` thread-local free pages are retained in process memory after the indexing phase finishes.
- **Direction to Explore:**
  - Profile how much memory is retained in `mimalloc` page heaps vs. active data structures.
  - Test explicit allocator trimming (`mimalloc::mi_collect`) or scoped thread pool teardown after initial vault boot.

---

## 3. How to Benchmark and Measure Impact

Any changes proposed by the next agent should be validated using the established release-mode harness:

```bash
# Compile profile harness in release mode
cargo build --release --example vault_profile -p basalt-vault

# Run before and after against the benchmark vaults
./target/release/examples/vault_profile /home/pranav/Documents/obsidian
./target/release/examples/vault_profile /home/pranav/Documents/temp_vault_1
```

The output JSON provides exact `memory_mb.net_index_rss` and `memory_mb.post_index_pss` to confirm memory reductions.
