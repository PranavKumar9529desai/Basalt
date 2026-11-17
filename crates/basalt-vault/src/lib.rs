pub mod asset_index;
pub mod attachment;
pub mod db;
pub mod indexer;
pub mod journal;
pub mod leaf;
pub mod linter;
pub use leaf::classify_document;
pub mod links;
pub mod snapshot;
mod tag_index;
pub mod tree;
pub mod vault;
pub mod watcher;
pub use asset_index::{AssetAuditReport, AssetIndex};
pub use db::{LocalGraph, VaultDb, VaultDbError, VaultDbProbe, DB_VERSION};
pub use indexer::{
    apply_incremental_updates, assets_in_sync, build_asset_info, incremental_reindex,
    prepare_note_batch, reconcile_assets, reconcile_assets_from_disk,
    sync_incremental_updates_to_db, PreparedBatch, PreparedNote, UnreadableDoc,
};

pub use links::{BacklinkContext, BacklinkMention};
pub use snapshot::{
    build_graph_snapshot, encode_graph_snapshot_binary, GraphNodeMeta, GraphSnapshot,
    GraphSnapshotError,
};
pub use tree::{
    build_flat_tree, build_flat_tree_warm, decode_flat_tree_binary, encode_flat_tree_binary,
    fast_scan_flat_tree, FlatTreeNode, NodeKind,
};

pub use journal::{ChangeBatch, ChangeJournal, DataFamily, FamilyMask};
pub use vault::{Vault, VaultGraphRevision};
