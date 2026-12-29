pub mod asset_index;
pub mod attachment;
pub mod candidates;
pub mod db;
pub mod indexer;
pub mod leaf;
pub mod linter;
pub use leaf::classify_document;
pub mod links;
mod note_record;
pub mod snapshot;
mod tag_index;
pub mod tree;
pub mod vault;
pub mod watcher;
pub use asset_index::{AssetAuditReport, AssetIndex};
pub use db::{LocalGraph, VaultDb, VaultDbError, VaultDbOpenIfReady, VaultDbProbe, DB_VERSION};
pub use indexer::{
    apply_incremental_updates, apply_incremental_updates_exact, assets_in_sync, build_asset_info,
    file_stamp, incremental_reindex, incremental_reindex_exact, prepare_note_batch,
    reconcile_assets, reconcile_assets_from_disk, sync_incremental_updates_to_db,
    sync_incremental_updates_to_db_exact, FileStamp, PreparedBatch, PreparedNote, UnreadableDoc,
};

pub use links::{
    BacklinkContext, BacklinkMention, OutgoingLink, OutgoingSubpathKind, OutgoingUnlinkedMatch,
};
pub use snapshot::{
    build_graph_snapshot, encode_graph_snapshot_binary, GraphNodeMeta, GraphSnapshot,
    GraphSnapshotError,
};
pub use tree::{
    build_flat_tree, build_flat_tree_sorted, build_flat_tree_warm, build_flat_tree_warm_sorted,
    decode_flat_tree_binary, encode_flat_tree_binary, fast_scan_flat_tree, fast_scan_flat_tree_sorted, hydrate_leaf_kinds,
    sort_flat_tree,
    FlatTreeNode, NodeKind,
};

pub use candidates::{VaultCandidate, VaultCandidateScope, VaultContentRevision};
pub use note_record::{MetadataRef, SymbolStrings};
pub use vault::{Vault, VaultGraphRevision};
