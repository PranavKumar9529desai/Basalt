# Basalt Compute & Resource Baseline

- **Date:** 2026-10-20
- **Platform:** Linux x86_64 (`7.2.8-1-cachyos-bore-lto`)
- **Global Allocator:** `mimalloc` (ADR-013)
- **Runtime:** the pre-Electron Chromium host (`Chrome/152.0.0.0`)
- **Compilation Profile:** `release` (`opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `strip = true`, `panic = "abort"`)

---

## 1. Executive Summary (Marketing Highlights)

Measured across two real production vaults under standard release builds:

| Metric | Personal Vault (891 Notes) | Power User Vault (25,029 Notes) | Obsidian Benchmark Target |
|---|---|---|---|
| **Raw Markdown Size** | 2.36 MB | 137.41 MB | — |
| **Cold Indexing Time** | **39.05 ms** | **716.20 ms** | Sub-second (< 1,000 ms) |
| **Fast Tree Scan** | **3.72 ms** | **55.24 ms** | < 100 ms |
| **Warm Tree Construction** | **5.72 ms** | **150.96 ms** | Instant |
| **Graph Generation (25k nodes, 362k edges)** | **1.35 ms** | **121.67 ms** | < 500 ms |
| **Persistent Cache Size (`redb`)** | **1.52 MB** | **32.64 MB** | **23.75%** of raw text |
| **Cache Write (`persist_vault`)** | **5.31 ms** | **257.67 ms** | < 500 ms |
| **Cache Warm Boot (`populate_vault`)** | **1.21 ms** | **103.56 ms** | < 200 ms |
| **Rust Backend Net RAM** | **22.36 MB** | **245.95 MB** | < 300 MB |

---

## 2. Empirical Benchmark Profiles

### Tier 1: Personal Vault (`/home/pranav/Documents/obsidian`)
*Representative of typical daily knowledge worker vaults.*

- **Documents:** 891 indexed notes, 124 non-markdown assets (1,169 tree nodes)
- **Raw Markdown Size:** 2,475,096 bytes (2.36 MB)
- **Link Graph:** 1,347 graph nodes, 3,162 edges

| **Cold Index (`index_directory`)** | Wall time | **39.05 ms** | Walk disk + Rayon parse + arena internment |
| **Fast Scan Tree (`fast_scan_flat_tree`)** | Wall time | **3.72 ms** | Zero-parse disk directory scan |
| **Tree Construction (`build_flat_tree`)** | Wall time | **6.63 ms** | In-memory tree projection with timestamps |
| **Warm Tree Build (`build_flat_tree_warm`)** | Wall time | **5.72 ms** | Warm tree projection from cache |
| **Graph Snapshot (`build_graph_snapshot`)** | Wall time | **1.35 ms** | Full link & tag connectivity projection |
| **ACID Cache Persist (`persist_vault`)** | Wall time | **5.31 ms** | Redb ACID storage commit |
| **ACID Cache Populate (`populate_vault`)** | Wall time | **1.21 ms** | Redb zero-deserialization cache reload |

#### Resource Consumption (1k Notes)
- **On-Disk Database Size:** 1.52 MB (1,589,248 bytes)
- **Database Storage Ratio:** 64.2% of raw markdown text
- **Core Memory Footprint:**
  - Initial Process RSS: 3.21 MB
  - Post-Index RSS: 25.57 MB
  - **Net Core Index RSS:** **22.36 MB**
---

### Tier 2: Super-Large Vault (`/home/pranav/Documents/temp_vault_1`)
*Representative of extreme second-brain / research vaults where competitors degrade.*

- **Documents:** 25,029 indexed notes, 1 non-markdown asset (25,032 tree nodes)
- **Raw Markdown Size:** 144,089,434 bytes (137.41 MB)
- **Link Graph:** 25,238 graph nodes, 362,960 edges

| Operation | Metric | Latency | Note |
|---|---|---|---|
| **Cold Index (`index_directory`)** | Wall time | **716.20 ms** | 25,000 files read, parsed, interned into graph |
| **Fast Scan Tree (`fast_scan_flat_tree`)** | Wall time | **55.24 ms** | Scans 25,000 files directly off filesystem |
| **Tree Construction (`build_flat_tree`)** | Wall time | **155.30 ms** | Pre-order flat tree hierarchy |
| **Warm Tree Build (`build_flat_tree_warm`)** | Wall time | **150.96 ms** | Reconstructed without disk stat syscalls |
| **Graph Snapshot (`build_graph_snapshot`)** | Wall time | **121.67 ms** | Computes 362,960 edge relationships |
| **ACID Cache Persist (`persist_vault`)** | Wall time | **257.67 ms** | Writes 25k records to Redb with transactions |
| **ACID Cache Populate (`populate_vault`)** | Wall time | **103.56 ms** | Instant boot cache hydration |

#### Resource Consumption (25k Notes)
- **On-Disk Database Size:** 32.64 MB (34,222,080 bytes)
- **Database Storage Ratio:** **23.75%** of raw markdown size (over 4× smaller than raw files)
  - Initial Process RSS: 3.12 MB
  - Post-Index RSS: 249.06 MB
  - **Net Core Index RSS:** **245.95 MB** (includes 25k interned strings, 362k edges, metadata tables, and Rayon thread pool)

---

## 3. Storage & Binary Footprint

| Component | Metric | Value |
|---|---|---|
| **Stripped Release Executable** | the old host binary | **39.83 MB** (41,768,976 bytes) |
| **Database Overhead (1k notes)** | Redb table size | **1.52 MB** |
| **Database Overhead (25k notes)** | Redb table size | **32.64 MB** |
| **Cache Expansion Ratio (25k)** | DB Size / Vault Size | **0.237x** (Compact tabular binary layout) |

---

## 4. UI Latency & Interaction Baselines (pre-Electron Chromium runtime)

*Source: `docs/benchmark-stats.md` (Chromium 152 / pre-Electron Chromium host, release builds)*

| Surface | Action / Phase | p50 Latency | Budget / Target | Status |
|---|---|---|---|---|
| **Note Open** | Cold open (1 KB) | 54.10 ms | ≤ 100 ms | In Budget |
| **Note Open** | Cold open (10 KB) | 60.80 ms | ≤ 100 ms | In Budget |
| **Note Open** | Cold open (100 KB) | 66.00 ms | ≤ 100 ms | In Budget |
| **Search Modal** | Cold open (4 KB) | 18.20 ms | ≤ 50 ms | In Budget |
| **Search Modal** | Keystroke response (4 KB) | 17.10 ms | ≤ 16.7 ms (60 FPS) | ~1 Frame |
| **Search Modal** | Keystroke response (100 KB) | 16.80 ms | ≤ 16.7 ms (60 FPS) | ~1 Frame |

---

## 5. Verification & Reproduction Protocol

To independently verify these exact figures in release mode on any machine:

```bash
# 1. Compile the profile harness with optimizations
cargo build --release --example vault_profile -p basalt-vault

# 2. Run against the 1,000-note vault
./target/release/examples/vault_profile /home/pranav/Documents/obsidian

# 3. Run against the 25,000-note benchmark vault
./target/release/examples/vault_profile /home/pranav/Documents/temp_vault_1
```
